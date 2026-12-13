import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { PRIORITY_LABELS, STATUS_LABELS, STATUS_TONES, isLate } from "@/lib/tickets/types";
import { Badge, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { TICKET_LIST_COLUMNS, type TicketRow } from "@/components/tickets/ticket-list";
import { AssignButton, type TechnicianOption } from "@/components/tickets/workflow-forms";

export const metadata: Metadata = { title: "توزيع البلاغات" };

/**
 * The engineer's view of the technicians (Planning §11.6): who is available and how busy,
 * and every open normal ticket, which the engineer may move to another technician.
 */
async function Distribution() {
  await requireRole("engineer", "super_admin");
  const supabase = await createClient();
  const [{ data: techs }, { data }] = await Promise.all([
    supabase.rpc("list_technicians"),
    supabase
      .from("tickets")
      .select(`${TICKET_LIST_COLUMNS}, assigned_technician_id`)
      .in("status", ["assigned", "accepted", "on_the_way", "started"])
      .order("priority", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);
  const technicians = (techs ?? []) as TechnicianOption[];
  const rows = (data ?? []) as unknown as (TicketRow & { assigned_technician_id: string })[];

  return (
    <>
      <PageTitle title="توزيع البلاغات" description="الفنيون ومتابعة البلاغات المفتوحة. يمكنك نقل البلاغ لفني آخر مع ذكر السبب." />
      <div className="flex flex-col gap-lg">
        <Card>
          <h2 className="font-display text-body-lg font-bold mb-md">الفنيون</h2>
          {technicians.length === 0 ? (
            <p className="text-body-md text-on-surface-variant">لا يوجد فنيون نشطون.</p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-sm">
              {technicians.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-sm rounded-sm border border-outline px-md py-sm">
                  <span className="text-body-md truncate">{t.full_name}</span>
                  <span className="flex flex-wrap gap-xs shrink-0">
                    <Badge tone={t.is_available ? "success" : "neutral"}>{t.is_available ? "متاح" : "غير متاح"}</Badge>
                    {t.on_mission && <Badge tone="warning">في مهمة</Badge>}
                    <Badge tone="info">{t.open_tickets} مفتوح</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <section className="glass-panel rounded-md overflow-hidden">
          {rows.length === 0 ? (
            <p className="p-lg text-body-md text-on-surface-variant">لا توجد بلاغات مفتوحة مع الفنيين.</p>
          ) : (
            <ul className="divide-y divide-outline">
              {rows.map((t) => (
                <li key={t.id} className="flex flex-col gap-sm px-lg py-sm lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-xs">
                      <span dir="ltr" className="font-mono text-label-lg">
                        {t.ticket_number}
                      </span>
                      <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
                      {t.priority === "urgent" && <Badge tone="error">{PRIORITY_LABELS.urgent}</Badge>}
                      {isLate(t) && <Badge tone="error">متأخر</Badge>}
                    </p>
                    <p className="text-body-md truncate">{t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}</p>
                    <p className="text-label-md text-on-surface-variant truncate">
                      {t.building_name_snap} · {t.floor_name_snap} · {t.location_name_snap} — الفني: {t.technician?.full_name}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <AssignButton ticketId={t.id} currentTechnicianId={t.assigned_technician_id} technicians={technicians} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

export default function DistributionPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Distribution />
    </Suspense>
  );
}
