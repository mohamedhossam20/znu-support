import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { isLate } from "@/lib/tickets/types";
import { PageSkeleton, PageTitle } from "@/components/ui";
import { TICKET_LIST_COLUMNS, TicketList, type TicketRow } from "@/components/tickets/ticket-list";

export const metadata: Metadata = { title: "لوحة تحكم الفني" };

const CURRENT = ["assigned", "accepted", "on_the_way", "started"];

/** The technician's current tickets (screen 4), urgent and oldest first. */
async function Dashboard() {
  const me = await requireRole("technician");
  const supabase = await createClient();
  const { data } = await supabase
    .from("tickets")
    .select(TICKET_LIST_COLUMNS)
    .eq("assigned_technician_id", me.id)
    .in("status", CURRENT)
    .order("priority", { ascending: true })
    .order("assigned_at", { ascending: true });
  const rows = (data ?? []) as unknown as TicketRow[];
  const late = rows.filter(isLate).length;

  return (
    <>
      <PageTitle
        title="بلاغاتي الحالية"
        description={
          rows.length === 0
            ? undefined
            : `${rows.length} بلاغ مسند إليك${late ? `، منها ${late} متأخر` : ""}. افتح البلاغ لتحديث حالته.`
        }
        actions={
          <Link href="/technician/history" className="text-label-lg text-primary">
            السجل ←
          </Link>
        }
      />
      <TicketList rows={rows} href={(t) => `/technician/tickets/${t.ticket_number}`} empty="لا توجد بلاغات مسندة إليك الآن." />
    </>
  );
}

export default function TechnicianPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}
