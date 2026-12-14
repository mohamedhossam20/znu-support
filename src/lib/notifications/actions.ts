"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser, requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/errors";
import { safeLink } from "@/lib/notifications/load";

const uuid = z.uuid();

export async function markAllReadAction() {
  await requireUser();
  const supabase = await createClient();
  await supabase.rpc("mark_notifications_read", { p_ids: null });
  revalidatePath("/", "layout");
}

/** Opening a notification marks it read, then goes where it points. */
export async function openNotificationAction(formData: FormData) {
  await requireUser();
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) redirect("/notifications");
  const supabase = await createClient();
  await supabase.rpc("mark_notifications_read", { p_ids: [id.data] });
  const { data } = await supabase.from("notifications").select("link").eq("id", id.data).maybeSingle();
  revalidatePath("/", "layout");
  redirect(safeLink(data?.link ?? null) ?? "/notifications");
}

export async function setPreferenceAction(code: string, enabled: boolean): Promise<{ ok: boolean; message?: string }> {
  await requireUser();
  const parsed = z.object({ code: z.string().regex(/^[a-z_]{3,40}$/), enabled: z.boolean() }).safeParse({ code, enabled });
  if (!parsed.success) return { ok: false, message: "طلب غير صالح." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notification_preference", { p_code: parsed.data.code, p_enabled: parsed.data.enabled });
  if (error) return { ok: false, message: errorMessage(error) };
  return { ok: true };
}

const subscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

export async function savePushSubscriptionAction(input: unknown, userAgent: string): Promise<{ ok: boolean; message?: string }> {
  await requireUser();
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "تعذر تفعيل الإشعارات على هذا المتصفح." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
    p_user_agent: userAgent.slice(0, 300),
  });
  if (error) return { ok: false, message: errorMessage(error) };
  return { ok: true };
}

export async function deletePushSubscriptionAction(endpoint: string) {
  await requireUser();
  if (typeof endpoint !== "string" || endpoint.length > 1000) return;
  const supabase = await createClient();
  await supabase.rpc("delete_push_subscription", { p_endpoint: endpoint });
}

/**
 * The signed-in user's current access token, for Realtime in the browser. The browser never
 * renews the session itself (only the server does, on each request), so the two never race to
 * use the same refresh token, and the login service needs no public address (ARCHITECTURE §2).
 */
export async function realtimeTokenAction(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
