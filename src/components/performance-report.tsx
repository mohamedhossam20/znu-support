import Link from "next/link";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/errors";
import { PERFORMANCE_COLUMNS } from "@/lib/export/datasets";
import { defaultPerformanceRange, type PerformanceRow } from "@/lib/performance";
import { DAY } from "@/lib/tickets/filters";
import { Alert, PageTitle, buttonClass } from "@/components/ui";
import { ExportPanel } from "@/components/export-panel";
import { formatMinutes } from "@/components/dashboard";

/**
 * Technician performance (§15.5, §18.2) for the Super Admin and engineers. Counts and average
 * times only, listed by name: no rating, score or ranking.
 */
export async function PerformanceReport({ base, searchParams }: { base: string; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin", "engineer");
  const params = await searchParams;
  const range = defaultPerformanceRange();
  const from = typeof params.from === "string" && DAY.test(params.from) ? params.from : range.from;
  const to = typeof params.to === "string" && DAY.test(params.to) ? params.to : range.to;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("technician_performance", { p_from: from, p_to: to });
  const rows = (data ?? []) as PerformanceRow[];
  const n = (v: number | null) => (v === null ? "—" : formatMinutes(Number(v)));

  return (
    <>
      <PageTitle
        title="أداء الفنيين"
        description="أرقام وأوقات لكل فني في المدة المختارة، مرتبة بالاسم. الأوقات محسوبة من لحظة الإسناد."
      />
      <div className="flex flex-col gap-md">
        <form action={base} className="flex flex-wrap items-end gap-md rounded-md border border-outline bg-surface-container p-md">
          <label className="flex flex-col gap-xxs text-label-lg">
            من تاريخ
            <input type="date" name="from" defaultValue={from} required className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <label className="flex flex-col gap-xxs text-label-lg">
            إلى تاريخ
            <input type="date" name="to" defaultValue={to} required className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <button type="submit" className={buttonClass("primary")}>
            عرض
          </button>
          <Link href={base} className={buttonClass("text")}>
            آخر 30 يومًا
          </Link>
        </form>
        <p className="text-label-md text-on-surface-variant">أقصى مدة سنة واحدة.</p>

        {error ? (
          <Alert tone="error">{errorMessage(error)}</Alert>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-outline p-lg text-center text-body-md text-on-surface-variant">لا يوجد فنيون في هذه المدة.</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-outline">
            <table className="w-full text-body-md">
              <caption className="sr-only">أداء الفنيين من {from} إلى {to}</caption>
              <thead className="bg-surface-high text-label-lg">
                <tr>
                  <th scope="col" className="px-sm py-xs text-start">الفني</th>
                  <th scope="col" className="px-sm py-xs text-start">المستلمة</th>
                  <th scope="col" className="px-sm py-xs text-start">المنجزة</th>
                  <th scope="col" className="px-sm py-xs text-start">المعلقة الآن</th>
                  <th scope="col" className="px-sm py-xs text-start">المصعّدة</th>
                  <th scope="col" className="px-sm py-xs text-start">متوسط الاستجابة</th>
                  <th scope="col" className="px-sm py-xs text-start">متوسط الحل</th>
                  <th scope="col" className="px-sm py-xs text-start">طلبات النقل</th>
                  <th scope="col" className="px-sm py-xs text-start">تنبيهات التأخير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {rows.map((r) => (
                  <tr key={r.technician_id}>
                    <th scope="row" className="px-sm py-xs text-start font-normal">
                      {r.full_name}
                      {!r.is_active && <span className="ms-xs text-label-md text-on-surface-variant">(معطّل)</span>}
                    </th>
                    <td className="px-sm py-xs">{r.assigned}</td>
                    <td className="px-sm py-xs">{r.completed}</td>
                    <td className="px-sm py-xs">{r.pending}</td>
                    <td className="px-sm py-xs">{r.escalated}</td>
                    <td className="px-sm py-xs">{n(r.avg_response_minutes)}</td>
                    <td className="px-sm py-xs">{n(r.avg_resolution_minutes)}</td>
                    <td className="px-sm py-xs">{r.transfers}</td>
                    <td className="px-sm py-xs">{r.overdue_alerts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-label-md text-on-surface-variant">
          الاستجابة: من الإسناد حتى «في الطريق». الحل: من الإسناد حتى الإغلاق. «المعلقة الآن» لا تتأثر بالمدة.
        </p>

        <ExportPanel
          kind="technician_performance"
          title="تصدير التقرير"
          columns={PERFORMANCE_COLUMNS.map(({ key, label }) => ({ key, label }))}
          from={from}
          to={to}
          datesRequired
        />
      </div>
    </>
  );
}
