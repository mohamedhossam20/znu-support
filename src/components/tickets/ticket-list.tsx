import Link from "next/link";
import {
  PRIORITY_LABELS,
  QUEUED_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  formatDateTime,
  isLate,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/tickets/types";
import { Badge } from "@/components/ui";

/** Columns every ticket list selects. */
export const TICKET_LIST_COLUMNS =
  "id, ticket_number, status, priority, queued_reason, response_alert_sent_at, building_name_snap, floor_name_snap, location_name_snap, created_at, reporter:profiles!tickets_reporter_id_fkey(full_name), technician:profiles!tickets_assigned_technician_id_fkey(full_name), ticket_issue_items(category_name_snap)";

export type TicketRow = {
  id: string;
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  queued_reason: string | null;
  response_alert_sent_at: string | null;
  building_name_snap: string;
  floor_name_snap: string;
  location_name_snap: string;
  created_at: string;
  reporter: { full_name: string } | null;
  technician: { full_name: string } | null;
  ticket_issue_items: { category_name_snap: string }[];
  /** Extra line under the ticket, e.g. a transfer request's reason. */
  note?: string;
  /** Extra warning badge, e.g. an escalation nobody accepted in time. */
  flag?: string;
};

export function TicketList({
  rows,
  href,
  empty = "لا توجد بلاغات هنا.",
  show = "reporter",
}: {
  rows: TicketRow[];
  href: (t: TicketRow) => string;
  empty?: string;
  show?: "reporter" | "technician";
}) {
  return (
    <section className="glass-panel rounded-md overflow-hidden">
      {rows.length === 0 ? (
        <p className="p-lg text-body-md text-on-surface-variant">{empty}</p>
      ) : (
        <ul className="divide-y divide-outline">
          {rows.map((t) => (
            <li key={t.id}>
              <Link
                href={href(t)}
                className="flex flex-col gap-xs px-lg py-sm hover:bg-surface-high lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-xs">
                    <span dir="ltr" className="font-mono text-label-lg">
                      {t.ticket_number}
                    </span>
                    <Badge tone={STATUS_TONES[t.status]}>{STATUS_LABELS[t.status]}</Badge>
                    {t.priority === "urgent" && <Badge tone="error">{PRIORITY_LABELS.urgent}</Badge>}
                    {isLate(t) && <Badge tone="error">متأخر</Badge>}
                    {t.flag && <Badge tone="error">{t.flag}</Badge>}
                    {t.status === "new" && t.queued_reason && <Badge tone="neutral">{QUEUED_LABELS[t.queued_reason]}</Badge>}
                  </p>
                  <p className="text-body-md truncate">{t.ticket_issue_items.map((i) => i.category_name_snap).join("، ")}</p>
                  <p className="text-label-md text-on-surface-variant truncate">
                    {t.building_name_snap} · {t.floor_name_snap} · {t.location_name_snap}
                  </p>
                  {t.note && <p className="text-label-md text-on-surface-variant truncate">{t.note}</p>}
                </div>
                <div className="text-label-md text-on-surface-variant lg:text-left shrink-0">
                  <p>{show === "technician" ? (t.technician?.full_name ?? "غير مُسند") : t.reporter?.full_name}</p>
                  <p>{formatDateTime(t.created_at)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
