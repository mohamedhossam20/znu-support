"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generatePassword } from "@/lib/auth/password";
import { usernameBase } from "@/lib/auth/username";
import { endAllSessions } from "@/lib/auth/sessions";
import { manageableRoles, ROLES } from "@/lib/roles";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const profileFields = {
  fullName: z.string().trim().min(3, "الاسم 3 أحرف على الأقل").max(120, "الاسم طويل جدًا"),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[0-9]{7,15})?$/, "رقم الهاتف أرقام فقط (7–15 رقمًا)")
    .transform((v) => v || null),
  role: z.enum(ROLES, "اختر الدور"),
  orgUnitId: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.uuid("اختر الكلية أو الإدارة").nullable()),
  department: optionalText(200),
};

const requireOrgForReporter = <T extends { role: string; orgUnitId: string | null }>(v: T) =>
  v.role !== "reporter" || v.orgUnitId !== null;
const ORG_REQUIRED = { path: ["orgUnitId"], message: "الكلية أو الإدارة إلزامية لمقدم البلاغ" };

const createSchema = z
  .object({ ...profileFields, email: z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254) })
  .refine(requireOrgForReporter, ORG_REQUIRED);

const updateSchema = z.object({ ...profileFields, id: z.uuid() }).refine(requireOrgForReporter, ORG_REQUIRED);

function readForm(formData: FormData) {
  return Object.fromEntries(
    ["id", "fullName", "email", "phone", "role", "orgUnitId", "department"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
}

const fieldError = (e: z.ZodError, values: Record<string, string>): ActionState => {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message }, values };
};

const refresh = () => {
  revalidatePath("/admin/users");
  revalidatePath("/engineer/users");
};

export type CreateUserState = ActionState & {
  credentials?: { username: string; password: string };
};

/**
 * Creates the Auth user (Admin API), then the profile through the database
 * function, which checks the caller's role again. Credentials are returned once (§5.6).
 */
export async function createUserAction(_prev: CreateUserState, formData: FormData): Promise<CreateUserState> {
  const actor = await requireRole("super_admin", "engineer");
  const values = readForm(formData);
  const parsed = createSchema.safeParse({ ...values, email: values.email.trim().toLowerCase() });
  if (!parsed.success) return fieldError(parsed.error, values);
  const input = parsed.data;
  if (!manageableRoles(actor.role).includes(input.role)) return { message: errorMessage({ message: "not_authorized" }) };

  const admin = createAdminClient();
  const { data: existing } = await admin.rpc("find_profile_by_email", { p_email: input.email }).maybeSingle();
  if (existing) return { fieldErrors: { email: errorMessage({ message: "email_taken" }) }, values };

  const password = generatePassword();
  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: input.email,
    password,
    email_confirm: true,
  });
  if (authError || !created.user) {
    return authError?.code === "email_exists"
      ? { fieldErrors: { email: errorMessage({ message: "email_taken" }) }, values }
      : { message: GENERIC_ERROR, values };
  }

  const supabase = await createClient();
  const { data: username, error } = await supabase.rpc("admin_create_profile", {
    p_id: created.user.id,
    p_username_base: usernameBase(input.fullName),
    p_full_name: input.fullName,
    p_email: input.email,
    p_phone: input.phone,
    p_role: input.role,
    p_org_unit_id: input.orgUnitId,
    p_department: input.department,
  });
  if (error || typeof username !== "string") {
    // No profile was written: remove the half-created Auth user.
    await admin.auth.admin.deleteUser(created.user.id);
    return { message: errorMessage(error), values };
  }

  refresh();
  return { ok: true, credentials: { username, password } };
}

export async function updateUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = readForm(formData);
  const parsed = updateSchema.safeParse(values);
  if (!parsed.success) return fieldError(parsed.error, values);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_profile", {
    p_target: v.id,
    p_full_name: v.fullName,
    p_phone: v.phone,
    p_role: v.role,
    p_org_unit_id: v.orgUnitId,
    p_department: v.department,
  });
  if (error) return { message: errorMessage(error), values };
  refresh();
  return { ok: true, message: "تم حفظ التعديلات." };
}

const idSchema = z.uuid();

export async function setActiveAction(id: string, active: boolean): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_active", { p_target: id, p_active: active });
  if (error) return { message: errorMessage(error) };

  // Block (or allow) sign-in and token refresh at the Auth level too.
  // The app already refuses a disabled account on the next request (DAL + RLS).
  const { error: banError } = await createAdminClient().auth.admin.updateUserById(id, {
    ban_duration: active ? "none" : "876000h",
  });
  if (banError) console.error("set-active: auth ban not updated", banError.message);

  refresh();
  return { ok: true, message: active ? "تم تفعيل الحساب." : "تم تعطيل الحساب، ولن يستطيع صاحبه الدخول." };
}

export async function unlockAction(id: string): Promise<ActionState> {
  await requireRole("super_admin");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_unlock", { p_target: id });
  if (error) return { message: errorMessage(error) };
  refresh();
  return { ok: true, message: "تم فك قفل الحساب." };
}

/** USR-03: for good. The database checks the caller and open work, and erases the sign-in with the account. */
export async function deleteAccountAction(id: string): Promise<ActionState> {
  await requireRole("super_admin");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_account", { p_target: id });
  if (error) return { message: errorMessage(error) };
  refresh();
  return { ok: true, message: "تم حذف الحساب نهائيًا." };
}

export type NewPasswordState = ActionState & { credentials?: { username: string; password: string } };

/**
 * USR-02: the Super Admin replaces a forgotten password. The old one stops, every device is signed
 * out, and the new one is returned once. The database checks the caller, lifts a lock and audits it.
 */
export async function newPasswordAction(id: string): Promise<NewPasswordState> {
  await requireRole("super_admin");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_begin_password_reset", { p_target: id });
  if (error) return { message: errorMessage(error) };
  const { data: target } = await supabase.from("profiles").select("username").eq("id", id).single();

  const password = generatePassword();
  const { data: updated, error: authError } = await createAdminClient().auth.admin.updateUserById(id, { password });
  if (authError || !updated.user?.email || !target) return { message: GENERIC_ERROR };

  await endAllSessions(updated.user.email, password);
  refresh();
  return { ok: true, credentials: { username: target.username, password } };
}
