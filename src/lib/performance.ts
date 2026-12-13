/** One technician's row of public.technician_performance (§15.5). */
export type PerformanceRow = {
  technician_id: string;
  full_name: string;
  is_active: boolean;
  assigned: number;
  completed: number;
  pending: number;
  escalated: number;
  avg_response_minutes: number | null;
  avg_resolution_minutes: number | null;
  transfers: number;
  overdue_alerts: number;
};

const cairoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);

/** The last 30 days, today included (Cairo dates). */
export function defaultPerformanceRange(now = new Date()): { from: string; to: string } {
  return { from: cairoDay(new Date(now.getTime() - 29 * 86400000)), to: cairoDay(now) };
}
