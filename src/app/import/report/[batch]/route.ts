import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { IMPORT_DEFS, VALUE_LABELS, isImportEntity } from "@/lib/import/entities";
import { buildXlsx } from "@/lib/export/xlsx";

/** The rows that were not imported, with the reason, to fix and upload again (M-08). RLS limits it to the user's batches. */
export async function GET(_request: Request, ctx: RouteContext<"/import/report/[batch]">) {
  const { batch } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || (user.role !== "super_admin" && user.role !== "engineer")) return new Response("Unauthorized", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(batch)) return new Response("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: b } = await supabase.from("import_batches").select("entity_type").eq("id", batch).maybeSingle();
  if (!b || !isImportEntity(b.entity_type)) return new Response("Not found", { status: 404 });
  const { data } = await supabase
    .from("import_rows")
    .select("row_number, data, result, reason, outcome, outcome_reason")
    .eq("batch_id", batch)
    .order("row_number");
  type Row = { row_number: number; data: Record<string, unknown>; result: string; reason: string | null; outcome: string | null; outcome_reason: string | null };
  const def = IMPORT_DEFS[b.entity_type];
  const rows = ((data ?? []) as Row[])
    .filter((r) => r.result !== "accepted" || r.outcome === "failed" || r.outcome === "ignored")
    .map((r) => [
      r.row_number,
      r.result === "duplicate" || r.outcome === "ignored" ? "مكرر (تم تجاهله)" : "مرفوض",
      r.reason ?? r.outcome_reason ?? "",
      ...def.columns.map((c) => {
        const v = r.data[c.key];
        return v === null || v === undefined ? "" : (VALUE_LABELS[c.key]?.[String(v)] ?? String(v));
      }),
    ]);
  const file = buildXlsx({ sheetName: "الصفوف غير المستوردة", header: ["رقم الصف", "النتيجة", "السبب", ...def.columns.map((c) => c.header)], rows });
  return new Response(file.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="import-report.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
