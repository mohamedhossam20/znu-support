import { getCurrentUser } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBackupFile } from "@/lib/backup/storage";

/** Download of a backup kept on the server (Super Admin only, every download audited). */
export async function GET(_request: Request, ctx: RouteContext<"/backup/download/[id]">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || user.role !== "super_admin") return new Response("Unauthorized", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const { data: name, error } = await createAdminClient().rpc("backup_log_download", { p_actor: user.id, p_id: id });
  if (error || typeof name !== "string") return new Response("Not found", { status: 404 });
  let bytes: Uint8Array;
  try {
    bytes = await readBackupFile(name);
  } catch {
    return new Response("الملف غير موجود على السيرفر.", { status: 404 });
  }
  return new Response(bytes.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
    },
  });
}
