import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Name = { full_name: string } | null;

export type EscalationInfo = {
  id: string;
  reason: string;
  steps_attempted: string;
  results: string;
  status: "pending" | "claimed" | "manually_assigned";
  created_at: string;
  alert_sent_at: string | null;
  escalator: Name;
};

export type HelperRequest = {
  id: string;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  helper_engineer_id: string;
  cancel_reason: string | null;
  created_at: string;
  helper: Name;
};

/** The ticket's latest escalation and its helper requests. RLS decides what each role reads. */
export async function loadEscalation(supabase: Supabase, ticketId: string) {
  const [{ data: escalation }, { data: helpers }] = await Promise.all([
    supabase
      .from("escalations")
      .select("id, reason, steps_attempted, results, status, created_at, alert_sent_at, escalator:profiles!escalations_escalated_by_fkey(full_name)")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("engineer_support_requests")
      .select("id, status, helper_engineer_id, cancel_reason, created_at, helper:profiles!engineer_support_requests_helper_engineer_id_fkey(full_name)")
      .eq("ticket_id", ticketId)
      .order("created_at", { ascending: true }),
  ]);
  const requests = (helpers ?? []) as unknown as HelperRequest[];
  return {
    escalation: escalation as unknown as EscalationInfo | null,
    helpers: requests,
    activeHelper: requests.find((r) => r.status === "pending" || r.status === "accepted") ?? null,
  };
}
