import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { AUDIT_ACTIONS, applyAuditFilters, auditActionLabel, auditFilterJoins, readAuditFilters } from "@/lib/audit";
import { AUDIT_COLUMNS, AUDIT_SELECT } from "@/lib/export/datasets";
import { formatDateTime } from "@/lib/tickets/types";
import { PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import { ExportPanel } from "@/components/export-panel";

export const metadata: Metadata = { title: "سجل التدقيق" };

const PAGE_SIZE = 50;

const ENTITIES: Record<string, string> = {
  profile: "حساب",
  ticket: "بلاغ",
  building: "مبنى",
  floor: "دور",
  location: "موقع",
  org_unit: "كلية أو إدارة",
  issue_category: "نوع عطل",
  schedule_period: "فترة عمل",
  period: "فترة عمل محذوفة",
  closure: "إجازة",
  system_settings: "إعدادات النظام",
  release_version: "إصدار",
  import_batch: "دفعة استيراد",
  backup: "نسخة احتياطية",
  tickets: "تصدير بلاغات",
  audit_logs: "تصدير سجل التدقيق",
  technician_performance: "تصدير أداء الفنيين",
};

type Row = {
  id: number;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  old_values: unknown;
  new_values: unknown;
  ip: string | null;
  created_at: string;
  actor: { full_name: string; username: string } | null;
};

const pretty = (v: unknown) => JSON.stringify(v, null, 2);

/** Audit log (§17): read-only, Super Admin only (RLS), filtered and paged, exportable. */
async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin");
  const params = await searchParams;
  const f = readAuditFilters(params);
  const page = Math.max(1, Number(params.page) || 1);
  const supabase = await createClient();
  const { data, count } = await applyAuditFilters(
    supabase
      .from("audit_logs")
      .select([AUDIT_SELECT, ...auditFilterJoins(f)].join(", "), { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    f,
  );
  const rows = (data ?? []) as unknown as Row[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const filtered = Object.values(f).some(Boolean);
  const hidden = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const link = (p: number) => {
    const s = new URLSearchParams(hidden);
    if (p > 1) s.set("page", String(p));
    return `/admin/audit?${s}`;
  };

  return (
    <>
      <PageTitle title="سجل التدقيق" description="كل العمليات المهمة في النظام. السجل للقراءة فقط ولا يمكن تعديله أو حذفه." />
      <div className="flex flex-col gap-md">
        <form action="/admin/audit" className="grid gap-md rounded-md border border-outline bg-surface-container p-md sm:grid-cols-2 xl:grid-cols-5">
          <label className="flex flex-col gap-xxs text-label-lg">
            العملية
            <select name="action" defaultValue={f.action} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md">
              <option value="">الكل</option>
              {Object.entries(AUDIT_ACTIONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-xxs text-label-lg">
            المستخدم (الاسم أو اسم المستخدم)
            <input name="actor" defaultValue={f.actor} maxLength={60} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <label className="flex flex-col gap-xxs text-label-lg">
            نوع العنصر
            <select name="entity" defaultValue={f.entity} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md">
              <option value="">الكل</option>
              {Object.entries(ENTITIES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-xxs text-label-lg">
            من تاريخ
            <input type="date" name="from" defaultValue={f.from} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <label className="flex flex-col gap-xxs text-label-lg">
            إلى تاريخ
            <input type="date" name="to" defaultValue={f.to} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <div className="flex items-end gap-xs sm:col-span-2 xl:col-span-5">
            <button type="submit" className={buttonClass("primary")}>
              تطبيق
            </button>
            {filtered && (
              <Link href="/admin/audit" className={buttonClass("text")}>
                مسح الفلاتر
              </Link>
            )}
          </div>
        </form>

        <ExportPanel
          kind="audit_logs"
          title="تصدير السجل بالفلاتر الحالية"
          columns={AUDIT_COLUMNS.map(({ key, label }) => ({ key, label }))}
          hidden={hidden}
          from={f.from}
          to={f.to}
        />

        <p className="text-label-lg text-on-surface-variant">{count ?? 0} عملية</p>

        {rows.length === 0 ? (
          <p className="rounded-md border border-outline p-lg text-center text-body-md text-on-surface-variant">لا توجد عمليات بهذه الفلاتر.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-outline">
            <table className="w-full text-body-md">
              <thead className="bg-surface-high text-label-lg">
                <tr>
                  <th scope="col" className="px-sm py-xs text-start">الوقت</th>
                  <th scope="col" className="px-sm py-xs text-start">المستخدم</th>
                  <th scope="col" className="px-sm py-xs text-start">العملية</th>
                  <th scope="col" className="px-sm py-xs text-start">العنصر</th>
                  <th scope="col" className="px-sm py-xs text-start">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-sm py-xs whitespace-nowrap">{formatDateTime(r.created_at)}</td>
                    <td className="px-sm py-xs">
                      {r.actor ? (
                        <>
                          <span>{r.actor.full_name}</span>
                          <span dir="ltr" className="block text-label-md text-on-surface-variant">
                            {r.actor.username}
                          </span>
                        </>
                      ) : (
                        <span className="text-on-surface-variant">النظام</span>
                      )}
                    </td>
                    <td className="px-sm py-xs">{auditActionLabel(r.action)}</td>
                    <td className="px-sm py-xs">
                      {r.entity_type ? (ENTITIES[r.entity_type] ?? r.entity_type) : "—"}
                      {r.entity_id && (
                        <span dir="ltr" className="block max-w-[180px] truncate font-mono text-label-sm text-on-surface-variant" title={r.entity_id}>
                          {r.entity_id}
                        </span>
                      )}
                    </td>
                    <td className="px-sm py-xs">
                      {r.old_values || r.new_values || r.ip ? (
                        <details>
                          <summary className="cursor-pointer text-label-lg text-primary">عرض</summary>
                          <div className="mt-xs flex flex-col gap-xs text-label-md">
                            {r.ip && (
                              <p>
                                IP: <span dir="ltr">{r.ip}</span>
                              </p>
                            )}
                            {r.old_values != null && (
                              <div>
                                <p className="text-on-surface-variant">قبل</p>
                                <pre dir="ltr" className="max-w-[420px] overflow-x-auto whitespace-pre-wrap break-all rounded-xs bg-surface-high p-xs text-left">
                                  {pretty(r.old_values)}
                                </pre>
                              </div>
                            )}
                            {r.new_values != null && (
                              <div>
                                <p className="text-on-surface-variant">بعد</p>
                                <pre dir="ltr" className="max-w-[420px] overflow-x-auto whitespace-pre-wrap break-all rounded-xs bg-surface-high p-xs text-left">
                                  {pretty(r.new_values)}
                                </pre>
                              </div>
                            )}
                          </div>
                        </details>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <nav aria-label="الصفحات" className="flex items-center gap-sm">
            {page > 1 && (
              <Link href={link(page - 1)} className={buttonClass("secondary")}>
                السابق
              </Link>
            )}
            <span className="text-label-lg text-on-surface-variant">
              صفحة {page} من {pages}
            </span>
            {page < pages && (
              <Link href={link(page + 1)} className={buttonClass("secondary")}>
                التالي
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}
