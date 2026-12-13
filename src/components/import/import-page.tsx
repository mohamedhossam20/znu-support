import Link from "next/link";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { IMPORT_DEFS, IMPORT_ENTITIES, IMPORT_ROLES, VALUE_LABELS, isImportEntity, type ImportEntity } from "@/lib/import/entities";
import { formatDateTime } from "@/lib/tickets/types";
import { Alert, Badge, Card, PageTitle, buttonClass, cx } from "@/components/ui";
import { UploadForm } from "@/components/import/upload-form";
import { ConfirmPanel } from "@/components/import/confirm-panel";

type Params = Record<string, string | string[] | undefined>;
type Batch = {
  id: string;
  entity_type: ImportEntity;
  file_name: string;
  status: "preview" | "confirmed" | "cancelled";
  total_rows: number;
  inserted_count: number;
  ignored_count: number;
  rejected_count: number;
  created_at: string;
  confirmed_at: string | null;
};
type Row = {
  row_number: number;
  data: Record<string, string | number | null>;
  result: "accepted" | "duplicate" | "rejected";
  reason: string | null;
  outcome: "inserted" | "ignored" | "failed" | null;
  outcome_reason: string | null;
};

const STATUS: Record<Batch["status"], { label: string; tone: "info" | "success" | "neutral" }> = {
  preview: { label: "بانتظار التأكيد", tone: "info" },
  confirmed: { label: "تم الاستيراد", tone: "success" },
  cancelled: { label: "أُلغي", tone: "neutral" },
};

/** Desktop only (OPN-19, TESTING_PLAN U3). */
function DesktopOnly() {
  return (
    <Card className="lg:hidden">
      <p className="text-body-md">استيراد Excel متاح من الكمبيوتر فقط. افتح هذه الصفحة من جهاز كمبيوتر.</p>
    </Card>
  );
}

/** Excel import wizard (Planning §16, M-08): choose, upload, preview, confirm, summary. */
export async function ImportPage({ base, searchParams }: { base: string; searchParams: Promise<Params> }) {
  const user = await requireRole("super_admin", "engineer");
  const params = await searchParams;
  const allowed = IMPORT_ENTITIES.filter((e) => IMPORT_ROLES[e].includes(user.role));
  const batchId = typeof params.batch === "string" && /^[0-9a-f-]{36}$/i.test(params.batch) ? params.batch : null;

  return (
    <>
      <PageTitle
        title="استيراد من Excel"
        description="ارفع الملف، راجع المعاينة، ثم أكّد. تُضاف الصفوف الجديدة فقط، ولا يُعدَّل أو يُحذف أي شيء موجود."
      />
      <DesktopOnly />
      <div className="hidden lg:block">
        {batchId ? (
          <BatchView base={base} batchId={batchId} />
        ) : (
          <Start base={base} allowed={allowed} entity={isImportEntity(params.entity) && allowed.includes(params.entity) ? params.entity : allowed[0]} />
        )}
      </div>
    </>
  );
}

