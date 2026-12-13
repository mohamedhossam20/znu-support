import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { STATUS_LABELS, formatDateTime, type TicketStatus } from "@/lib/tickets/types";
import { Card, PageSkeleton, PageTitle, cx } from "@/components/ui";
import { BarList, DayColumns, StatTile, formatMinutes } from "@/components/dashboard";

export const metadata: Metadata = { title: "لوحة تحكم المشرف العام" };

type Dashboard = {
  days: number;
  counts: Record<"total" | "new" | "assigned" | "in_progress" | "escalated" | "closed" | "cancelled" | "unassigned" | "overdue", number>;
  period: { created: number; closed: number; avg_response_minutes: number | null; avg_resolution_minutes: number | null; transfers: number; urgent: number; normal: number };
  technicians: { active: number; available: number; busy: number };
  engineers: { active: number; busy: number };
  by_day: { day: string; count: number }[];
  by_category: { label: string; count: number }[];
  by_building: { label: string; count: number }[];
  recurring: { place: string; category: string; count: number }[];
  latest: { created_at: string; to_status: TicketStatus; ticket_number: string; actor: string }[];
};

const PERIODS = [7, 30, 90] as const;

/** Super Admin dashboard (Planning §15.1). Live: the bell refreshes it when something happens. */
async function DashboardContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin");
  const wanted = Number((await searchParams).days);
  const days = (PERIODS as readonly number[]).includes(wanted) ? wanted : 30;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_dashboard", { p_days: days });
  if (error || !data) return <p className="text-error">تعذر تحميل المؤشرات.</p>;
  const d = data as Dashboard;
  const c = d.counts;

  return (
    <>
      <PageTitle
        title="لوحة تحكم المشرف العام"
        description="الأرقام العليا لكل البلاغات الآن، والرسوم للفترة المختارة."
        actions={
          <nav aria-label="الفترة" className="flex gap-xs">
            {PERIODS.map((p) => (
              <Link
                key={p}
                href={`/admin?days=${p}`}
                aria-current={p === days ? "page" : undefined}
                className={cx("rounded-full border px-md py-xs text-label-lg", p === days ? "border-accent bg-accent/15" : "border-outline text-on-surface-variant")}
              >
                آخر {p} يوم
              </Link>
            ))}
          </nav>
        }
      />
      <div className="flex flex-col gap-lg">
        <section aria-label="البلاغات الآن" className="grid grid-cols-2 gap-md md:grid-cols-3 xl:grid-cols-5">
          <StatTile label="إجمالي البلاغات" value={c.total} href="/admin/tickets?view=all" />
          <StatTile label="بانتظار الإسناد" value={c.unassigned} href="/admin/tickets?view=unassigned" tone={c.unassigned ? "error" : undefined} />
          <StatTile label="مُسندة لم تُقبل" value={c.assigned} href="/admin/tickets?view=open" />
          <StatTile label="جارٍ العمل عليها" value={c.in_progress} href="/admin/tickets?view=open" />
          <StatTile label="مُصعّدة للمهندسين" value={c.escalated} href="/admin/tickets?view=escalations" />
          <StatTile label="متأخرة (تنبيه 10 دقائق)" value={c.overdue} tone={c.overdue ? "error" : undefined} hint="فني لم يتحرك أو تصعيد لم يُقبل" />
          <StatTile label="تم الحل وأُغلقت" value={c.closed} href="/admin/tickets?view=closed" />
          <StatTile label="ملغاة" value={c.cancelled} href="/admin/tickets?view=cancelled" />
          <StatTile label="الفنيون المتاحون الآن" value={`${d.technicians.available} من ${d.technicians.active}`} hint={`${d.technicians.busy} يعمل على بلاغ`} />
          <StatTile label="المهندسون" value={d.engineers.active} hint={`${d.engineers.busy} مسؤول عن تصعيد الآن`} />
        </section>

        <section aria-label={`آخر ${days} يوم`} className="grid grid-cols-2 gap-md md:grid-cols-3 xl:grid-cols-6">
          <StatTile label="بلاغات الفترة" value={d.period.created} />
          <StatTile label="أُغلقت منها" value={d.period.closed} />
          <StatTile label="متوسط الاستجابة" value={formatMinutes(d.period.avg_response_minutes)} hint="من الإسناد حتى «في الطريق»" />
          <StatTile label="متوسط الحل" value={formatMinutes(d.period.avg_resolution_minutes)} hint="من البلاغ حتى الإغلاق" />
          <StatTile label="طلبات النقل" value={d.period.transfers} />
          <StatTile label="الأولوية" value={`${d.period.urgent} عاجل`} hint={`${d.period.normal} عادي`} />
        </section>

        <div className="grid gap-lg xl:grid-cols-2">
          <Card className="flex flex-col gap-md">
            <h2 className="text-title-md">البلاغات في كل يوم</h2>
            <DayColumns rows={d.by_day} />
          </Card>
          <Card className="flex flex-col gap-md">
            <h2 className="text-title-md">آخر النشاط</h2>
            {d.latest.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">لا يوجد نشاط بعد.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-outline">
                {d.latest.map((a, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-sm py-xs">
                    <span className="text-body-sm">
                      <Link href={`/admin/tickets/${a.ticket_number}`} className="font-mono text-primary hover:underline" dir="ltr">
                        {a.ticket_number}
                      </Link>{" "}
                      {STATUS_LABELS[a.to_status]} · {a.actor}
                    </span>
                    <span className="text-label-sm text-on-surface-variant">{formatDateTime(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="flex flex-col gap-md">
            <h2 className="text-title-md">حسب نوع العطل</h2>
            <BarList rows={d.by_category} empty="لا توجد بلاغات في الفترة." />
          </Card>
          <Card className="flex flex-col gap-md">
            <h2 className="text-title-md">حسب المبنى</h2>
            <BarList rows={d.by_building} empty="لا توجد بلاغات في الفترة." />
          </Card>
          <Card className="flex flex-col gap-md xl:col-span-2">
            <h2 className="text-title-md">أعطال متكررة</h2>
            <p className="text-body-sm text-on-surface-variant">نفس العطل في نفس المكان مرتين أو أكثر خلال الفترة.</p>
            {d.recurring.length === 0 ? (
              <p className="text-body-md text-on-surface-variant">لا توجد أعطال متكررة.</p>
            ) : (
              <table className="w-full text-body-sm">
                <thead className="text-start text-label-md text-on-surface-variant">
                  <tr>
                    <th className="py-xs text-start font-normal">المكان</th>
                    <th className="py-xs text-start font-normal">العطل</th>
                    <th className="py-xs text-start font-normal">المرات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {d.recurring.map((r) => (
                    <tr key={r.place + r.category}>
                      <td className="py-xs">{r.place}</td>
                      <td className="py-xs">{r.category}</td>
                      <td className="py-xs tabular-nums">{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

export default function Dashboard(props: PageProps<"/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DashboardContent searchParams={props.searchParams} />
    </Suspense>
  );
}
