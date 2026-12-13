import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  formatDateTime,
  isLate,
  normalizeTicketNumber,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { loadTeamTimeline } from "@/lib/tickets/team-timeline";
import { loadEscalation } from "@/lib/tickets/escalation";
import { Alert, Badge, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { Timeline } from "@/components/tickets/timeline";
import { EscalateButton, NoteForm, StepButton, TransferRequestButton } from "@/components/tickets/workflow-forms";
import { EscalationCard } from "@/components/tickets/escalation-card";

export const metadata: Metadata = { title: "تفاصيل البلاغ" };

type Ticket = {
  id: string;
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  description: string | null;
  building_name_snap: string;
  floor_name_snap: string;
  location_name_snap: string;
  created_at: string;
  assigned_technician_id: string | null;
  response_alert_sent_at: string | null;
  ticket_issue_items: { category_name_snap: string }[];
};

const WORKING = ["assigned", "accepted", "on_the_way", "started"];

/** One ticket for the technician (screen 5): steps, transfer request, notes, reporter contact. */
async function TicketDetail({ params }: { params: Promise<{ number: string }> }) {
  const me = await requireRole("technician");
  const number = normalizeTicketNumber(decodeURIComponent((await params).number));
  const supabase = await createClient();
  const { data } = await supabase
    .from("tickets")
    .select(
      "id, ticket_number, status, priority, description, building_name_snap, floor_name_snap, location_name_snap, created_at, assigned_technician_id, response_alert_sent_at, ticket_issue_items(category_name_snap)",
    )
    .eq("ticket_number", number)
    .maybeSingle();
  if (!data) notFound();
  const t = data as unknown as Ticket;

  // Read-only when it is in the history only: closed, or now with someone else (ARCH-3).
  const mine = t.assigned_technician_id === me.id;
  const active = mine && WORKING.includes(t.status);
  const [items, { data: contact }, { data: pending }, { escalation }] = await Promise.all([
    loadTeamTimeline(supabase, t.id),
    active ? supabase.rpc("get_ticket_contact", { p_ticket_id: t.id }) : Promise.resolve({ data: null }),
    supabase.from("transfer_requests").select("id").eq("ticket_id", t.id).eq("status", "pending").maybeSingle(),
    loadEscalation(supabase, t.id),
  ]);
  const person = contact as { name: string; phone: string | null } | null;

  return (
    <>
      <PageTitle
        title={`البلاغ ${t.ticket_number}`}
        actions={
          <Link href="/technician" className="text-label-lg text-primary">
            ← بلاغاتي
          </Link>
        }
      />
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-lg">
        <div className="flex flex-col gap-lg min-w-0">
          <Card className="flex flex-col gap-md">
            <div className="flex flex-wrap gap-xs">
              <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
              <Badge tone={t.priority === "urgent" ? "error" : "neutral"}>{PRIORITY_LABELS[t.priority]}</Badge>
              {active && isLate(t) && <Badge tone="error">متأخر</Badge>}
            </div>
            {!active && (
              <Alert tone="info">
                {mine && escalation && ["escalated", "eng_assigned", "eng_on_the_way", "eng_started"].includes(t.status)
                  ? "صعّدت هذا البلاغ للمهندسين. يظهر في سجلك للاطلاع فقط."
                  : "هذا البلاغ في سجلك للاطلاع فقط."}
              </Alert>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-sm text-body-md">
              <div>
                <dt className="text-label-md text-on-surface-variant">المكان</dt>
                <dd>
                  {t.building_name_snap} · {t.floor_name_snap} · {t.location_name_snap}
                </dd>
              </div>
              <div>
                <dt className="text-label-md text-on-surface-variant">تاريخ البلاغ</dt>
                <dd>{formatDateTime(t.created_at)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-label-md text-on-surface-variant">الأعطال</dt>
                <dd>{t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-label-md text-on-surface-variant">الوصف</dt>
                <dd className="whitespace-pre-wrap break-words">{t.description ?? "بدون وصف"}</dd>
              </div>
            </dl>
            {active && (
              <div className="flex flex-col gap-sm border-t border-outline pt-md">
                <StepButton ticketId={t.id} status={t.status} />
                <div className="flex flex-wrap gap-sm">
                  {!pending && <TransferRequestButton ticketId={t.id} />}
                  {t.status === "started" && <EscalateButton ticketId={t.id} />}
                </div>
                {pending && <p className="text-label-md text-on-surface-variant">طلب النقل بانتظار رد المشرف العام.</p>}
                {t.status !== "started" && <p className="text-label-md text-on-surface-variant">التصعيد للمهندسين متاح بعد «بدء العمل».</p>}
              </div>
            )}
          </Card>

          {escalation && <EscalationCard escalation={escalation} />}

          <Card>
            <h2 className="font-display text-body-lg font-bold mb-md">سجل البلاغ</h2>
            <Timeline items={items} />
          </Card>
        </div>

        <div className="flex flex-col gap-lg">
          {person && (
            <Card className="flex flex-col gap-xs text-body-md">
              <h2 className="font-display text-body-lg font-bold">صاحب البلاغ</h2>
              <p>{person.name}</p>
              {person.phone ? (
                <a href={`tel:${person.phone}`} dir="ltr" className="text-right text-primary">
                  {person.phone}
                </a>
              ) : (
                <p className="text-label-md text-on-surface-variant">لا يوجد رقم هاتف.</p>
              )}
            </Card>
          )}
          {active && (
            <Card>
              <NoteForm ticketId={t.id} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default function TechnicianTicketPage({ params }: PageProps<"/technician/tickets/[number]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketDetail params={params} />
    </Suspense>
  );
}
