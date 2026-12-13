import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentUser } from "@/lib/auth/dal";
import type { AppRole } from "@/lib/roles";
import { auditActionLabel, readAuditFilters, applyAuditFilters, auditFilterJoins } from "@/lib/audit";
import { applyTicketFilters, readTicketFilters, ticketFilterJoins, DAY } from "@/lib/tickets/filters";
import { PRIORITY_LABELS, STATUS_LABELS, formatDateTime, type TicketPriority, type TicketStatus } from "@/lib/tickets/types";
import { defaultPerformanceRange, type PerformanceRow } from "@/lib/performance";
import type { CellValue } from "@/lib/export/xlsx";
import { EXPORT_MAX_ROWS } from "@/lib/export/limits";

export { EXPORT_MAX_ROWS };

export const EXPORT_KINDS = ["tickets", "audit_logs", "technician_performance"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const isExportKind = (v: unknown): v is ExportKind => typeof v === "string" && (EXPORT_KINDS as readonly string[]).includes(v);

/** Who may export what (§15.6, CON-14, OPN-16). Rows still come through RLS, so each role gets only its scope. */
export const EXPORT_ROLES: Record<ExportKind, AppRole[]> = {
  tickets: ["super_admin", "engineer", "technician"],
  audit_logs: ["super_admin"],
  technician_performance: ["super_admin", "engineer"],
};

const CHUNK = 1000; // PostgREST max_rows

export type Column<T> = { key: string; label: string; value: (row: T) => CellValue };
export type Dataset = {
  title: string;
  header: string[];
  rows: CellValue[][];
  truncated: boolean;
  /** Filters as recorded in the audit log. */
  filters: Record<string, string | string[]>;
};

type Params = Record<string, string | string[] | undefined>;

/** The columns the user ticked (`cols`), in the dataset's own order; all of them when none is ticked. */
export function pickColumns<T>(all: Column<T>[], params: Params): Column<T>[] {
  const raw = params.cols;
  const wanted = new Set(Array.isArray(raw) ? raw : raw ? [raw] : []);
  const chosen = all.filter((c) => wanted.has(c.key));
  return chosen.length ? chosen : all;
}

/** Reads every page of a query, up to EXPORT_MAX_ROWS (+1 to know the file was cut). */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from <= EXPORT_MAX_ROWS; from += CHUNK) {
    const { data, error } = await page(from, Math.min(from + CHUNK, EXPORT_MAX_ROWS + 1) - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < CHUNK) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------
type TicketExportRow = {
  ticket_number: string;
  status: TicketStatus;
  priority: TicketPriority;
  building_name_snap: string;
  floor_name_snap: string;
  location_name_snap: string;
  description: string | null;
  created_at: string;
  closed_at: string | null;
  reporter: { full_name: string } | null;
  technician: { full_name: string } | null;
  engineer: { full_name: string } | null;
  ticket_issue_items: { category_name_snap: string }[];
};

export const TICKET_COLUMNS: Column<TicketExportRow>[] = [
  { key: "number", label: "رقم البلاغ", value: (t) => t.ticket_number },
  { key: "status", label: "الحالة", value: (t) => STATUS_LABELS[t.status] },
  { key: "priority", label: "الأولوية", value: (t) => PRIORITY_LABELS[t.priority] },
  { key: "categories", label: "نوع العطل", value: (t) => t.ticket_issue_items.map((i) => i.category_name_snap).join("، ") },
  { key: "building", label: "المبنى", value: (t) => t.building_name_snap },
  { key: "floor", label: "الدور", value: (t) => t.floor_name_snap },
  { key: "location", label: "الموقع", value: (t) => t.location_name_snap },
  { key: "reporter", label: "مقدم البلاغ", value: (t) => t.reporter?.full_name ?? "" },
  { key: "technician", label: "الفني", value: (t) => t.technician?.full_name ?? "" },
  { key: "engineer", label: "المهندس", value: (t) => t.engineer?.full_name ?? "" },
  { key: "description", label: "الوصف", value: (t) => t.description ?? "" },
  { key: "created", label: "تاريخ البلاغ", value: (t) => formatDateTime(t.created_at) },
  { key: "closed", label: "تاريخ الإغلاق", value: (t) => (t.closed_at ? formatDateTime(t.closed_at) : "") },
];

const TICKET_SELECT =
  "ticket_number, status, priority, building_name_snap, floor_name_snap, location_name_snap, description, created_at, closed_at, " +
  "reporter:profiles!tickets_reporter_id_fkey(full_name), technician:profiles!tickets_assigned_technician_id_fkey(full_name), " +
  "engineer:profiles!tickets_primary_engineer_id_fkey(full_name), ticket_issue_items(category_name_snap)";

async function tickets(supabase: SupabaseClient, user: CurrentUser, params: Params): Promise<Dataset> {
  // Staff other than the Super Admin export their own list as RLS shows it, by date only.
  const f = readTicketFilters(params, "all");
  const scoped = user.role === "super_admin" ? f : { ...readTicketFilters({ from: f.from, to: f.to }, "all") };
  let pending: string[] = [];
  if (scoped.view === "transfers") {
    const { data } = await supabase.from("transfer_requests").select("ticket_id").eq("status", "pending");
    pending = ((data ?? []) as { ticket_id: string }[]).map((r) => r.ticket_id);
  }
  const rows = await readAll<TicketExportRow>((from, to) =>
    applyTicketFilters(
      supabase
        .from("tickets")
        .select([TICKET_SELECT, ...ticketFilterJoins(scoped)].join(", "))
        .order("created_at", { ascending: false })
        .range(from, to),
      scoped,
      pending,
    ),
  );
  const cols = pickColumns(TICKET_COLUMNS, params);
  const filters = Object.fromEntries(Object.entries(scoped).filter(([, v]) => v));
  return finish(user.role === "technician" ? "بلاغاتي" : "البلاغات", cols, rows, { ...filters, cols: cols.map((c) => c.key) });
}

// ---------------------------------------------------------------------------
// Audit log (Super Admin)
// ---------------------------------------------------------------------------
type AuditRow = {
  id: number;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  old_values: unknown;
  new_values: unknown;
  ip: string | null;
  created_at: string;
  actor: { full_name: string; username: string } | null;
};

const json = (v: unknown) => (v === null || v === undefined ? "" : JSON.stringify(v).slice(0, 2000));

export const AUDIT_COLUMNS: Column<AuditRow>[] = [
  { key: "time", label: "الوقت", value: (r) => formatDateTime(r.created_at) },
  { key: "actor", label: "المستخدم", value: (r) => r.actor?.full_name ?? "النظام" },
  { key: "username", label: "اسم المستخدم", value: (r) => r.actor?.username ?? "" },
  { key: "action", label: "العملية", value: (r) => auditActionLabel(r.action) },
  { key: "entity", label: "نوع العنصر", value: (r) => r.entity_type ?? "" },
  { key: "entity_id", label: "معرّف العنصر", value: (r) => r.entity_id ?? "" },
  { key: "old", label: "القيم السابقة", value: (r) => json(r.old_values) },
  { key: "new", label: "القيم الجديدة", value: (r) => json(r.new_values) },
  { key: "ip", label: "عنوان IP", value: (r) => r.ip ?? "" },
];

export const AUDIT_SELECT =
  "id, action, entity_type, entity_id, old_values, new_values, ip, created_at, actor:profiles!audit_logs_actor_id_fkey(full_name, username)";

async function auditLogs(supabase: SupabaseClient, params: Params): Promise<Dataset> {
  const f = readAuditFilters(params);
  const rows = await readAll<AuditRow>((from, to) =>
    applyAuditFilters(
      supabase
        .from("audit_logs")
        .select([AUDIT_SELECT, ...auditFilterJoins(f)].join(", "))
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
      f,
    ),
  );
  const cols = pickColumns(AUDIT_COLUMNS, params);
  const filters = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  return finish("سجل التدقيق", cols, rows, { ...filters, cols: cols.map((c) => c.key) });
}

// ---------------------------------------------------------------------------
// Technician performance (Super Admin, engineers): counts and times, no ranking.
// ---------------------------------------------------------------------------
const minutes = (v: number | null) => (v === null ? "" : Number(v));

export const PERFORMANCE_COLUMNS: Column<PerformanceRow>[] = [
  { key: "name", label: "الفني", value: (r) => r.full_name + (r.is_active ? "" : " (معطّل)") },
  { key: "assigned", label: "البلاغات المستلمة", value: (r) => Number(r.assigned) },
  { key: "completed", label: "المنجزة", value: (r) => Number(r.completed) },
  { key: "pending", label: "المعلقة الآن", value: (r) => Number(r.pending) },
  { key: "escalated", label: "المصعّدة", value: (r) => Number(r.escalated) },
  { key: "response", label: "متوسط وقت الاستجابة (دقيقة)", value: (r) => minutes(r.avg_response_minutes) },
  { key: "resolution", label: "متوسط وقت الحل (دقيقة)", value: (r) => minutes(r.avg_resolution_minutes) },
  { key: "transfers", label: "طلبات النقل", value: (r) => Number(r.transfers) },
  { key: "overdue", label: "تنبيهات التأخير", value: (r) => Number(r.overdue_alerts) },
];

async function performance(supabase: SupabaseClient, params: Params): Promise<Dataset> {
  const range = defaultPerformanceRange();
  const from = typeof params.from === "string" && DAY.test(params.from) ? params.from : range.from;
  const to = typeof params.to === "string" && DAY.test(params.to) ? params.to : range.to;
  const { data, error } = await supabase.rpc("technician_performance", { p_from: from, p_to: to });
  if (error) throw error;
  const cols = pickColumns(PERFORMANCE_COLUMNS, params);
  return finish(`أداء الفنيين ${from} إلى ${to}`, cols, (data ?? []) as PerformanceRow[], { from, to, cols: cols.map((c) => c.key) });
}

function finish<T>(title: string, cols: Column<T>[], rows: T[], filters: Dataset["filters"]): Dataset {
  const kept = rows.slice(0, EXPORT_MAX_ROWS);
  return {
    title,
    header: cols.map((c) => c.label),
    rows: kept.map((r) => cols.map((c) => c.value(r))),
    truncated: rows.length > EXPORT_MAX_ROWS,
    filters,
  };
}

/** Loads an export for the user, or null when the role may not export it. */
export async function loadDataset(
  kind: ExportKind,
  supabase: SupabaseClient,
  user: CurrentUser,
  params: Params,
): Promise<Dataset | null> {
  if (!EXPORT_ROLES[kind].includes(user.role)) return null;
  if (kind === "tickets") return tickets(supabase, user, params);
  if (kind === "audit_logs") return auditLogs(supabase, params);
  return performance(supabase, params);
}

/** Records the export in the audit log (CON-14). */
export async function logExport(supabase: SupabaseClient, kind: ExportKind | "ticket", format: "xlsx" | "pdf", d: Pick<Dataset, "filters" | "rows">) {
  const { error } = await supabase.rpc("log_export", { p_kind: kind, p_format: format, p_filters: d.filters, p_rows: d.rows.length });
  if (error) throw error;
}
