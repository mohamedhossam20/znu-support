"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";
import { BackupError, backupFileName, buildBackup, chunkRows, readBackup, type DatabaseDump } from "@/lib/backup/format";
import { backupExists, readUpload, removeBackup, removeUpload, saveBackup } from "@/lib/backup/storage";
import { APP_VERSION } from "@/lib/backup/version";

const PAGE = "/admin/settings/backup";

/** §20.2: the whole database, accounts included (IMP-08), encrypted and kept on the server. */
export async function createBackupAction(): Promise<ActionState> {
  const user = await requireRole("super_admin");
  const key = process.env.BACKUP_ENCRYPTION_KEY;
  if (!key) return { message: "مفتاح تشفير النسخ (BACKUP_ENCRYPTION_KEY) غير مضبوط على السيرفر." };
  const admin = createAdminClient();

  const { data, error } = await admin.rpc("backup_export", { p_actor: user.id });
  if (error || !data) return { message: errorMessage(error) };
  const dump = data as DatabaseDump;
  const { bytes, manifest, checksum } = buildBackup(dump, { key, appVersion: APP_VERSION, createdBy: user.fullName });

  let name = backupFileName(new Date(manifest.created_at));
  for (let i = 2; await backupExists(name); i++) name = name.replace(/(-\d+)?\.zip$/, `-${i}.zip`);
  try {
    await saveBackup(name, bytes);
  } catch {
    return { message: "تعذر حفظ ملف النسخة على السيرفر. تأكد من مساحة القرص وصلاحيات مجلد النسخ." };
  }
  const { error: recordError } = await admin.rpc("backup_record", {
    p_actor: user.id,
    p_file_name: name,
    p_checksum: checksum,
    p_size: bytes.length,
    p_schema_version: manifest.schema_version,
    p_app_version: manifest.app_version,
    p_counts: manifest.counts,
  });
  if (recordError) {
    await removeBackup(name);
    return { message: errorMessage(recordError) };
  }
  revalidatePath(PAGE);
  return { ok: true, message: `تم إنشاء النسخة ${name}.` };
}

/** No automatic deletion (IMP-07): the admin removes a backup himself, and it is audited. */
export async function deleteBackupAction(id: string): Promise<ActionState> {
  const user = await requireRole("super_admin");
  if (!z.uuid().safeParse(id).success) return { message: GENERIC_ERROR };
  const { data: name, error } = await createAdminClient().rpc("backup_delete", { p_actor: user.id, p_id: id });
  if (error || typeof name !== "string") return { message: errorMessage(error) };
  await removeBackup(name);
  revalidatePath(PAGE);
  return { ok: true, message: "تم حذف النسخة." };
}

export async function cancelRestoreAction(id: string): Promise<ActionState> {
  const user = await requireRole("super_admin");
  if (!z.uuid().safeParse(id).success) return { message: GENERIC_ERROR };
  const { error } = await createAdminClient().rpc("backup_restore_cancel", { p_actor: user.id, p_id: id });
  await removeUpload(id);
  if (error) return { message: errorMessage(error) };
  revalidatePath(PAGE);
  return { ok: true, message: "تم إلغاء الاستعادة، ولم يتغير شيء." };
}

/**
 * §20.3 steps 6–8: maintenance on, the file checked again, the data sent in chunks, then one
 * transaction replaces everything. On success everyone (this admin too) is signed out.
 */
export async function confirmRestoreAction(id: string, confirmText: string): Promise<ActionState> {
  const user = await requireRole("super_admin");
  if (!z.uuid().safeParse(id).success) return { message: GENERIC_ERROR };
  if (confirmText.trim() !== "استعادة") return { fieldErrors: { confirm: "اكتب كلمة «استعادة» للتأكيد." } };

  let tables;
  try {
    tables = readBackup(await readUpload(id), process.env.BACKUP_ENCRYPTION_KEY).tables;
  } catch (e) {
    return { message: e instanceof BackupError ? e.message : "ملف الاستعادة لم يعد موجودًا على السيرفر. ارفعه مرة أخرى." };
  }

  const admin = createAdminClient();
  const claim = await admin.rpc("backup_restore_claim", { p_actor: user.id, p_id: id });
  if (claim.error) return { message: errorMessage(claim.error) };

  const fail = async (reason: string, error?: unknown) => {
    await admin.rpc("backup_restore_fail", { p_actor: user.id, p_id: id, p_reason: reason });
    revalidatePath(PAGE);
    return {
      message: `${error ? errorMessage(error) : GENERIC_ERROR} لم تتغير أي بيانات، لكن وضع الصيانة ما زال يعمل: أوقفه من صفحة وضع الصيانة بعد المراجعة.`,
    };
  };

  for (const table of tables) {
    const chunks = chunkRows(table.rows);
    for (let i = 0; i < chunks.length; i++) {
      const { error } = await admin.rpc("backup_stage", {
        p_actor: user.id, p_id: id, p_table: table.name, p_chunk: i, p_rows: chunks[i],
      });
      if (error) return fail(`stage ${table.name}: ${error.message}`, error);
    }
  }
  const { error } = await admin.rpc("backup_apply", { p_actor: user.id, p_id: id });
  if (error) return fail(`apply: ${error.message}`, error);

  await removeUpload(id);
  // Sessions were not restored: clear this browser's cookies too.
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?restored=1");
}
