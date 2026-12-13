import { getCurrentUser } from "@/lib/auth/dal";
import { IMPORT_DEFS, IMPORT_ROLES, isImportEntity } from "@/lib/import/entities";
import { buildXlsx } from "@/lib/export/xlsx";

/** Empty template with the expected headers (required ones marked with *). */
export async function GET(_request: Request, ctx: RouteContext<"/import/template/[entity]">) {
  const { entity } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!isImportEntity(entity) || !IMPORT_ROLES[entity].includes(user.role)) return new Response("Not found", { status: 404 });
  const def = IMPORT_DEFS[entity];
  const file = buildXlsx({ sheetName: def.label, header: def.columns.map((c) => (c.required ? `${c.header} *` : c.header)), rows: [] });
  return new Response(file.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="template-${entity}.xlsx"; filename*=UTF-8''${encodeURIComponent(def.fileName)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
