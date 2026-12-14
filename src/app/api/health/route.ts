import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { APP_VERSION } from "@/lib/backup/version";

/**
 * Health check for deploy.sh and the uptime monitor: the app answers and reaches the database.
 * Public, and says nothing more than "ok" and the version.
 */
export async function GET() {
  await connection();
  const { error } = await createAdminClient().from("system_settings").select("key").limit(1);
  return Response.json(
    { ok: !error, version: APP_VERSION },
    { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
