"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generatePassword } from "@/lib/auth/password";
import { usernameBase } from "@/lib/auth/username";
import { sendWelcomeLink } from "@/lib/auth/links";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";
import { IMPORT_DEFS, IMPORT_ROLES, isImportEntity, parseRows } from "@/lib/import/entities";
import { MAX_FILE_BYTES, XlsxError, readFirstSheet } from "@/lib/import/read-xlsx";
import { ROLE_HOME } from "@/lib/roles";

const importBase = (role: string) => `${ROLE_HOME[role as keyof typeof ROLE_HOME]}/import`;

/** Step 1–8 (§16.2): read the file, check formats, then let the database sort the rows. */
export async function previewImportAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole("super_admin", "engineer");
  const entity = String(formData.get("entity") ?? "");
  if (!isImportEntity(entity) || !IMPORT_ROLES[entity].includes(user.role)) {
    return { message: errorMessage({ message: "not_authorized" }) };
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { fieldErrors: { file: "اختر ملف Excel." } };
  if (file.size > MAX_FILE_BYTES) return { fieldErrors: { file: "الملف أكبر من 2 ميجابايت." } };
  if (!/\.xlsx$/i.test(file.name)) return { fieldErrors: { file: "الملف يجب أن يكون بصيغة ‎.xlsx (Excel)." } };

  let rows;
  try {
    rows = parseRows(IMPORT_DEFS[entity], readFirstSheet(new Uint8Array(await file.arrayBuffer())));
  } catch (e) {
    return { fieldErrors: { file: e instanceof XlsxError || e instanceof Error ? e.message : GENERIC_ERROR } };
  }

  const supabase = await createClient();
  const { data: batch, error } = await supabase.rpc("import_preview", {
    p_entity: entity,
    p_file_name: file.name.slice(0, 200),
    p_rows: rows,
  });
  if (error || typeof batch !== "string") return { message: errorMessage(error) };
  redirect(`${importBase(user.role)}?batch=${batch}`);
}

export async function cancelImportAction(batchId: string): Promise<ActionState> {
  const user = await requireRole("super_admin", "engineer");
  if (!z.uuid().safeParse(batchId).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { error } = await supabase.rpc("import_cancel", { p_batch: batchId });
  if (error) return { message: errorMessage(error) };
  revalidatePath(importBase(user.role));
  return { ok: true, message: "تم إلغاء الاستيراد. لم يُحفظ أي شيء." };
}

export type Credential = { row: number; fullName: string; username: string; email: string; password: string; emailSent: boolean };
export type ConfirmResult = ActionState & {
  summary?: { inserted: number; ignored: number; rejected: number };
  /** Imported accounts' passwords, sent to the browser once and never stored (IMP-05). */
  credentials?: Credential[];
};

/** Step 9–13: insert the accepted rows, ignore duplicates, show the summary. */
export async function confirmImportAction(batchId: string): Promise<ConfirmResult> {
  const user = await requireRole("super_admin", "engineer");
  if (!z.uuid().safeParse(batchId).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { data: batch } = await supabase.from("import_batches").select("entity_type").eq("id", batchId).maybeSingle();
  if (!batch) return { message: errorMessage({ message: "not_found" }) };

  if (batch.entity_type !== "users") {
    const { data, error } = await supabase.rpc("import_confirm", { p_batch: batchId });
    if (error) return { message: errorMessage(error) };
    revalidatePath(importBase(user.role));
    revalidatePath("/admin/locations");
    revalidatePath("/engineer/locations");
    revalidatePath("/admin/org-units");
    return { ok: true, summary: data as ConfirmResult["summary"] };
  }
  return confirmUsers(batchId);
}

type TakenUser = {
  row_number: number;
  full_name: string;
  email: string;
  phone: string | null;
  role: string;
  org_unit_id: string | null;
  department: string | null;
};

/**
 * Users: each account is created like a single one (Auth Admin API, then the profile through the
 * database, which checks the role again), with a generated password and a welcome link (IMP-05).
 */
async function confirmUsers(batchId: string): Promise<ConfirmResult> {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { data: taken, error } = await supabase.rpc("import_users_take", { p_batch: batchId });
  if (error) return { message: errorMessage(error) };

  const admin = createAdminClient();
  const record = (row: number, outcome: "inserted" | "ignored" | "failed", reason?: string) =>
    supabase.rpc("import_users_row", { p_batch: batchId, p_row: row, p_outcome: outcome, p_reason: reason ?? null });
  const credentials: Credential[] = [];

  for (const u of (taken ?? []) as TakenUser[]) {
    const password = generatePassword();
    const { data: created, error: authError } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: false });
    if (authError || !created.user) {
      await (authError?.code === "email_exists"
        ? record(u.row_number, "ignored", "يوجد حساب بنفس البريد الإلكتروني.")
        : record(u.row_number, "failed", "تعذر إنشاء الحساب."));
      continue;
    }
    const { data: username, error: profileError } = await supabase.rpc("admin_create_profile", {
      p_id: created.user.id,
      p_username_base: usernameBase(u.full_name),
      p_full_name: u.full_name,
      p_email: u.email,
      p_phone: u.phone ?? "",
      p_role: u.role,
      p_org_unit_id: u.org_unit_id,
      p_department: u.department ?? "",
    });
    if (profileError || typeof username !== "string") {
      await admin.auth.admin.deleteUser(created.user.id);
      await record(u.row_number, "failed", errorMessage(profileError));
      continue;
    }
    await record(u.row_number, "inserted");
    let emailSent = true;
    try {
      await sendWelcomeLink(created.user.id, u.email);
    } catch {
      emailSent = false;
    }
    credentials.push({ row: u.row_number, fullName: u.full_name, username, email: u.email, password, emailSent });
  }

  const { data: summary, error: finishError } = await supabase.rpc("import_users_finish", { p_batch: batchId });
  if (finishError) return { message: errorMessage(finishError), credentials };
  // No revalidatePath here: a refresh would replace the panel holding the one-time credentials.
  // The panel refreshes the page when the user asks; the users list reads live data anyway.
  return { ok: true, summary: summary as ConfirmResult["summary"], credentials };
}
