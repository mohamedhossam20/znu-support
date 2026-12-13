/** Ticket statuses and their words (DESIGN.md §6, DSN-04). Mirrors public.ticket_status. */
export const TICKET_STATUSES = [
  "new",
  "assigned",
  "accepted",
  "on_the_way",
  "started",
  "escalated",
  "eng_assigned",
  "eng_on_the_way",
  "eng_started",
  "closed",
  "cancelled",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

type Tone = "info" | "success" | "warning" | "error";

/** What the team sees. */
export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: "جديد",
  assigned: "مُسند لفني",
  accepted: "مقبول",
  on_the_way: "في الطريق",
  started: "بدأ العمل",
  escalated: "مُصعّد، بانتظار مهندس",
  eng_assigned: "المهندس قَبِل",
  eng_on_the_way: "المهندس في الطريق",
  eng_started: "المهندس بدأ العمل",
  closed: "تم الحل وأُغلق",
  cancelled: "ملغى",
};

/** What the reporter sees. The database already turns escalation steps into "started". */
export const REPORTER_STATUS_LABELS: Record<TicketStatus, string> = {
  new: "تم استلام البلاغ",
  assigned: "تم إسناد البلاغ لفني",
  accepted: "تم قبول البلاغ",
  on_the_way: "الفني في الطريق",
  started: "بدأ العمل",
  escalated: "بدأ العمل",
  eng_assigned: "بدأ العمل",
  eng_on_the_way: "بدأ العمل",
  eng_started: "بدأ العمل",
  closed: "تم حل المشكلة وإغلاق البلاغ",
  cancelled: "تم إلغاء البلاغ",
};

export const STATUS_TONES: Record<TicketStatus, Tone> = {
  new: "info",
  assigned: "info",
  accepted: "info",
  on_the_way: "info",
  started: "warning",
  escalated: "warning",
  eng_assigned: "warning",
  eng_on_the_way: "warning",
  eng_started: "warning",
  closed: "success",
  cancelled: "error",
};

/** Open tickets (for the admin filter). */
export const OPEN_STATUSES: TicketStatus[] = TICKET_STATUSES.filter((s) => s !== "closed" && s !== "cancelled");

/** The reporter may still edit, clarify and cancel (Planning §8.7–§9). Mirrors public.ticket_before_work. */
export const BEFORE_WORK: TicketStatus[] = ["new", "assigned", "accepted", "on_the_way"];

export const PRIORITIES = ["urgent", "normal"] as const;
export type TicketPriority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<TicketPriority, string> = { urgent: "عاجل", normal: "عادي" };

/** ZNU-2026-000125 (DSN-05). Accepts lower case and spaces around it. */
export const TICKET_NUMBER_RE = /^ZNU-\d{4}-\d{6,}$/;
export function normalizeTicketNumber(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === "string" && (TICKET_STATUSES as readonly string[]).includes(value);
}

/** Result of public.create_ticket. */
export type DuplicateIssue = { category_id: string; category_name: string; ticket_number: string };

/** Ticket as public.get_my_ticket returns it to its reporter. */
export type ReporterTicket = {
  id: string;
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  building: string;
  floor: string;
  location: string;
  description: string | null;
  created_at: string;
  cancel_reason: string | null;
  can_change: boolean;
  technician: string | null;
  categories: string[];
  timeline: TimelineEvent[];
};

export type TimelineEvent =
  | { kind: "created" | "status"; status: TicketStatus; at: string; reason: string | null; by_admin: boolean }
  | { kind: "clarification" | "description"; body: string | null; at: string; by_admin: boolean };

// Cairo time, Latin digits: "12 ديسمبر 2026، 2:35 م" (DESIGN.md §9).
const DATE_TIME = new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
  timeZone: "Africa/Cairo",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export function formatDateTime(iso: string): string {
  const p = Object.fromEntries(DATE_TIME.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}، ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

/** The one next step a technician can take, and its button (DESIGN.md §9). */
export const NEXT_STEP: Partial<Record<TicketStatus, { to: TicketStatus; label: string }>> = {
  assigned: { to: "accepted", label: "قبول البلاغ" },
  accepted: { to: "on_the_way", label: "في الطريق" },
  on_the_way: { to: "started", label: "بدء العمل" },
  started: { to: "closed", label: "تم الحل وإغلاق البلاغ" },
  eng_assigned: { to: "eng_on_the_way", label: "في الطريق" },
  eng_on_the_way: { to: "eng_started", label: "بدء العمل" },
  eng_started: { to: "closed", label: "تم الحل وإغلاق البلاغ" },
};

/** The engineers' part of the path (Planning §12). */
export const ESCALATION_STATUSES: readonly TicketStatus[] = ["escalated", "eng_assigned", "eng_on_the_way", "eng_started"];
export const ENGINEER_WORKING: readonly TicketStatus[] = ["eng_assigned", "eng_on_the_way", "eng_started"];

export const HELPER_STATUS_LABELS: Record<string, string> = {
  pending: "بانتظار الرد",
  accepted: "قَبِل المساعدة",
  rejected: "رفض المساعدة",
  cancelled: "انتهت المشاركة",
};

/** Why a ticket waits in the unassigned queue (DESIGN.md §6). */
export const QUEUED_LABELS: Record<string, string> = {
  no_technician: "لا يوجد فني متاح",
  outside_hours: "خارج الدوام",
  closure: "إجازة أو إغلاق",
};

/** Assigned, not on the way yet, and the 10-minute alert has fired (Planning §11.5). */
export function isLate(t: { status: TicketStatus; response_alert_sent_at: string | null }): boolean {
  return Boolean(t.response_alert_sent_at) && (t.status === "assigned" || t.status === "accepted");
}

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  pending: "معلق",
  approved: "موافق عليه",
  rejected: "مرفوض",
  cancelled: "ملغى",
};

export const METHOD_LABELS: Record<string, string> = {
  round_robin: "توزيع تلقائي",
  manual: "إسناد يدوي",
  transfer: "نقل",
  reassignment: "إعادة توزيع",
  reopen: "إعادة فتح",
  escalation_claim: "قبول تصعيد",
  escalation_manual: "إسناد تصعيد",
};
