import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NotificationRow = {
  id: string;
  type_code: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
};

export type NotificationSetting = { code: string; name_ar: string; mandatory: boolean; enabled: boolean };

const COLUMNS = "id, type_code, title, body, link, is_read, created_at";

/** The header bell: unread count and the latest few (RLS: own notifications only). */
export async function loadBell(): Promise<{ unread: number; recent: NotificationRow[] }> {
  const supabase = await createClient();
  const [count, recent] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("is_read", false),
    supabase.from("notifications").select(COLUMNS).order("created_at", { ascending: false }).limit(8),
  ]);
  return { unread: count.count ?? 0, recent: (recent.data ?? []) as NotificationRow[] };
}

export async function loadNotifications(filter: "all" | "unread", limit = 100): Promise<NotificationRow[]> {
  const supabase = await createClient();
  let query = supabase.from("notifications").select(COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (filter === "unread") query = query.eq("is_read", false);
  const { data } = await query;
  return (data ?? []) as NotificationRow[];
}

export async function loadSettings(): Promise<NotificationSetting[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_notification_settings");
  return (data ?? []) as NotificationSetting[];
}

/** Only links the database wrote: same-site paths. */
export function safeLink(link: string | null): string | null {
  return link && link.startsWith("/") && !link.startsWith("//") ? link : null;
}
