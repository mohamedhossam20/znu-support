import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { TimelineItem } from "@/components/tickets/timeline";
import { REQUEST_STATUS_LABELS, STATUS_LABELS, STATUS_TONES, type TicketStatus } from "@/lib/tickets/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Actor = { actor: { full_name: string } | null };

/**
 * The team's full timeline of one ticket: status steps, clarifications, description edits,
 * internal notes and transfer requests. RLS decides what each role may read.
 */
export async function loadTeamTimeline(supabase: Supabase, ticketId: string): Promise<TimelineItem[]> {
  const [{ data: history }, { data: messages }, { data: revisions }, { data: notes }, { data: transfers }] = await Promise.all([
    supabase
      .from("status_history")
      .select("from_status, to_status, reason, is_override, created_at, actor_id, actor:profiles!status_history_actor_id_fkey(full_name)")
      .eq("ticket_id", ticketId),
    supabase
      .from("reporter_messages")
      .select("body, created_at, actor:profiles!reporter_messages_author_id_fkey(full_name)")
      .eq("ticket_id", ticketId),
    supabase
      .from("description_revisions")
      .select("new_description, created_at, actor:profiles!description_revisions_edited_by_fkey(full_name)")
      .eq("ticket_id", ticketId),
    supabase
      .from("internal_notes")
      .select("body, created_at, actor:profiles!internal_notes_author_id_fkey(full_name)")
      .eq("ticket_id", ticketId),
    supabase
      .from("transfer_requests")
      .select(
        "reason, status, decision_reason, created_at, decided_at, actor:profiles!transfer_requests_requested_by_fkey(full_name), decider:profiles!transfer_requests_decided_by_fkey(full_name)",
      )
      .eq("ticket_id", ticketId),
  ]);

  type H = Actor & { actor_id: string | null; from_status: TicketStatus | null; to_status: TicketStatus; reason: string | null; is_override: boolean; created_at: string };
  type M = Actor & { body: string; created_at: string };
  type D = Actor & { new_description: string | null; created_at: string };
  type T = Actor & {
    reason: string;
    status: string;
    decision_reason: string | null;
    created_at: string;
    decided_at: string | null;
    decider: { full_name: string } | null;
  };

  const items: TimelineItem[] = [
    ...((history ?? []) as unknown as H[]).map((h) => ({
      at: h.created_at,
      title: h.from_status ? `${STATUS_LABELS[h.to_status]}${h.is_override ? " (تجاوز من المشرف)" : ""}` : "تم إنشاء البلاغ",
      // A null actor is the system (Round Robin); a name the reader may not see is left out.
      actor: h.actor_id ? h.actor?.full_name : "النظام",
      body: h.reason ? `السبب: ${h.reason}` : null,
      tone: STATUS_TONES[h.to_status],
    })),
    ...((messages ?? []) as unknown as M[]).map((m) => ({ at: m.created_at, title: "توضيح", actor: m.actor?.full_name, body: m.body })),
    ...((revisions ?? []) as unknown as D[]).map((d) => ({
      at: d.created_at,
      title: "تعديل الوصف",
      actor: d.actor?.full_name,
      body: d.new_description ?? "(بدون وصف)",
    })),
    ...((notes ?? []) as unknown as M[]).map((n) => ({ at: n.created_at, title: "ملاحظة داخلية", actor: n.actor?.full_name, body: n.body })),
    ...((transfers ?? []) as unknown as T[]).flatMap((r) => [
      { at: r.created_at, title: "طلب نقل", actor: r.actor?.full_name, body: `السبب: ${r.reason}`, tone: "warning" as const },
      ...(r.decided_at && r.status !== "pending"
        ? [
            {
              at: r.decided_at,
              title: `طلب النقل: ${REQUEST_STATUS_LABELS[r.status]}`,
              actor: r.decider?.full_name ?? "النظام",
              body: r.decision_reason,
            },
          ]
        : []),
    ]),
  ];
  return items.sort((a, b) => a.at.localeCompare(b.at));
}
