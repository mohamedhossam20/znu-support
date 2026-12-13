import { loadBell } from "@/lib/notifications/load";
import type { CurrentUser } from "@/lib/auth/dal";
import { NotificationBell } from "@/components/notifications/bell";

export async function BellLoader({ user }: { user: CurrentUser }) {
  const { unread, recent } = await loadBell();
  // §13.1: sound for the Super Admin, engineers and technicians; not for reporters.
  return <NotificationBell userId={user.id} withSound={user.role !== "reporter"} unread={unread} recent={recent} />;
}
