import { loadBell } from "@/lib/notifications/load";
import type { CurrentUser } from "@/lib/auth/dal";
import { NotificationBell } from "@/components/notifications/bell";
import { supabaseConfig } from "@/lib/supabase/config";

export async function BellLoader({ user }: { user: CurrentUser }) {
  const { unread, recent } = await loadBell();
  // §13.1: sound for the Super Admin, engineers and technicians; not for reporters.
  const realtime = { url: supabaseConfig.publicUrl, anonKey: supabaseConfig.anonKey };
  return (
    <NotificationBell realtime={realtime} userId={user.id} withSound={user.role !== "reporter"} unread={unread} recent={recent} />
  );
}
