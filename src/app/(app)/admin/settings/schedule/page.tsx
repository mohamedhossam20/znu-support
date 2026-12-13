import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Card, PageSkeleton, PageTitle } from "@/components/ui";
import { ClosureForm, DeleteScheduleItem, PeriodForm } from "@/components/schedule-forms";

export const metadata: Metadata = { title: "مواعيد العمل" };

const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
/** Saturday first, as the week is read in Egypt. */
const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

const hhmm = (t: string) => t.slice(0, 5);
const dateLabel = (d: string) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d));

type Day = { weekday: number; is_working: boolean; start_time: string; end_time: string };
type Period = { id: string; name: string; start_date: string; end_date: string; start_time: string; end_time: string };
type Closure = { id: string; name: string; start_date: string; end_date: string };

/** Working hours (Planning §11.3, OPN-18): the base week, exceptional periods, holidays. */
async function Schedule() {
  await requireRole("super_admin");
  const supabase = await createClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const [{ data: week }, { data: periods }, { data: closures }] = await Promise.all([
    supabase.from("work_schedule").select("weekday, is_working, start_time, end_time"),
    supabase.from("schedule_periods").select("id, name, start_date, end_date, start_time, end_time").gte("end_date", today).order("start_date"),
    supabase.from("closures").select("id, name, start_date, end_date").gte("end_date", today).order("start_date"),
  ]);
  const days = new Map(((week ?? []) as Day[]).map((d) => [d.weekday, d]));

  return (
    <>
      <PageTitle
        title="مواعيد العمل"
        description="البلاغات تُوزّع تلقائيًا على الفنيين داخل مواعيد العمل فقط. خارجها، تنتظر في قائمة غير المسندة."
      />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-lg">
        <Card className="xl:col-span-2">
          <h2 className="font-display text-body-lg font-bold mb-md">الدوام الأساسي</h2>
          <ul className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-sm">
            {WEEK_ORDER.map((n) => {
              const d = days.get(n);
              return (
                <li key={n} className="rounded-sm border border-outline px-md py-sm">
                  <p className="text-label-lg">{DAYS[n]}</p>
                  <p dir="ltr" className="text-right text-body-md text-on-surface-variant">
                    {d?.is_working ? `${hhmm(d.start_time)} – ${hhmm(d.end_time)}` : "إجازة"}
                  </p>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card className="flex flex-col gap-md">
          <h2 className="font-display text-body-lg font-bold">فترات بمواعيد مختلفة</h2>
          <ScheduleList
            empty="لا توجد فترات قادمة."
            items={((periods ?? []) as Period[]).map((p) => ({
              id: p.id,
              name: p.name,
              detail: `${dateLabel(p.start_date)} – ${dateLabel(p.end_date)} · ${hhmm(p.start_time)} – ${hhmm(p.end_time)}`,
            }))}
            kind="period"
          />
          <PeriodForm />
        </Card>

        <Card className="flex flex-col gap-md">
          <h2 className="font-display text-body-lg font-bold">الإجازات والإغلاق</h2>
          <ScheduleList
            empty="لا توجد إجازات قادمة."
            items={((closures ?? []) as Closure[]).map((c) => ({
              id: c.id,
              name: c.name,
              detail: `${dateLabel(c.start_date)} – ${dateLabel(c.end_date)}`,
            }))}
            kind="closure"
          />
          <ClosureForm />
        </Card>
      </div>
    </>
  );
}

function ScheduleList({
  items,
  kind,
  empty,
}: {
  items: { id: string; name: string; detail: string }[];
  kind: "period" | "closure";
  empty: string;
}) {
  if (items.length === 0) return <p className="text-body-md text-on-surface-variant">{empty}</p>;
  return (
    <ul className="divide-y divide-outline rounded-sm border border-outline">
      {items.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center justify-between gap-sm px-md py-sm">
          <div>
            <p className="text-body-md">{i.name}</p>
            <p className="text-label-md text-on-surface-variant">{i.detail}</p>
          </div>
          <DeleteScheduleItem kind={kind} id={i.id} name={i.name} />
        </li>
      ))}
    </ul>
  );
}

export default function SchedulePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Schedule />
    </Suspense>
  );
}
