import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  OPEN_STATUSES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  formatDateTime,
  normalizeTicketNumber,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { Badge, PageSkeleton, PageTitle, buttonClass, cx } from "@/components/ui";

export const metadata: Metadata = { title: "إدارة التذاكر" };

const VIEWS = {
  open: "المفتوحة",
  closed: "المغلقة",
  cancelled: "الملغاة",
  all: "الكل",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 50;

type Row = {
  id: string;
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  building_name_snap: string;
  floor_name_snap: string;
  location_name_snap: string;
  created_at: string;
  reporter: { full_name: string } | null;
  ticket_issue_items: { category_name_snap: string }[];
};

/**
 * Ticket management for the Super Admin (screen 2). Phase 3: every ticket, by state, with
 * search by number. The unassigned / transfer / escalation tabs come with phases 4 and 5.
 */
async function TicketsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin");
  const params = await searchParams;
  const view: View = typeof params.view === "string" && params.view in VIEWS ? (params.view as View) : "open";
  const q = typeof params.q === "string" ? normalizeTicketNumber(params.q) : "";
  const page = Math.max(1, Number(params.page) || 1);

  const supabase = await createClient();
  let query = supabase
    .from("tickets")
    .select(
      "id, ticket_number, status, priority, building_name_snap, floor_name_snap, location_name_snap, created_at, reporter:profiles!tickets_reporter_id_fkey(full_name), ticket_issue_items(category_name_snap)",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (view === "open") query = query.in("status", OPEN_STATUSES);
  if (view === "closed") query = query.eq("status", "closed");
  if (view === "cancelled") query = query.eq("status", "cancelled");
  if (q) query = query.ilike("ticket_number", `%${q.replace(/[%_\\]/g, "")}%`);

  const { data, count } = await query;
  const rows = (data ?? []) as unknown as Row[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const link = (p: Partial<{ view: View; page: number }>) => {
    const s = new URLSearchParams();
    s.set("view", p.view ?? view);
    if (q) s.set("q", q);
    if (p.page && p.page > 1) s.set("page", String(p.page));
    return `/admin/tickets?${s}`;
  };

  return (
    <>
      <PageTitle
        title="إدارة التذاكر"
        description="كل البلاغات. افتح البلاغ لعرض سجله وتعديله أو إلغائه."
        actions={
          <Link href="/new-ticket" className={buttonClass("primary")}>
            إنشاء بلاغ نيابةً عن مستخدم
          </Link>
        }
      />
      <div className="flex flex-col gap-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <nav aria-label="حالة البلاغات" className="flex flex-wrap gap-xs">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <Link
                key={v}
                href={link({ view: v })}
                aria-current={v === view ? "page" : undefined}
                className={cx(
                  "inline-flex items-center rounded-full border px-md py-xs text-label-lg",
                  v === view ? "border-accent bg-accent/15 text-on-surface" : "border-outline text-on-surface-variant",
                )}
              >
                {VIEWS[v]}
              </Link>
            ))}
          </nav>
          <form action="/admin/tickets" className="flex gap-xs">
            <input type="hidden" name="view" value={view} />
            <label htmlFor="ticket-search" className="sr-only">
              بحث برقم البلاغ
            </label>
            <input
              id="ticket-search"
              name="q"
              dir="ltr"
              defaultValue={q}
              placeholder="ZNU-2026-000001"
              autoComplete="off"
              className="h-11 lg:h-10 w-56 rounded-sm bg-surface-high px-sm text-left font-mono text-body-md border border-field-border"
            />
            <button type="submit" className={buttonClass("secondary")}>
              بحث
            </button>
          </form>
        </div>

        <section className="glass-panel rounded-md overflow-hidden">
          {rows.length === 0 ? (
            <p className="p-lg text-body-md text-on-surface-variant">لا توجد بلاغات هنا.</p>
          ) : (
            <ul className="divide-y divide-outline">
              {rows.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/admin/tickets/${t.ticket_number}`}
                    className="flex flex-col gap-xs px-lg py-sm hover:bg-surface-high lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-xs">
                        <span dir="ltr" className="font-mono text-label-lg">
                          {t.ticket_number}
                        </span>
                        <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
                        {t.priority === "urgent" && <Badge tone="error">{PRIORITY_LABELS.urgent}</Badge>}
                      </p>
                      <p className="text-body-md truncate">
                        {t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}
                      </p>
                      <p className="text-label-md text-on-surface-variant truncate">
                        {t.building_name_snap} · {t.floor_name_snap} · {t.location_name_snap}
                      </p>
                    </div>
                    <div className="text-label-md text-on-surface-variant lg:text-left shrink-0">
                      <p>{t.reporter?.full_name}</p>
                      <p>{formatDateTime(t.created_at)}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {pages > 1 && (
          <nav aria-label="الصفحات" className="flex items-center gap-sm">
            {page > 1 && (
              <Link href={link({ page: page - 1 })} className={buttonClass("secondary")}>
                السابق
              </Link>
            )}
            <span className="text-label-lg text-on-surface-variant">
              صفحة {page} من {pages}
            </span>
            {page < pages && (
              <Link href={link({ page: page + 1 })} className={buttonClass("secondary")}>
                التالي
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

export default function AdminTicketsPage({ searchParams }: PageProps<"/admin/tickets">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketsContent searchParams={searchParams} />
    </Suspense>
  );
}
