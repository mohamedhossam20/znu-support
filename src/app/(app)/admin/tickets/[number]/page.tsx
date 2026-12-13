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
  normalizeTicketNumber,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { Badge, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { Timeline, type TimelineItem } from "@/components/tickets/timeline";
import { ClarificationForm, TicketActions } from "@/components/tickets/ticket-actions";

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
  reporter: Person;
  creator: Person;
  priority_changer: Person;
  technician: Person;
  ticket_issue_items: { category_name_snap: string; is_open: boolean }[];
};
type Actor = { actor: { full_name: string } | null };

/** One ticket for the Super Admin (screen 3): everything, including the internal timeline. */
async function TicketDetail({ params }: { params: Promise<{ number: string }> }) {
  await requireRole("super_admin");
  const number = normalizeTicketNumber(decodeURIComponent((await params).number));
  const supabase = await createClient();

  const { data } = await supabase
    .from("tickets")
    .select(
      `id, reporter_id, created_by_id, ticket_number, status, priority, priority_reason, description, building_name_snap, floor_name_snap,
       location_name_snap, cancel_reason, created_at,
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

  const [{ data: history }, { data: messages }, { data: revisions }] = await Promise.all([
    supabase
      .from("status_history")
      .select("from_status, to_status, reason, is_override, created_at, actor:profiles!status_history_actor_id_fkey(full_name)")
      .eq("ticket_id", t.id),
    supabase
      .from("reporter_messages")
      .select("body, created_at, actor:profiles!reporter_messages_author_id_fkey(full_name)")
      .eq("ticket_id", t.id),
    supabase
      .from("description_revisions")
      .select("new_description, created_at, actor:profiles!description_revisions_edited_by_fkey(full_name)")
      .eq("ticket_id", t.id),
  ]);

  type H = Actor & { from_status: TicketStatus | null; to_status: TicketStatus; reason: string | null; is_override: boolean; created_at: string };
  type M = Actor & { body: string; created_at: string };
  type D = Actor & { new_description: string | null; created_at: string };
  const items: TimelineItem[] = [
    ...((history ?? []) as unknown as H[]).map((h) => ({
      at: h.created_at,
      title: h.from_status ? `${STATUS_LABELS[h.to_status]}${h.is_override ? " (تجاوز من المشرف)" : ""}` : "تم إنشاء البلاغ",
      actor: h.actor?.full_name ?? "النظام",
      body: h.reason ? `السبب: ${h.reason}` : null,
      tone: STATUS_TONES[h.to_status],
    })),
    ...((messages ?? []) as unknown as M[]).map((m) => ({
      at: m.created_at,
      title: "توضيح",
      actor: m.actor?.full_name,
      body: m.body,
    })),
    ...((revisions ?? []) as unknown as D[]).map((d) => ({
      at: d.created_at,
      title: "تعديل الوصف",
      actor: d.actor?.full_name,
      body: d.new_description ?? "(بدون وصف)",
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const final = t.status === "closed" || t.status === "cancelled";
  const onBehalf = t.created_by_id !== t.reporter_id;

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
