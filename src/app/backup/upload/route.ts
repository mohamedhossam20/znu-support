import { getCurrentUser } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { errorMessage } from "@/lib/errors";
import { BackupError, MAX_BACKUP_BYTES, readBackup } from "@/lib/backup/format";
import { clearUploads, saveUpload } from "@/lib/backup/storage";

// §20.3 steps 1–5: upload, integrity check, compatibility check, preview. Nothing is restored here.
// A route handler (not a server action) because a backup can be far larger than an action body,
// and it is left out of the proxy so the body is not buffered twice (see src/proxy.ts).

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function readCapped(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BACKUP_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BACKUP_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function POST(request: Request) {
  // Same-origin only (the session cookie is SameSite=Lax, this is a second lock).
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return json({ error: "طلب غير مسموح." }, 403);
  const user = await getCurrentUser();
  if (!user || user.role !== "super_admin") return json({ error: "ليس لديك صلاحية لتنفيذ هذه العملية." }, 403);

  const fileName = decodeURIComponent(request.headers.get("x-file-name") ?? "").slice(0, 200);
  if (!/\.zip$/i.test(fileName)) return json({ error: "الملف يجب أن يكون نسخة احتياطية بصيغة ‎.zip." }, 400);
  const bytes = await readCapped(request);
  if (!bytes) return json({ error: "حجم الملف أكبر من الحد المسموح (200 ميجابايت)." }, 413);
  if (bytes.length === 0) return json({ error: "اختر ملف النسخة الاحتياطية." }, 400);

  let backup;
  try {
    backup = readBackup(bytes, process.env.BACKUP_ENCRYPTION_KEY);
  } catch (e) {
    return json({ error: e instanceof BackupError ? e.message : "تعذر قراءة الملف." }, 400);
  }
  const { manifest, checksum, tables } = backup;
  const admin = createAdminClient();
  const { data: id, error } = await admin.rpc("backup_restore_begin", {
    p_actor: user.id,
    p_file_name: fileName,
    p_checksum: checksum,
    p_size: bytes.length,
    p_manifest: {
      created_at: manifest.created_at,
      created_by: manifest.created_by,
      app_version: manifest.app_version,
      schema_version: manifest.schema_version,
      auth_version: manifest.auth_version,
      counts: manifest.counts,
      tables: tables.map((t) => ({ name: t.name, columns: t.columns })),
    },
  });
  if (error || typeof id !== "string") return json({ error: errorMessage(error) }, 400);

  // Older previews were closed by backup_restore_begin: drop their files too.
  await clearUploads();
  await saveUpload(id, bytes);
  return json({ id });
}
