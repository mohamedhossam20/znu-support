"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, createStatelessClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/request";
import { hashToken } from "@/lib/auth/tokens";
import { sendAuthLink } from "@/lib/auth/links";
import { passwordSchema } from "@/lib/auth/password";
import { GENERIC_ERROR, type ActionState } from "@/lib/errors";

const INVALID_LOGIN = "اسم المستخدم أو كلمة المرور غير صحيحة.";
const LOCKED = "تم إيقاف محاولات الدخول مؤقتًا. حاول مرة أخرى بعد 15 دقيقة.";

/** Only same-site relative paths, to avoid open redirects. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return /^\/(?!\/)[\w\-/]*$/.test(next) ? next : "/";
}

export type LoginState = ActionState & { unverified?: boolean };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!username || !password || username.length > 60 || password.length > 72) {
    return { message: INVALID_LOGIN };
  }

  const ip = await clientIp();
  const admin = createAdminClient();
  const { data: check, error: checkError } = await admin
    .rpc("login_precheck", { p_username: username, p_ip: ip })
    .single<{ status: string; email: string | null }>();
  if (checkError || !check) return { message: GENERIC_ERROR };

  if (check.status === "locked" || check.status === "ip_blocked") return { message: LOCKED };

  const fail = async () => {
    await admin.rpc("record_login_attempt", { p_username: username, p_ip: ip, p_succeeded: false });
    return { message: INVALID_LOGIN };
  };

  if (check.status !== "ok" || !check.email) return fail();

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: check.email, password });
  if (error) {
    // Correct password, email not confirmed yet (Planning §5.8). Not a guess, so not counted.
    if (error.code === "email_not_confirmed") {
      return { message: "يجب تأكيد بريدك الإلكتروني قبل أول دخول. افتح الرابط الذي وصلك على البريد.", unverified: true };
    }
    return fail();
  }

  await admin.rpc("record_login_attempt", { p_username: username, p_ip: ip, p_succeeded: true });

  // Apply the saved theme on this device (CON-10).
  const { data: prefs } = await supabase.from("user_preferences").select("theme").maybeSingle();
  (await cookies()).set("znu-theme", prefs?.theme === "light" ? "light" : "dark", {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect(safeNext(formData.get("next")));
}

export async function logoutAction() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) await supabase.rpc("record_logout", { p_ip: await clientIp() });
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

const emailSchema = z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254);
const SENT_IF_EXISTS = "لو البريد مسجّل في النظام، هيوصلك رابط خلال دقائق. افحص صندوق الوارد والرسائل غير المرغوبة.";

export async function forgotPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = emailSchema.safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { fieldErrors: { email: parsed.error.issues[0].message } };

  try {
    const { data } = await createAdminClient()
      .rpc("find_profile_by_email", { p_email: parsed.data })
      .maybeSingle<{ id: string; email: string; is_active: boolean }>();
    if (data?.is_active) await sendAuthLink("reset_password", data.id, data.email);
  } catch (e) {
    console.error("forgot-password: link not sent", e instanceof Error ? e.message : "unknown");
  }
  // Same answer whether or not the email exists (§5.10).
  return { ok: true, message: SENT_IF_EXISTS };
}

export async function resendVerificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = emailSchema.safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { fieldErrors: { email: parsed.error.issues[0].message } };

  try {
    const { data } = await createAdminClient()
      .rpc("find_profile_by_email", { p_email: parsed.data })
      .maybeSingle<{ id: string; email: string; is_active: boolean; email_verified_at: string | null }>();
    if (data?.is_active && !data.email_verified_at) await sendAuthLink("verify_email", data.id, data.email);
  } catch (e) {
    console.error("resend-verification: link not sent", e instanceof Error ? e.message : "unknown");
  }
  return { ok: true, message: SENT_IF_EXISTS };
}

const EXPIRED = "الرابط غير صالح أو انتهت صلاحيته أو استُخدم من قبل. اطلب رابطًا جديدًا.";

/** Confirms the email. Runs on a button press, not on page load, so mail scanners can't use the link. */
export async function verifyEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const admin = createAdminClient();
  const { data } = await admin
    .rpc("consume_auth_token", { p_hash: hashToken(token), p_purpose: "verify_email" })
    .maybeSingle<{ user_id: string }>();
  if (!data) return { message: EXPIRED };

  const { error } = await admin.auth.admin.updateUserById(data.user_id, { email_confirm: true });
  if (error) return { message: GENERIC_ERROR };
  await admin.rpc("mark_email_verified", { p_user: data.user_id });
  return { ok: true, message: "تم تأكيد بريدك الإلكتروني. يمكنك تسجيل الدخول الآن." };
}

const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "كلمتا المرور غير متطابقتين" });

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = resetSchema.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { fieldErrors: { [String(issue.path[0])]: issue.message } };
  }

  const admin = createAdminClient();
  const { data } = await admin
    .rpc("consume_auth_token", { p_hash: hashToken(String(formData.get("token") ?? "")), p_purpose: "reset_password" })
    .maybeSingle<{ user_id: string }>();
  if (!data) return { message: EXPIRED };

  const { data: updated, error } = await admin.auth.admin.updateUserById(data.user_id, {
    password: parsed.data.password,
    email_confirm: true, // opening the link proves the mailbox
  });
  if (error || !updated.user.email) return { message: GENERIC_ERROR };

  await endAllSessions(updated.user.email, parsed.data.password);
  await admin.rpc("mark_email_verified", { p_user: data.user_id });
  await admin.rpc("audit_event", { p_actor: data.user_id, p_action: "password_reset", p_target: data.user_id, p_ip: await clientIp() });
  redirect("/login?reset=1");
}

/** Signs the user out everywhere (§5.2: a reset ends old sessions). */
async function endAllSessions(email: string, password: string) {
  const temp = createStatelessClient();
  const { error } = await temp.auth.signInWithPassword({ email, password });
  if (!error) await temp.auth.signOut({ scope: "global" });
}
