import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ESCALATION_STATUSES, OPEN_STATUSES, normalizeTicketNumber } from "@/lib/tickets/types";
import { searchTerm } from "@/lib/search";
import { PageSkeleton, PageTitle, buttonClass, cx } from "@/components/ui";
import { TICKET_LIST_COLUMNS, TicketList, type TicketRow } from "@/components/tickets/ticket-list";

export const metadata: Metadata = { title: "إدارة التذاكر" };

const VIEWS = {
  open: "المفتوحة",
  unassigned: "غير المسندة",
  transfers: "طلبات النقل",
  escalations: "التصعيدات",
  closed: "المغلقة",
  cancelled: "الملغاة",
  all: "الكل",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 50;

/**
 * Ticket management for the Super Admin (screen 2): every ticket by state, the unassigned
 * queue (§11.4), pending transfer requests (§10) and escalations (§12), with search by number.
 */
async function TicketsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin");
  const params = await searchParams;
  const view: View = typeof params.view === "string" && params.view in VIEWS ? (params.view as View) : "open";
  const q = typeof params.q === "string" ? normalizeTicketNumber(params.q) : "";
  const page = Math.max(1, Number(params.page) || 1);
  // Multi-filters (§14.2), kept across tabs and pages.
  const uuid = /^[0-9a-f-]{36}$/i;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const pick = (k: string, re?: RegExp) => {
    const v = typeof params[k] === "string" ? (params[k] as string) : "";
    return re ? (re.test(v) ? v : "") : searchTerm(v);
  };
  const filters = {
    reporter: pick("reporter"),
    place: pick("place"),
    category: pick("category", uuid),
    technician: pick("technician", uuid),
    engineer: pick("engineer", uuid),
    from: pick("from", day),
    to: pick("to", day),
  };
  const filtered = Object.values(filters).some(Boolean);

  const supabase = await createClient();
  // Pending transfer requests, oldest first; their tickets are listed with the reason.
  const { data: requests } =
    view === "transfers"
      ? await supabase
          .from("transfer_requests")
          .select("ticket_id, reason, requester:profiles!transfer_requests_requested_by_fkey(full_name)")
          .eq("status", "pending")
          .order("created_at", { ascending: true })
      : { data: null };
  type Req = { ticket_id: string; reason: string; requester: { full_name: string } | null };
  const pending = (requests ?? []) as unknown as Req[];

  const [{ data: categories }, { data: staff }] = await Promise.all([
    supabase.from("issue_categories").select("id, name").order("sort_order"),
    supabase.from("profiles").select("id, full_name, role").in("role", ["technician", "engineer"]).order("full_name"),
  ]);
  const people = (staff ?? []) as { id: string; full_name: string; role: string }[];

  const extra = [
    filters.category && "cat:ticket_issue_items!inner(category_id)",
    filters.reporter && "rep:profiles!tickets_reporter_id_fkey!inner(full_name)",
  ].filter(Boolean);
  let query = supabase
    .from("tickets")
    .select([TICKET_LIST_COLUMNS, "escalations(status, alert_sent_at)", ...extra].join(", "), { count: "exact" })
    .order("created_at", { ascending: view !== "unassigned" ? false : true })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (view === "open") query = query.in("status", OPEN_STATUSES);
  if (view === "unassigned") query = query.eq("status", "new");
  if (view === "escalations") query = query.in("status", ESCALATION_STATUSES);
  if (view === "transfers") query = query.in("id", pending.length ? pending.map((r) => r.ticket_id) : ["00000000-0000-0000-0000-000000000000"]);
  if (view === "closed") query = query.eq("status", "closed");
  if (view === "cancelled") query = query.eq("status", "cancelled");
  if (q) query = query.ilike("ticket_number", `%${q.replace(/[%_\\]/g, "")}%`);
  if (filters.category) query = query.eq("cat.category_id", filters.category);
  if (filters.reporter) query = query.ilike("rep.full_name", `%${filters.reporter}%`);
  if (filters.technician) query = query.eq("assigned_technician_id", filters.technician);
  if (filters.engineer) query = query.eq("primary_engineer_id", filters.engineer);
  if (filters.place)
    query = query.or(["building_name_snap", "floor_name_snap", "location_name_snap"].map((c) => `${c}.ilike.%${filters.place}%`).join(","));
  if (filters.from) query = query.gte("created_at", `${filters.from}T00:00:00+02:00`);
  if (filters.to) query = query.lt("created_at", new Date(new Date(`${filters.to}T00:00:00+02:00`).getTime() + 86400000).toISOString());

  const { data, count } = await query;
  type Esc = { status: string; alert_sent_at: string | null };
  const rows = ((data ?? []) as unknown as (TicketRow & { escalations: Esc[] })[]).map((t) => {
    const r = pending.find((p) => p.ticket_id === t.id);
    const late = t.escalations.some((e) => e.status === "pending" && e.alert_sent_at);
    return {
      ...t,
      note: r ? `طلب نقل من ${r.requester?.full_name ?? ""}: ${r.reason}` : undefined,
      flag: late ? "تصعيد لم يُقبل خلال 10 دقائق" : undefined,
    };
  });
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const link = (p: Partial<{ view: View; page: number }>) => {
    const s = new URLSearchParams();
    s.set("view", p.view ?? view);
    if (q) s.set("q", q);
    for (const [k, v] of Object.entries(filters)) if (v) s.set(k, v);
    if (p.page && p.page > 1) s.set("page", String(p.page));
    return `/admin/tickets?${s}`;
  };

  return (
    <>
      <PageTitle
        title="إدارة التذاكر"
        description="كل البلاغات. افتح البلاغ لعرض سجله، وإسناده لفني، وتعديله أو إلغائه."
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

        <details open={filtered} className="rounded-md border border-outline bg-surface-container p-md">
          <summary className="cursor-pointer text-label-lg">فلاتر متقدمة{filtered ? " (مفعّلة)" : ""}</summary>
          <form action="/admin/tickets" className="mt-md grid gap-md sm:grid-cols-2 xl:grid-cols-4">
            <input type="hidden" name="view" value={view} />
            {q && <input type="hidden" name="q" value={q} />}
            <label className="flex flex-col gap-xxs text-label-lg">
              مقدم البلاغ
              <input name="reporter" defaultValue={filters.reporter} maxLength={60} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              المكان (مبنى، دور، قاعة)
              <input name="place" defaultValue={filters.place} maxLength={60} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              نوع العطل
              <select name="category" defaultValue={filters.category} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md">
                <option value="">الكل</option>
                {((categories ?? []) as { id: string; name: string }[]).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              الفني
              <select name="technician" defaultValue={filters.technician} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md">
                <option value="">الكل</option>
                {people.filter((p) => p.role === "technician").map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              المهندس
              <select name="engineer" defaultValue={filters.engineer} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md">
                <option value="">الكل</option>
                {people.filter((p) => p.role === "engineer").map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              من تاريخ
              <input type="date" name="from" defaultValue={filters.from} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
            </label>
            <label className="flex flex-col gap-xxs text-label-lg">
              إلى تاريخ
              <input type="date" name="to" defaultValue={filters.to} className="h-10 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
            </label>
            <div className="flex items-end gap-xs">
              <button type="submit" className={buttonClass("primary")}>
                تطبيق
              </button>
              {filtered && (
                <Link href={`/admin/tickets?view=${view}`} className={buttonClass("text")}>
                  مسح الفلاتر
                </Link>
              )}
            </div>
          </form>
        </details>

        <TicketList
          rows={rows}
          href={(t) => `/admin/tickets/${t.ticket_number}`}
          show={view === "unassigned" ? "reporter" : "technician"}
          empty={view === "unassigned" ? "لا توجد بلاغات بانتظار الإسناد." : view === "transfers" ? "لا توجد طلبات نقل معلّقة." : view === "escalations" ? "لا توجد تصعيدات مفتوحة." : "لا توجد بلاغات هنا."}
        />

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
