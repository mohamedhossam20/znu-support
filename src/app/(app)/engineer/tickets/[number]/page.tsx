import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  ENGINEER_WORKING,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  formatDateTime,
  normalizeTicketNumber,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { loadTeamTimeline } from "@/lib/tickets/team-timeline";
import { loadEscalation } from "@/lib/tickets/escalation";
import { Alert, Badge, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { Timeline } from "@/components/tickets/timeline";
import { EscalationCard } from "@/components/tickets/escalation-card";
import {
  CancelHelperButton,
  ClaimButton,
  HelperRequestButton,
  HelperResponse,
  NoteForm,
  StepButton,
  type EngineerOption,
} from "@/components/tickets/workflow-forms";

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
  primary_engineer_id: string | null;
  technician: { full_name: string } | null;
  engineer: { full_name: string } | null;
  ticket_issue_items: { category_name_snap: string }[];
};

/**
 * One ticket for the engineer (screen 9): claim a waiting escalation, then the steps, the helper
 * engineer, notes and the reporter's contact. The helper reads and writes notes only (§12.5).
 */
async function TicketDetail({ params }: { params: Promise<{ number: string }> }) {
  const me = await requireRole("engineer");
  const number = normalizeTicketNumber(decodeURIComponent((await params).number));
  const supabase = await createClient();
  const { data } = await supabase
    .from("tickets")
    .select(
      `id, ticket_number, status, priority, description, building_name_snap, floor_name_snap, location_name_snap, created_at, primary_engineer_id,
       technician:profiles!tickets_assigned_technician_id_fkey(full_name),
       engineer:profiles!tickets_primary_engineer_id_fkey(full_name),
       ticket_issue_items(category_name_snap)`,
    )
    .eq("ticket_number", number)
    .maybeSingle();
  if (!data) notFound();
  const t = data as unknown as Ticket;

  const [items, { escalation, helpers, activeHelper }, { data: contact }, { data: engs }] = await Promise.all([
    loadTeamTimeline(supabase, t.id),
    loadEscalation(supabase, t.id),
    supabase.rpc("get_ticket_contact", { p_ticket_id: t.id }),
    supabase.rpc("list_engineers"),
  ]);
  const person = contact as { name: string; phone: string | null } | null;
  const engineers = (engs ?? []) as EngineerOption[];

  const primary = t.primary_engineer_id === me.id;
  const working = ENGINEER_WORKING.includes(t.status);
  const helper = activeHelper?.helper_engineer_id === me.id ? activeHelper : null;
  const final = t.status === "closed" || t.status === "cancelled";

  return (
    <>
      <PageTitle
        title={`البلاغ ${t.ticket_number}`}
        actions={
          <Link href="/engineer" className="text-label-lg text-primary">
            ← التصعيدات
          </Link>
        }
      />
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-lg">
        <div className="flex flex-col gap-lg min-w-0">
          <Card className="flex flex-col gap-md">
            <div className="flex flex-wrap gap-xs">
              <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
              <Badge tone={t.priority === "urgent" ? "error" : "neutral"}>{PRIORITY_LABELS[t.priority]}</Badge>
              {helper?.status === "accepted" && <Badge tone="info">أنت مهندس مساعد</Badge>}
            </div>
            {helper?.status === "accepted" && working && (
              <Alert tone="info">بصفتك مساعدًا تكتب ملاحظات فقط. المهندس الأساسي هو من يغيّر الحالة ويغلق البلاغ.</Alert>
            )}
            {!primary && !helper && t.status !== "escalated" && !final && (
              <Alert tone="info">هذا البلاغ مع مهندس آخر. يمكنك الاطلاع عليه فقط.</Alert>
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
              <div>
                <dt className="text-label-md text-on-surface-variant">الأعطال</dt>
                <dd>{t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}</dd>
              </div>
              <div>
                <dt className="text-label-md text-on-surface-variant">الفني</dt>
                <dd>{t.technician?.full_name ?? "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-label-md text-on-surface-variant">الوصف</dt>
                <dd className="whitespace-pre-wrap break-words">{t.description ?? "بدون وصف"}</dd>
              </div>
            </dl>
            {t.status === "escalated" && (
              <div className="border-t border-outline pt-md">
                <ClaimButton ticketId={t.id} />
              </div>
            )}
            {primary && working && (
              <div className="flex flex-col gap-sm border-t border-outline pt-md">
                <StepButton ticketId={t.id} status={t.status} />
                <div className="flex flex-wrap gap-sm">
                  {t.status === "eng_started" && !activeHelper && (
                    <HelperRequestButton ticketId={t.id} selfId={me.id} engineers={engineers} />
                  )}
                  {activeHelper && <CancelHelperButton requestId={activeHelper.id} pending={activeHelper.status === "pending"} />}
                </div>
                {t.status !== "eng_started" && !activeHelper && (
                  <p className="text-label-md text-on-surface-variant">طلب مهندس مساعد متاح بعد «بدء العمل».</p>
                )}
                {activeHelper?.status === "pending" && (
                  <p className="text-label-md text-on-surface-variant">طلب المساعدة بانتظار رد {activeHelper.helper?.full_name}.</p>
                )}
              </div>
            )}
            {helper?.status === "pending" && (
              <div className="flex flex-col gap-sm border-t border-outline pt-md">
                <p className="text-body-md">المهندس الأساسي يطلب مساعدتك في هذا البلاغ.</p>
                <HelperResponse requestId={helper.id} />
              </div>
            )}
          </Card>

          {escalation && <EscalationCard escalation={escalation} helpers={helpers} engineerName={t.engineer?.full_name} />}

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
          {!final && (
            <Card>
              <NoteForm ticketId={t.id} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default function EngineerTicketPage({ params }: PageProps<"/engineer/tickets/[number]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TicketDetail params={params} />
    </Suspense>
  );
}
