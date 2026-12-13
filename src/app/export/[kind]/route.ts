import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { isExportKind, loadDataset, logExport } from "@/lib/export/datasets";
import { buildXlsx } from "@/lib/export/xlsx";

/** Params as pages see them: repeated keys (the ticked columns) become arrays. */
function paramsOf(url: URL): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const all = url.searchParams.getAll(key);
    out[key] = all.length > 1 ? all : all[0];
  }
  return out;
}

/** Excel export (§15.6): the user's own rows under RLS, logged in the audit log before download. */
export async function GET(request: NextRequest, ctx: RouteContext<"/export/[kind]">) {
  const { kind } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!isExportKind(kind)) return new Response("Not found", { status: 404 });

  const supabase = await createClient();
  const data = await loadDataset(kind, supabase, user, paramsOf(request.nextUrl));
  if (!data) return new Response("Forbidden", { status: 403 });
  await logExport(supabase, kind, "xlsx", data);

  const file = buildXlsx({ sheetName: data.title, header: data.header, rows: data.rows });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const name = `${kind}-${day}.xlsx`;
  return new Response(file.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
