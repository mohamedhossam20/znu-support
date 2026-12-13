import { searchTerm } from "@/lib/search";
import { ESCALATION_STATUSES, OPEN_STATUSES, normalizeTicketNumber } from "@/lib/tickets/types";

/** Tabs of the Super Admin's ticket list. */
export const TICKET_VIEWS = {
  open: "المفتوحة",
  unassigned: "غير المسندة",
  transfers: "طلبات النقل",
  escalations: "التصعيدات",
  closed: "المغلقة",
  cancelled: "الملغاة",
  all: "الكل",
} as const;
export type TicketView = keyof typeof TICKET_VIEWS;

export type TicketFilters = {
  view: TicketView;
  q: string;
  reporter: string;
  place: string;
  category: string;
  technician: string;
  engineer: string;
  from: string;
  to: string;
};

type Params = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f-]{36}$/i;
export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads the list's tab, number search and multi-filters (§14.2) from the URL, dropping anything malformed. */
export function readTicketFilters(params: Params, defaultView: TicketView = "open"): TicketFilters {
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const pick = (k: string, re?: RegExp) => (re ? (re.test(str(k)) ? str(k) : "") : searchTerm(str(k)));
  const view = str("view") in TICKET_VIEWS ? (str("view") as TicketView) : defaultView;
  return {
    view,
    q: normalizeTicketNumber(str("q")),
    reporter: pick("reporter"),
    place: pick("place"),
    category: pick("category", UUID),
    technician: pick("technician", UUID),
    engineer: pick("engineer", UUID),
    from: pick("from", DAY),
    to: pick("to", DAY),
  };
}

/** True when any multi-filter (not the tab or number search) is set. */
export const hasExtraFilters = (f: TicketFilters) =>
  Boolean(f.reporter || f.place || f.category || f.technician || f.engineer || f.from || f.to);

/** The filters as URL parameters, empty ones left out. */
export function ticketFilterParams(f: TicketFilters): URLSearchParams {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) s.set(k, v);
  return s;
}

/** Embedded resources the filters need, joined with !inner so they also filter the tickets. */
export function ticketFilterJoins(f: TicketFilters): string[] {
  return [
    f.category && "cat:ticket_issue_items!inner(category_id)",
    f.reporter && "rep:profiles!tickets_reporter_id_fkey!inner(full_name)",
  ].filter((x): x is string => Boolean(x));
}

/** Cairo midnight at the start of a day, and of the day after (for an inclusive "to"). */
export const cairoDayStart = (day: string) => `${day}T00:00:00+02:00`;
export const cairoDayEnd = (day: string) => new Date(new Date(cairoDayStart(day)).getTime() + 86400000).toISOString();

type Filterable<Q> = {
  eq(column: string, value: string): Q;
  in(column: string, values: readonly string[]): Q;
  ilike(column: string, pattern: string): Q;
  or(filters: string): Q;
  gte(column: string, value: string): Q;
  lt(column: string, value: string): Q;
};

/**
 * Applies the tab and filters to a tickets query. `pendingTransferIds` are the tickets with a
 * pending transfer request (the "transfers" tab). RLS still decides which tickets the user sees.
 */
export function applyTicketFilters<Q extends Filterable<Q>>(query: Q, f: TicketFilters, pendingTransferIds: string[] = []): Q {
  let q = query;
  if (f.view === "open") q = q.in("status", OPEN_STATUSES);
  if (f.view === "unassigned") q = q.eq("status", "new");
  if (f.view === "escalations") q = q.in("status", ESCALATION_STATUSES);
  if (f.view === "transfers") q = q.in("id", pendingTransferIds.length ? pendingTransferIds : ["00000000-0000-0000-0000-000000000000"]);
  if (f.view === "closed") q = q.eq("status", "closed");
  if (f.view === "cancelled") q = q.eq("status", "cancelled");
  if (f.q) q = q.ilike("ticket_number", `%${f.q.replace(/[%_\\]/g, "")}%`);
  if (f.category) q = q.eq("cat.category_id", f.category);
  if (f.reporter) q = q.ilike("rep.full_name", `%${f.reporter}%`);
  if (f.technician) q = q.eq("assigned_technician_id", f.technician);
  if (f.engineer) q = q.eq("primary_engineer_id", f.engineer);
  if (f.place) q = q.or(["building_name_snap", "floor_name_snap", "location_name_snap"].map((c) => `${c}.ilike.%${f.place}%`).join(","));
  if (f.from) q = q.gte("created_at", cairoDayStart(f.from));
  if (f.to) q = q.lt("created_at", cairoDayEnd(f.to));
  return q;
}
