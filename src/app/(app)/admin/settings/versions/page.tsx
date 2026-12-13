import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/tickets/types";
import { Card, PageSkeleton, PageTitle } from "@/components/ui";
import { ReleaseForm } from "@/components/admin-forms";
import pkg from "../../../../../../package.json";

export const metadata: Metadata = { title: "الإصدارات" };

const dateLabel = (d: string) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(d));

type Release = { version: string; released_at: string; changes: string; notes: string | null; created_at: string };

/** Version history (§18.3), Super Admin only (OPN-11). */
async function Versions() {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { data } = await supabase
    .from("release_versions")
    .select("version, released_at, changes, notes, created_at")
    .order("released_at", { ascending: false })
    .order("created_at", { ascending: false });
  // Newest version first, by number (several releases can share a date).
  const parts = (v: string) => v.split(".").map(Number);
  const rows = ((data ?? []) as Release[]).sort((a, b) => {
    const [x, y] = [parts(a.version), parts(b.version)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
  });
  const latest = rows[0];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());

  return (
    <>
      <PageTitle title="الإصدارات" description="رقم الإصدار الحالي وسجل التحديثات." />
      <div className="grid grid-cols-1 xl:grid-cols-[2fr_1fr] gap-lg items-start">
        <div className="flex flex-col gap-lg">
          <Card className="grid grid-cols-1 sm:grid-cols-2 gap-md">
            <div>
              <p className="text-label-md text-on-surface-variant">الإصدار الحالي للنظام</p>
              <p className="font-mono text-headline-sm" dir="ltr">
                v{pkg.version}
              </p>
            </div>
            <div>
              <p className="text-label-md text-on-surface-variant">آخر تحديث مسجل</p>
              <p className="text-body-lg">{latest ? `${latest.version} · ${dateLabel(latest.released_at)}` : "لا يوجد"}</p>
            </div>
          </Card>
          <Card>
            <h2 className="font-display text-body-lg font-bold mb-md">سجل الإصدارات</h2>
            <ol className="flex flex-col gap-md">
              {rows.map((r) => (
                <li key={r.version} className="rounded-sm border border-outline p-md">
                  <div className="flex flex-wrap items-baseline justify-between gap-sm">
                    <span className="font-mono text-body-lg" dir="ltr">
                      v{r.version}
                    </span>
                    <span className="text-label-md text-on-surface-variant">{dateLabel(r.released_at)}</span>
                  </div>
                  <p className="mt-xs whitespace-pre-wrap text-body-md">{r.changes}</p>
                  {r.notes && <p className="mt-xxs whitespace-pre-wrap text-label-md text-on-surface-variant">{r.notes}</p>}
                  <p className="mt-xxs text-label-sm text-on-surface-variant">سُجّل في {formatDateTime(r.created_at)}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <Card>
          <h2 className="font-display text-body-lg font-bold mb-md">تسجيل إصدار جديد</h2>
          <ReleaseForm today={today} />
        </Card>
      </div>
    </>
  );
}

export default function VersionsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Versions />
    </Suspense>
  );
}
