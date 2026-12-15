"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, createStatelessClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/auth/dal";
import { passwordSchema } from "@/lib/auth/password";
import { clientIp } from "@/lib/request";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";

const firstIssue = (e: z.ZodError) => {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message } };
};

export async function setThemeAction(theme: "light" | "dark") {
  await requireUser();
  const supabase = await createClient();
  await supabase.rpc("set_my_theme", { p_theme: theme });
  (await cookies()).set("znu-theme", theme, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
}

const nameSchema = z.object({ fullName: z.string().trim().min(3, "الاسم 3 أحرف على الأقل").max(120) });

export async function updateNameAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const parsed = nameSchema.safeParse({ fullName: formData.get("fullName") });
  if (!parsed.success) return firstIssue(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_name", { p_full_name: parsed.data.fullName });
  if (error) return { message: errorMessage(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "تم حفظ الاسم." };
}

const changePasswordSchema = z
  .object({ current: z.string().min(1, "أدخل كلمة المرور الحالية"), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "كلمتا المرور غير متطابقتين" })
  .refine((v) => v.password !== v.current, { path: ["password"], message: "اختر كلمة مرور مختلفة عن الحالية" });

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = changePasswordSchema.safeParse({
    current: formData.get("current"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return firstIssue(parsed.error);

  // Check the current password without touching this browser's session.
  const temp = createStatelessClient();
  const { error: wrong } = await temp.auth.signInWithPassword({ email: user.email, password: parsed.data.current });
  if (wrong) return { fieldErrors: { current: "كلمة المرور الحالية غير صحيحة" } };
  await temp.auth.signOut({ scope: "local" });

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { message: GENERIC_ERROR };
  // §5.2: changing the password ends the other sessions; this one stays.
  await supabase.auth.signOut({ scope: "others" });
  await createAdminClient().rpc("audit_event", {
    p_actor: user.id,
    p_action: "password_changed",
    p_target: user.id,
    p_ip: await clientIp(),
  });
  return { ok: true, message: "تم تغيير كلمة المرور، وتم تسجيل خروجك من الأجهزة الأخرى." };
}

const emailSchema = z.object({ email: z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254) });

export async function changeEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = emailSchema.safeParse({ email: String(formData.get("email") ?? "").trim().toLowerCase() });
  if (!parsed.success) return firstIssue(parsed.error);
  if (parsed.data.email === user.email.toLowerCase()) return { fieldErrors: { email: "هذا هو بريدك الحالي" } };

  const admin = createAdminClient();
  const { data: taken } = await admin.rpc("find_profile_by_email", { p_email: parsed.data.email }).maybeSingle();
  if (taken) return { fieldErrors: { email: errorMessage({ message: "email_taken" }) } };

  const { error } = await admin.auth.admin.updateUserById(user.id, { email: parsed.data.email, email_confirm: true });
  if (error) {
    return error.code === "email_exists"
      ? { fieldErrors: { email: errorMessage({ message: "email_taken" }) } }
      : { message: GENERIC_ERROR };
  }
  const { error: dbError } = await admin.rpc("apply_email_change", { p_user: user.id, p_new_email: parsed.data.email });
  if (dbError) {
    // Keep the two copies the same: sign-in looks the address up in ours.
    await admin.auth.admin.updateUserById(user.id, { email: user.email, email_confirm: true });
    return { message: GENERIC_ERROR };
  }
  revalidatePath("/account");
  return { ok: true, message: "تم تغيير البريد." };
}
