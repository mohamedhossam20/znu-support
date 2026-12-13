import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  PRIORITY_LABELS,
  REPORTER_STATUS_LABELS,
  STATUS_TONES,
  TICKET_NUMBER_RE,
  formatDateTime,
  normalizeTicketNumber,
  type ReporterTicket,
} from "@/lib/tickets/types";
import { Alert, Badge, Card, PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import { TrackForm } from "@/components/tickets/track-form";
import { Timeline, type TimelineItem } from "@/components/tickets/timeline";
import { ClarificationForm, TicketActions } from "@/components/tickets/ticket-actions";

export const metadata: Metadata = { title: "متابعة بلاغ" };

function reporterTimeline(t: ReporterTicket): TimelineItem[] {
  return t.timeline.map((e) => {
    const admin = e.by_admin ? "المشرف العام" : null;
    switch (e.kind) {
      case "created":
        return { at: e.at, title: "تم استلام البلاغ", actor: admin ? "أنشأه المشرف العام نيابةً عنك" : null, tone: "info" };
      case "status":
        return {
          at: e.at,
          title: REPORTER_STATUS_LABELS[e.status],
          actor: admin,
          body: e.reason ? `السبب: ${e.reason}` : null,
          tone: STATUS_TONES[e.status],
        };
      case "clarification":
        return { at: e.at, title: admin ? "توضيح من المشرف العام" : "توضيح منك", body: e.body, tone: "neutral" };
      case "description":
        return { at: e.at, title: "تم تعديل الوصف", actor: admin, body: e.body ?? "(بدون وصف)", tone: "neutral" };
    }
  });
}

/** Planning §14.4: only the reporter's own ticket, by number; a wrong number and a foreign one look the same. */
async function TrackContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("reporter");
  const params = await searchParams;
  const raw = typeof params.number === "string" ? params.number : "";
  const number = normalizeTicketNumber(raw);

  let ticket: ReporterTicket | null = null;
  if (TICKET_NUMBER_RE.test(number)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("get_my_ticket", { p_number: number });
    ticket = (data as ReporterTicket | null) ?? null;
  }

  return (
    <>
      <PageTitle title="متابعة بلاغ" description="اكتب رقم البلاغ لعرض حالته وسجله." />
      <div className="flex flex-col gap-lg max-w-[820px]">
        <Card>
          <TrackForm number={raw || undefined} />
        </Card>

        {raw && !ticket && <Alert tone="error">البلاغ غير موجود. تأكد من الرقم وحاول مرة أخرى.</Alert>}

        {ticket && (
          <>
            <Card className="flex flex-col gap-md">
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <h2 dir="ltr" className="font-mono text-headline-sm">
                  {ticket.ticket_number}
                </h2>
                <div className="flex flex-wrap items-center gap-xs">
                  <a
                    href={`/print/ticket?number=${encodeURIComponent(ticket.ticket_number)}`}
                    target="_blank"
                    rel="noopener"
                    className={buttonClass("secondary")}
                  >
                    حفظ البلاغ PDF
                  </a>
                  <Badge tone={STATUS_TONES[ticket.status]}>{REPORTER_STATUS_LABELS[ticket.status]}</Badge>
                  <Badge tone={ticket.priority === "urgent" ? "error" : "neutral"}>{PRIORITY_LABELS[ticket.priority]}</Badge>
                </div>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-sm text-body-md">
                <div>
                  <dt className="text-label-md text-on-surface-variant">المكان</dt>
                  <dd>
                    {ticket.building} · {ticket.floor} · {ticket.location}
                  </dd>
                </div>
                <div>
                  <dt className="text-label-md text-on-surface-variant">تاريخ البلاغ</dt>
                  <dd>{formatDateTime(ticket.created_at)}</dd>
                </div>
                <div>
                  <dt className="text-label-md text-on-surface-variant">نوع العطل</dt>
                  <dd>{ticket.categories.join("، ")}</dd>
                </div>
                <div>
                  <dt className="text-label-md text-on-surface-variant">الفني</dt>
                  <dd>{ticket.technician ?? "لم يُسند بعد"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-label-md text-on-surface-variant">الوصف</dt>
                  <dd className="whitespace-pre-wrap break-words">{ticket.description ?? "بدون وصف"}</dd>
                </div>
                {ticket.cancel_reason && (
                  <div className="sm:col-span-2">
                    <dt className="text-label-md text-on-surface-variant">سبب الإلغاء</dt>
                    <dd>{ticket.cancel_reason}</dd>
                  </div>
                )}
              </dl>

              {ticket.can_change ? (
                <TicketActions
                  ticketId={ticket.id}
                  ticketNumber={ticket.ticket_number}
                  description={ticket.description}
                  canEdit
                  canCancel
                />
              ) : (
                ticket.status !== "closed" &&
                ticket.status !== "cancelled" && (
                  <Alert tone="info">بدأ العمل على البلاغ، لذلك لا يمكن تعديله أو إلغاؤه أو إضافة توضيح.</Alert>
                )
              )}
            </Card>

            {ticket.can_change && (
              <Card>
                <ClarificationForm ticketId={ticket.id} />
              </Card>
            )}

            <Card>
              <h2 className="font-display text-body-lg font-bold mb-md">سجل البلاغ</h2>
              <Timeline items={reporterTimeline(ticket)} />
            </Card>
          </>
        )}
      </div>
    </>
  );
}

export default function TrackPage({ searchParams }: PageProps<"/track">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TrackContent searchParams={searchParams} />
    </Suspense>
  );
}
