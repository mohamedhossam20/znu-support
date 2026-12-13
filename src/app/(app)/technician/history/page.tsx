import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import { TICKET_LIST_COLUMNS, TicketList, type TicketRow } from "@/components/tickets/ticket-list";
import { ExportPanel } from "@/components/export-panel";
import { TICKET_COLUMNS } from "@/lib/export/datasets";

export const metadata: Metadata = { title: "السجل" };

const PAGE_SIZE = 50;

/** ARCH-3: every ticket ever assigned to the technician, read-only. RLS keeps it to theirs. */
async function History({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("technician");
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const supabase = await createClient();
  const { data, count } = await supabase
    .from("tickets")
    .select(TICKET_LIST_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const rows = (data ?? []) as unknown as TicketRow[];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  return (
    <>
      <PageTitle title="السجل" description="كل البلاغات التي أُسندت إليك، الحالية والسابقة." />
      <div className="flex flex-col gap-md">
        <ExportPanel
          kind="tickets"
          title="تصدير بلاغاتي"
          columns={TICKET_COLUMNS.filter((c) => c.key !== "technician").map(({ key, label }) => ({ key, label }))}
        />
        <TicketList rows={rows} href={(t) => `/technician/tickets/${t.ticket_number}`} empty="لا توجد بلاغات بعد." />
        {pages > 1 && (
          <nav aria-label="الصفحات" className="flex items-center gap-sm">
            {page > 1 && (
              <Link href={`/technician/history?page=${page - 1}`} className={buttonClass("secondary")}>
                السابق
              </Link>
            )}
            <span className="text-label-lg text-on-surface-variant">
              صفحة {page} من {pages}
            </span>
            {page < pages && (
              <Link href={`/technician/history?page=${page + 1}`} className={buttonClass("secondary")}>
                التالي
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

export default function HistoryPage({ searchParams }: PageProps<"/technician/history">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <History searchParams={searchParams} />
    </Suspense>
  );
}