async function Start({ base, allowed, entity }: { base: string; allowed: ImportEntity[]; entity: ImportEntity }) {
  const def = IMPORT_DEFS[entity];
  const supabase = await createClient();
  const { data } = await supabase
    .from("import_batches")
    .select("id, entity_type, file_name, status, total_rows, inserted_count, ignored_count, rejected_count, created_at, confirmed_at")
    .order("created_at", { ascending: false })
    .limit(10);
  const recent = (data ?? []) as Batch[];

  return (
    <div className="flex flex-col gap-lg">
      {allowed.length > 1 && (
        <nav aria-label="نوع البيانات" className="flex flex-wrap gap-xs">
          {allowed.map((e) => (
            <Link
              key={e}
              href={`${base}?entity=${e}`}
              aria-current={e === entity ? "page" : undefined}
              className={cx(
                "inline-flex items-center rounded-full border px-md py-xs text-label-lg",
                e === entity ? "border-accent bg-accent/15 text-on-surface" : "border-outline text-on-surface-variant",
              )}
            >
              {IMPORT_DEFS[e].label}
            </Link>
          ))}
        </nav>
      )}
      <div className="grid grid-cols-[3fr_2fr] gap-lg items-start">
        <Card className="flex flex-col gap-md">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <h2 className="font-display text-body-lg font-bold">أعمدة ملف {def.label}</h2>
            <a href={`/import/template/${entity}`} className={buttonClass("secondary")}>
              تنزيل القالب
            </a>
          </div>
          <table className="w-full text-body-md">
            <thead className="text-label-lg text-on-surface-variant">
              <tr>
                <th scope="col" className="py-xs text-start">العمود</th>
                <th scope="col" className="py-xs text-start">مطلوب</th>
                <th scope="col" className="py-xs text-start">ملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {def.columns.map((c) => (
                <tr key={c.key}>
                  <td className="py-xs pe-sm whitespace-nowrap">{c.header}</td>
                  <td className="py-xs pe-sm">{c.required ? "نعم" : "لا"}</td>
                  <td className="py-xs text-on-surface-variant">{c.hint}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-label-md text-on-surface-variant">
            الصف الأول عناوين الأعمدة، وكل صف بعده سجل واحد. الحد الأقصى {def.maxRows} صف في الملف.
            {entity === "places" && " المبنى أو الدور غير الموجود يُنشأ، والموجود يُستخدم كما هو دون تعديل."}
            {entity === "users" && " بعد التأكيد يُنزَّل ملف بأسماء الدخول وكلمات السر مرة واحدة فقط، ويصل لكل مستخدم رابط على بريده."}
          </p>
        </Card>
        <Card>
          <h2 className="font-display text-body-lg font-bold mb-md">رفع الملف</h2>
          <UploadForm entity={entity} />
        </Card>
      </div>

      <Card>
        <h2 className="font-display text-body-lg font-bold mb-md">آخر عمليات الاستيراد</h2>
        {recent.length === 0 ? (
          <p className="text-body-md text-on-surface-variant">لا توجد عمليات بعد.</p>
        ) : (
          <table className="w-full text-body-md">
            <thead className="text-label-lg text-on-surface-variant">
              <tr>
                <th scope="col" className="py-xs text-start">الملف</th>
                <th scope="col" className="py-xs text-start">النوع</th>
                <th scope="col" className="py-xs text-start">الحالة</th>
                <th scope="col" className="py-xs text-start">النتيجة</th>
                <th scope="col" className="py-xs text-start">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {recent.map((b) => (
                <tr key={b.id}>
                  <td className="py-xs pe-sm">
                    <Link href={`${base}?batch=${b.id}`} className="text-primary underline">
                      {b.file_name}
                    </Link>
                  </td>
                  <td className="py-xs pe-sm">{IMPORT_DEFS[b.entity_type].label}</td>
                  <td className="py-xs pe-sm">
                    <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge>
                  </td>
                  <td className="py-xs pe-sm">
                    {b.status === "confirmed" ? `أُضيف ${b.inserted_count} · تُجوهل ${b.ignored_count} · رُفض ${b.rejected_count}` : `${b.total_rows} صف`}
                  </td>
                  <td className="py-xs">{formatDateTime(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

async function BatchView({ base, batchId }: { base: string; batchId: string }) {
  const supabase = await createClient();
  const { data: batch } = await supabase
    .from("import_batches")
    .select("id, entity_type, file_name, status, total_rows, inserted_count, ignored_count, rejected_count, created_at, confirmed_at")
    .eq("id", batchId)
    .maybeSingle<Batch>();
  if (!batch) {
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="error">عملية الاستيراد غير موجودة.</Alert>
        <Link href={base} className={buttonClass("secondary", "self-start")}>
          رجوع
        </Link>
      </div>
    );
  }
  const { data } = await supabase
    .from("import_rows")
    .select("row_number, data, result, reason, outcome, outcome_reason")
    .eq("batch_id", batchId)
    .order("row_number");
  const rows = (data ?? []) as Row[];
  const def = IMPORT_DEFS[batch.entity_type];
  const by = (r: Row["result"]) => rows.filter((x) => x.result === r);
  const accepted = by("accepted");
  const notImported = rows.filter((r) => r.result !== "accepted" || r.outcome === "failed" || r.outcome === "ignored");

  return (
    <div className="flex flex-col gap-lg">
      <Card className="flex flex-col gap-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="font-display text-body-lg font-bold">{batch.file_name}</h2>
            <p className="text-label-md text-on-surface-variant">
              {def.label} · رُفع في {formatDateTime(batch.created_at)}
              {batch.confirmed_at && ` · أُكّد في ${formatDateTime(batch.confirmed_at)}`}
            </p>
          </div>
          <Badge tone={STATUS[batch.status].tone}>{STATUS[batch.status].label}</Badge>
        </div>
        <dl className="grid grid-cols-4 gap-sm">
          {(batch.status === "confirmed"
            ? [
                ["عدد الصفوف", batch.total_rows],
                ["أُضيف", batch.inserted_count],
                ["تم تجاهله (مكرر)", batch.ignored_count],
                ["مرفوض", batch.rejected_count],
              ]
            : [
                ["عدد الصفوف", batch.total_rows],
                ["مقبول (سيُضاف)", accepted.length],
                ["مكرر (سيُتجاهل)", by("duplicate").length],
                ["مرفوض", by("rejected").length],
              ]
          ).map(([label, n]) => (
            <div key={label} className="rounded-sm border border-outline px-md py-sm">
              <dt className="text-label-md text-on-surface-variant">{label}</dt>
              <dd className="font-display text-headline-sm">{n}</dd>
            </div>
          ))}
        </dl>
        {batch.status === "preview" && (
          <ConfirmPanel batchId={batch.id} accepted={accepted.length} isUsers={batch.entity_type === "users"} />
        )}
        <div className="flex flex-wrap gap-xs">
          {notImported.length > 0 && (
            <a href={`/import/report/${batch.id}`} className={buttonClass("secondary")}>
              تنزيل الصفوف غير المستوردة وأسبابها
            </a>
          )}
          <Link href={`${base}?entity=${batch.entity_type}`} className={buttonClass("text")}>
            استيراد ملف آخر
          </Link>
        </div>
      </Card>

      <RowsTable title="المرفوضة" rows={by("rejected")} def={def} reason />
      <RowsTable title="المكررة" rows={by("duplicate")} def={def} reason />
      <RowsTable title={batch.status === "confirmed" ? "المقبولة" : "المقبولة (ستُضاف عند التأكيد)"} rows={accepted} def={def} outcome={batch.status === "confirmed"} />
    </div>
  );
}

const OUTCOME: Record<NonNullable<Row["outcome"]>, string> = { inserted: "أُضيف", ignored: "تم تجاهله", failed: "تعذر الحفظ" };

function RowsTable({
  title,
  rows,
  def,
  reason,
  outcome,
}: {
  title: string;
  rows: Row[];
  def: (typeof IMPORT_DEFS)[ImportEntity];
  reason?: boolean;
  outcome?: boolean;
}) {
  if (rows.length === 0) return null;
  const cols = def.columns.filter((c) => def.preview.includes(c.key));
  const show = (key: string, v: string | number | null | undefined) =>
    v === null || v === undefined || v === "" ? "—" : (VALUE_LABELS[key]?.[String(v)] ?? String(v));
  return (
    <Card>
      <h2 className="font-display text-body-lg font-bold mb-md">
        {title} ({rows.length})
      </h2>
      <div className="max-h-[480px] overflow-auto rounded-sm border border-outline">
        <table className="w-full text-body-md">
          <thead className="sticky top-0 bg-surface-high text-label-lg">
            <tr>
              <th scope="col" className="px-sm py-xs text-start">الصف</th>
              {cols.map((c) => (
                <th key={c.key} scope="col" className="px-sm py-xs text-start">
                  {c.header}
                </th>
              ))}
              {reason && <th scope="col" className="px-sm py-xs text-start">السبب</th>}
              {outcome && <th scope="col" className="px-sm py-xs text-start">النتيجة</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {rows.map((r) => (
              <tr key={r.row_number}>
                <td className="px-sm py-xs">{r.row_number}</td>
                {cols.map((c) => (
                  <td key={c.key} className="px-sm py-xs" dir={c.key === "email" || c.key === "building_code" || c.key === "number" ? "ltr" : undefined}>
                    {show(c.key, r.data[c.key])}
                  </td>
                ))}
                {reason && <td className="px-sm py-xs text-error">{r.reason}</td>}
                {outcome && (
                  <td className="px-sm py-xs">
                    {r.outcome ? OUTCOME[r.outcome] : "—"}
                    {r.outcome_reason && <span className="block text-label-md text-on-surface-variant">{r.outcome_reason}</span>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
