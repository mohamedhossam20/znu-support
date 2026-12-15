"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/request";
import { GENERIC_ERROR, type ActionState } from "@/lib/errors";

const INVALID_LOGIN = "اسم المستخدم أو كلمة المرور غير صحيحة.";
const LOCKED = "تم إيقاف محاولات الدخول مؤقتًا. حاول مرة أخرى بعد 15 دقيقة.";

/** Only same-site relative paths, to avoid open redirects. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return /^\/(?!\/)[\w\-/]*$/.test(next) ? next : "/";
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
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
  if (error) return fail();

  await admin.rpc("record_login_attempt", { p_username: username, p_ip: ip, p_succeeded: true });
  redirect(safeNext(formData.get("next")));
}

export async function logoutAction() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) await supabase.rpc("record_logout", { p_ip: await clientIp() });
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
