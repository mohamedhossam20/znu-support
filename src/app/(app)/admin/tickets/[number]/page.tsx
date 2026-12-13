import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  PRIORITY_LABELS,
  QUEUED_LABELS,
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
import { EscalationCard } from "@/components/tickets/escalation-card";
import { Alert, Badge, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { Timeline } from "@/components/tickets/timeline";
import { ClarificationForm, TicketActions } from "@/components/tickets/ticket-actions";
import {
  AssignButton,
  AssignEngineerButton,
  type EngineerOption,
  NoteForm,
  ReopenButton,
  TransferDecision,
  type TechnicianOption,
} from "@/components/tickets/workflow-forms";

export const metadata: Metadata = { title: "تفاصيل البلاغ" };

type Person = { full_name: string; username?: string; phone?: string | null; email?: string } | null;
type Ticket = {
  id: string;
  reporter_id: string;
  created_by_id: string;
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  priority_reason: string | null;
  description: string | null;
  building_name_snap: string;
  floor_name_snap: string;
  location_name_snap: string;
  cancel_reason: string | null;
  created_at: string;
  assigned_technician_id: string | null;
  primary_engineer_id: string | null;
  engineer: Person;
  queued_reason: string | null;
  response_alert_sent_at: string | null;
  reporter: Person;
  creator: Person;
  priority_changer: Person;
  technician: Person;
  ticket_issue_items: { category_name_snap: string; is_open: boolean }[];
};

/** One ticket for the Super Admin (screen 3): everything, including the internal timeline. */
async function TicketDetail({ params }: { params: Promise<{ number: string }> }) {
  await requireRole("super_admin");
  const number = normalizeTicketNumber(decodeURIComponent((await params).number));
  const supabase = await createClient();

  const { data } = await supabase
    .from("tickets")
    .select(
      `id, reporter_id, created_by_id, ticket_number, status, priority, priority_reason, description, building_name_snap, floor_name_snap,
       location_name_snap, cancel_reason, created_at, assigned_technician_id, primary_engineer_id, queued_reason, response_alert_sent_at,
       engineer:profiles!tickets_primary_engineer_id_fkey(full_name),
       reporter:profiles!tickets_reporter_id_fkey(full_name, username, phone, email),
       creator:profiles!tickets_created_by_id_fkey(full_name),
       priority_changer:profiles!tickets_priority_changed_by_fkey(full_name),
       technician:profiles!tickets_assigned_technician_id_fkey(full_name),
       ticket_issue_items(category_name_snap, is_open)`,
    )
    .eq("ticket_number", number)
    .maybeSingle();
  if (!data) notFound();
  const t = data as unknown as Ticket;

  const [items, { data: techs }, { data: request }, { escalation, helpers }, { data: engs }] = await Promise.all([
    loadTeamTimeline(supabase, t.id),
    supabase.rpc("list_technicians"),
    supabase
      .from("transfer_requests")
      .select("id, reason, requester:profiles!transfer_requests_requested_by_fkey(full_name)")
      .eq("ticket_id", t.id)
      .eq("status", "pending")
      .maybeSingle(),
    loadEscalation(supabase, t.id),
    supabase.rpc("list_engineers"),
  ]);
  const engineers = (engs ?? []) as EngineerOption[];
  const technicians = (techs ?? []) as TechnicianOption[];
  const transfer = request as unknown as { id: string; reason: string; requester: { full_name: string } | null } | null;

  const final = t.status === "closed" || t.status === "cancelled";
  const onBehalf = t.created_by_id !== t.reporter_id;
  const escalated = ["escalated", "eng_assigned", "eng_on_the_way", "eng_started"].includes(t.status);

  return (
    <>
      <PageTitle
        title={`البلاغ ${t.ticket_number}`}
        actions={
          <Link href="/admin/tickets" className="text-label-lg text-primary">
            ← كل البلاغات
          </Link>
        }
      />
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-lg">
        <div className="flex flex-col gap-lg min-w-0">
          <Card className="flex flex-col gap-md">
            <div className="flex flex-wrap gap-xs">
              <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
              <Badge tone={t.priority === "urgent" ? "error" : "neutral"}>{PRIORITY_LABELS[t.priority]}</Badge>
              {isLate(t) && <Badge tone="error">متأخر</Badge>}
              {t.status === "new" && t.queued_reason && <Badge tone="neutral">{QUEUED_LABELS[t.queued_reason]}</Badge>}
            </div>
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
              <div>
                <dt className="text-label-md text-on-surface-variant">الأعطال</dt>
                <dd>{t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}</dd>
              </div>
              <div>
                <dt className="text-label-md text-on-surface-variant">الفني</dt>
                <dd>{t.technician?.full_name ?? "لم يُسند بعد"}</dd>
              </div>
              {t.priority_changer && (
                <div className="sm:col-span-2">
                  <dt className="text-label-md text-on-surface-variant">سبب تغيير الأولوية</dt>
                  <dd>
                    {t.priority_reason} ({t.priority_changer.full_name})
                  </dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-label-md text-on-surface-variant">الوصف</dt>
                <dd className="whitespace-pre-wrap break-words">{t.description ?? "بدون وصف"}</dd>
              </div>
              {t.cancel_reason && (
                <div className="sm:col-span-2">
                  <dt className="text-label-md text-on-surface-variant">سبب الإلغاء</dt>
                  <dd>{t.cancel_reason}</dd>
                </div>
              )}
            </dl>
            <TicketActions
              ticketId={t.id}
              ticketNumber={t.ticket_number}
              description={t.description}
              priority={t.priority}
              canEdit
              canCancel={!final}
              canSetPriority={!final}
            />
          </Card>

          {(transfer || (!final && !escalated) || t.status === "closed") && (
            <Card className="flex flex-col gap-md">
              <h2 className="font-display text-body-lg font-bold">التوزيع</h2>
              {transfer && (
                <Alert tone="warning">
                  طلب نقل من {transfer.requester?.full_name}: {transfer.reason}
                </Alert>
              )}
              <div className="flex flex-wrap gap-sm">
                {transfer && (
                  <TransferDecision requestId={transfer.id} currentTechnicianId={t.assigned_technician_id} technicians={technicians} />
                )}
                {!final && !escalated && !transfer && (
                  <AssignButton ticketId={t.id} currentTechnicianId={t.assigned_technician_id} technicians={technicians} />
                )}
                {t.status === "closed" && <ReopenButton ticketId={t.id} />}
              </div>
            </Card>
          )}

          {escalation && (
            <EscalationCard escalation={escalation} helpers={helpers} engineerName={t.engineer?.full_name}>
              {escalated && (
                <div>
                  <AssignEngineerButton ticketId={t.id} currentEngineerId={t.primary_engineer_id} engineers={engineers} />
                </div>
              )}
            </EscalationCard>
          )}

          <Card>
            <h2 className="font-display text-body-lg font-bold mb-md">سجل البلاغ</h2>
            <Timeline items={items} />
          </Card>
        </div>

        <div className="flex flex-col gap-lg">
          <Card className="flex flex-col gap-xs text-body-md">
            <h2 className="font-display text-body-lg font-bold">صاحب البلاغ</h2>
            <p>{t.reporter?.full_name}</p>
            <p dir="ltr" className="text-right font-mono text-label-lg text-on-surface-variant">
              {t.reporter?.username}
            </p>
            {t.reporter?.phone && (
              <p dir="ltr" className="text-right">
                {t.reporter.phone}
              </p>
            )}
            {onBehalf && <p className="text-label-md text-on-surface-variant">أنشأه نيابةً عنه: {t.creator?.full_name}</p>}
          </Card>
          {!final && (
            <Card>
              <ClarificationForm ticketId={t.id} />
            </Card>
          )}
          <Card>
            <NoteForm ticketId={t.id} />
          </Card>
        </div>
      </div>
    </>
  );
}

export default function AdminTicketPage({ params }: PageProps<"/admin/tickets/[number]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketDetail params={params} />
    </Suspense>
  );
}
