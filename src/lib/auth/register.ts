"use server";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/request";
import { passwordSchema } from "@/lib/auth/password";
import { sendAuthLink } from "@/lib/auth/links";
import { EGYPT_MOBILE, normalizePhone } from "@/lib/auth/phone";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";

const schema = z
  .object({
    fullName: z.string().trim().min(3, "الاسم 3 أحرف على الأقل").max(120, "الاسم طويل جدًا"),
    email: z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254),
    username: z
      .string()
      .regex(/^[a-z][a-z0-9.]{2,29}$/, "اسم المستخدم من 3 إلى 30 حرفًا: حروف إنجليزية صغيرة وأرقام ونقطة، ويبدأ بحرف"),
    phone: z.string().regex(EGYPT_MOBILE, "أدخل رقم موبايل مصري صحيح (11 رقمًا يبدأ بـ 01)"),
    orgUnitId: z.uuid("اختر الكلية أو الإدارة من القائمة"),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "كلمتا المرور غير متطابقتين" });

export type RegisterState = ActionState & { done?: { username: string; email: string; emailSent: boolean } };

const FIELD_OF: Record<string, string> = { username_taken: "username", email_taken: "email", invalid_org_unit: "orgUnitId" };

/**
 * Self sign-up for reporters (REG-01..03). Same order as an account the admin creates: the Auth
 * user first (unconfirmed), then the profile through the database, which checks again that
 * sign-up is open and within the per-address limit. Nothing works until the email is verified.
 */
export async function registerAction(_prev: RegisterState, formData: FormData): Promise<RegisterState> {
  const values = Object.fromEntries(
    ["fullName", "email", "username", "phone", "orgUnitId"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
  const parsed = schema.safeParse({
    ...values,
    email: values.email.trim().toLowerCase(),
    username: values.username.trim().toLowerCase(),
    phone: normalizePhone(values.phone),
    password: String(formData.get("password") ?? ""),
    confirm: String(formData.get("confirm") ?? ""),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { fieldErrors: { [String(issue.path[0] ?? "form")]: issue.message }, values };
  }
  const input = parsed.data;
  const ip = await clientIp();
  const admin = createAdminClient();

  const refuse = (code: string): RegisterState =>
    FIELD_OF[code]
      ? { fieldErrors: { [FIELD_OF[code]]: errorMessage({ message: code }) }, values }
      : { message: errorMessage({ message: code }), values };

  const { data: status, error: checkError } = await admin.rpc("self_signup_precheck", {
    p_username: input.username,
    p_email: input.email,
    p_ip: ip,
  });
  if (checkError || typeof status !== "string") return { message: GENERIC_ERROR, values };
  if (status !== "ok") return refuse(status);

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: false,
  });
  if (authError || !created.user) {
    if (authError?.code === "email_exists") return refuse("email_taken");
    if (authError?.code === "weak_password") return { fieldErrors: { password: "كلمة المرور ضعيفة. اختر كلمة أقوى." }, values };
    return { message: GENERIC_ERROR, values };
  }

  const { error } = await admin.rpc("self_signup_create_profile", {
    p_id: created.user.id,
    p_username: input.username,
    p_full_name: input.fullName,
    p_email: input.email,
    p_phone: input.phone,
    p_org_unit_id: input.orgUnitId,
    p_ip: ip,
  });
  if (error) {
    // No profile was written: remove the half-created Auth user.
    await admin.auth.admin.deleteUser(created.user.id);
    return refuse(error.message);
  }

  let emailSent = true;
  try {
    await sendAuthLink("verify_email", created.user.id, input.email);
  } catch (e) {
    emailSent = false;
    console.error("register: verification link not sent", e instanceof Error ? e.message : "unknown");
  }
  return { ok: true, done: { username: input.username, email: input.email, emailSent } };
}
