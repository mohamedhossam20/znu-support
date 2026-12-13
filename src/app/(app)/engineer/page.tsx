import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ENGINEER_WORKING } from "@/lib/tickets/types";
import { Card, PageSkeleton, PageTitle } from "@/components/ui";
import { TICKET_LIST_COLUMNS, TicketList, type TicketRow } from "@/components/tickets/ticket-list";
import { HelperResponse } from "@/components/tickets/workflow-forms";
import { ExportPanel } from "@/components/export-panel";
import { TICKET_COLUMNS } from "@/lib/export/datasets";

export const metadata: Metadata = { title: "التصعيدات" };

type Esc = { reason: string; status: string; alert_sent_at: string | null; created_at: string };

/**
 * The engineer's escalations (screens 52/53): help requests addressed to them, the tickets they
 * are responsible for or help on, and the shared queue every engineer sees (Planning §12.2).
 */
async function Escalations() {
  const me = await requireRole("engineer");
  const supabase = await createClient();
  const [{ data: queue }, { data: mine }, { data: asked }, { data: helping }] = await Promise.all([
    supabase
      .from("tickets")
      .select(`${TICKET_LIST_COLUMNS}, escalations(reason, status, alert_sent_at, created_at)`)
      .eq("status", "escalated")
      .order("escalated_at", { ascending: true }),
    supabase
      .from("tickets")
      .select(TICKET_LIST_COLUMNS)
      .eq("primary_engineer_id", me.id)
      .in("status", ENGINEER_WORKING)
      .order("priority", { ascending: true })
      .order("eng_assigned_at", { ascending: true }),
    supabase
      .from("engineer_support_requests")
      .select("id, ticket:tickets(ticket_number, location_name_snap, building_name_snap), primary:profiles!engineer_support_requests_primary_engineer_id_fkey(full_name)")
      .eq("helper_engineer_id", me.id)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    supabase.from("engineer_support_requests").select("ticket_id").eq("helper_engineer_id", me.id).eq("status", "accepted"),
  ]);

  const helpIds = (helping ?? []).map((h) => h.ticket_id as string);
  const { data: helped } = helpIds.length
    ? await supabase.from("tickets").select(TICKET_LIST_COLUMNS).in("id", helpIds).in("status", ENGINEER_WORKING)
    : { data: [] };

  const queueRows = ((queue ?? []) as unknown as (TicketRow & { escalations: Esc[] })[]).map((t) => {
    const e = t.escalations.find((x) => x.status === "pending");
    return { ...t, note: e ? `سبب التصعيد: ${e.reason}` : undefined, flag: e?.alert_sent_at ? "لم يُقبل خلال 10 دقائق" : undefined };
  });
  const myRows = [
    ...((mine ?? []) as unknown as TicketRow[]),
    ...((helped ?? []) as unknown as TicketRow[]).map((t) => ({ ...t, note: "أنت مهندس مساعد على هذا البلاغ" })),
  ];
  type Ask = { id: string; ticket: { ticket_number: string; location_name_snap: string; building_name_snap: string } | null; primary: { full_name: string } | null };
  const requests = (asked ?? []) as unknown as Ask[];
  const href = (t: TicketRow) => `/engineer/tickets/${t.ticket_number}`;

  return (
    <>
      <PageTitle title="التصعيدات" description="البلاغات التي صعّدها الفنيون. أول مهندس يقبل التصعيد يصبح مسؤولًا عنه." />
      <div className="flex flex-col gap-lg">
        {requests.length > 0 && (
          <Card className="flex flex-col gap-md">
            <h2 className="font-display text-body-lg font-bold">طلبات مساعدة موجهة إليك</h2>
            <ul className="flex flex-col gap-md">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-col gap-sm border-b border-outline pb-md last:border-0 last:pb-0">
                  <p className="text-body-md">
                    {r.primary?.full_name} يطلب مساعدتك في البلاغ{" "}
                    <Link href={`/engineer/tickets/${r.ticket?.ticket_number}`} dir="ltr" className="font-mono text-primary">
                      {r.ticket?.ticket_number}
                    </Link>{" "}
                    ({r.ticket?.building_name_snap} · {r.ticket?.location_name_snap})
                  </p>
                  <HelperResponse requestId={r.id} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        <section className="flex flex-col gap-sm">
          <h2 className="font-display text-body-lg font-bold">تصعيداتي</h2>
          <TicketList rows={myRows} href={href} show="technician" empty="لا توجد بلاغات مسؤول عنها الآن." />
        </section>

        <section className="flex flex-col gap-sm">
          <h2 className="font-display text-body-lg font-bold">قائمة التصعيد المشتركة</h2>
          <TicketList rows={queueRows} href={href} show="technician" empty="لا توجد تصعيدات بانتظار مهندس." />
        </section>

        <ExportPanel
          kind="tickets"
          title="تصدير البلاغات (المفتوحة وما تابعته أنت)"
          columns={TICKET_COLUMNS.map(({ key, label }) => ({ key, label }))}
        />
      </div>
    </>
  );
}

export default function EngineerPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Escalations />
    </Suspense>
  );
}
