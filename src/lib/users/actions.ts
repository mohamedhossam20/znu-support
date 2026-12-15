"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generatePassword } from "@/lib/auth/password";
import { usernameBase } from "@/lib/auth/username";
import { sendAuthLink } from "@/lib/auth/links";
import { manageableRoles, ROLES } from "@/lib/roles";
import { errorMessage, GENERIC_ERROR, type ActionState } from "@/lib/errors";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const profileFields = {
  fullName: z.string().trim().min(3, "الاسم 3 أحرف على الأقل").max(120, "الاسم طويل جدًا"),
  phone: z
    .string()
    .trim()
    .regex(/^(\+?[0-9]{7,15})?$/, "رقم الهاتف أرقام فقط (7–15 رقمًا)")
    .transform((v) => v || null),
  role: z.enum(ROLES, "اختر الدور"),
  orgUnitId: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.uuid("اختر الكلية أو الإدارة").nullable()),
  department: optionalText(200),
};

const requireOrgForReporter = <T extends { role: string; orgUnitId: string | null }>(v: T) =>
  v.role !== "reporter" || v.orgUnitId !== null;
const ORG_REQUIRED = { path: ["orgUnitId"], message: "الكلية أو الإدارة إلزامية لمقدم البلاغ" };

const createSchema = z
  .object({ ...profileFields, email: z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254) })
  .refine(requireOrgForReporter, ORG_REQUIRED);

const updateSchema = z.object({ ...profileFields, id: z.uuid() }).refine(requireOrgForReporter, ORG_REQUIRED);

function readForm(formData: FormData) {
  return Object.fromEntries(
    ["id", "fullName", "email", "phone", "role", "orgUnitId", "department"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
}

const fieldError = (e: z.ZodError, values: Record<string, string>): ActionState => {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message }, values };
};

const refresh = () => {
  revalidatePath("/admin/users");
  revalidatePath("/engineer/users");
};

export type CreateUserState = ActionState & {
  credentials?: { username: string; password: string; email: string; emailSent: boolean };
};

/**
 * Creates the Auth user (Admin API), then the profile through the database
 * function, which checks the caller's role again. Credentials are returned once (§5.6).
 */
export async function createUserAction(_prev: CreateUserState, formData: FormData): Promise<CreateUserState> {
  const actor = await requireRole("super_admin", "engineer");
  const values = readForm(formData);
  const parsed = createSchema.safeParse({ ...values, email: values.email.trim().toLowerCase() });
  if (!parsed.success) return fieldError(parsed.error, values);
  const input = parsed.data;
  if (!manageableRoles(actor.role).includes(input.role)) return { message: errorMessage({ message: "not_authorized" }) };

  const admin = createAdminClient();
  const { data: existing } = await admin.rpc("find_profile_by_email", { p_email: input.email }).maybeSingle();
  if (existing) return { fieldErrors: { email: errorMessage({ message: "email_taken" }) }, values };

  const password = generatePassword();
  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: input.email,
    password,
    email_confirm: false,
  });
  if (authError || !created.user) {
    return authError?.code === "email_exists"
      ? { fieldErrors: { email: errorMessage({ message: "email_taken" }) }, values }
      : { message: GENERIC_ERROR, values };
  }

  const supabase = await createClient();
  const { data: username, error } = await supabase.rpc("admin_create_profile", {
    p_id: created.user.id,
    p_username_base: usernameBase(input.fullName),
    p_full_name: input.fullName,
    p_email: input.email,
    p_phone: input.phone,
    p_role: input.role,
    p_org_unit_id: input.orgUnitId,
    p_department: input.department,
  });
  if (error || typeof username !== "string") {
    // No profile was written: remove the half-created Auth user.
    await admin.auth.admin.deleteUser(created.user.id);
    return { message: errorMessage(error), values };
  }

  let emailSent = true;
  try {
    await sendAuthLink("verify_email", created.user.id, input.email);
  } catch {
    emailSent = false;
  }

  refresh();
  return { ok: true, credentials: { username, password, email: input.email, emailSent } };
}

export async function updateUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = readForm(formData);
  const parsed = updateSchema.safeParse(values);
  if (!parsed.success) return fieldError(parsed.error, values);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_profile", {
    p_target: v.id,
    p_full_name: v.fullName,
    p_phone: v.phone,
    p_role: v.role,
    p_org_unit_id: v.orgUnitId,
    p_department: v.department,
  });
  if (error) return { message: errorMessage(error), values };
  refresh();
  return { ok: true, message: "تم حفظ التعديلات." };
}

const idSchema = z.uuid();

const correctEmailSchema = z.object({ id: idSchema, email: z.email("أدخل بريدًا إلكترونيًا صحيحًا").max(254) });

/**
 * USR-01: fixes a mistyped email on an account that is not verified yet. The database checks the
 * caller and stops the links sent to the wrong address; then Auth follows, and a new link goes out.
 */
export async function correctEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actor = await requireRole("super_admin", "engineer");
  const values = readForm(formData);
  const parsed = correctEmailSchema.safeParse({ id: values.id, email: values.email.trim().toLowerCase() });
  if (!parsed.success) return fieldError(parsed.error, values);
  const { id, email } = parsed.data;

  const supabase = await createClient();
  const { data: target } = await supabase.from("profiles").select("email, is_active").eq("id", id).maybeSingle();
  if (!target) return { message: errorMessage({ message: "not_found" }), values };
  if (!target.is_active) return { message: "الحساب معطّل. فعّله أولًا.", values };
  if (target.email.toLowerCase() === email) return { fieldErrors: { email: "هذا هو البريد المسجّل حاليًا" }, values };

  const { error } = await supabase.rpc("admin_correct_email", { p_target: id, p_email: email });
  if (error) {
    return error.message === "email_taken"
      ? { fieldErrors: { email: errorMessage(error) }, values }
      : { message: errorMessage(error), values };
  }

  const admin = createAdminClient();
  const { error: authError } = await admin.auth.admin.updateUserById(id, { email });
  if (authError) {
    // Sign-in still uses the old address: put our copy back so the two stay the same.
    const { error: undoError } = await supabase.rpc("admin_correct_email", { p_target: id, p_email: target.email });
    if (undoError) console.error("correct-email: profile not restored", undoError.message);
    return authError.code === "email_exists"
      ? { fieldErrors: { email: errorMessage({ message: "email_taken" }) }, values }
      : { message: GENERIC_ERROR, values };
  }

  refresh();
  try {
    await sendAuthLink("verify_email", id, email);
  } catch (e) {
    console.error("correct-email: link not sent", e instanceof Error ? e.message : "unknown");
    return { ok: true, message: "تم تصحيح البريد، لكن تعذّر إرسال رابط التحقق. أعد إرساله من زر «رابط التحقق»." };
  }
  await admin.rpc("audit_event", { p_actor: actor.id, p_action: "verification_link_sent", p_target: id });
  return { ok: true, message: `تم تصحيح البريد، وأُرسل رابط تحقق جديد إلى ${email} (صالح 24 ساعة).` };
}

export async function setActiveAction(id: string, active: boolean): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_active", { p_target: id, p_active: active });
  if (error) return { message: errorMessage(error) };

  // Block (or allow) sign-in and token refresh at the Auth level too.
  // The app already refuses a disabled account on the next request (DAL + RLS).
  const { error: banError } = await createAdminClient().auth.admin.updateUserById(id, {
    ban_duration: active ? "none" : "876000h",
  });
  if (banError) console.error("set-active: auth ban not updated", banError.message);

  refresh();
  return { ok: true, message: active ? "تم تفعيل الحساب." : "تم تعطيل الحساب، ولن يستطيع صاحبه الدخول." };
}

export async function unlockAction(id: string): Promise<ActionState> {
  await requireRole("super_admin");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_unlock", { p_target: id });
  if (error) return { message: errorMessage(error) };
  refresh();
  return { ok: true, message: "تم فك قفل الحساب." };
}

/** OPN-04: the admin never sees or sets a password; a reset link goes to the user's email. */
export async function sendUserLinkAction(id: string, kind: "reset_password" | "verify_email"): Promise<ActionState> {
  const actor = await requireRole("super_admin", "engineer");
  if (!idSchema.safeParse(id).success) return { message: GENERIC_ERROR };

  const supabase = await createClient();
  const { error } = await supabase.rpc("assert_can_manage_user", { p_target: id });
  if (error) return { message: errorMessage(error) };

  const { data: target } = await supabase
    .from("profiles")
    .select("email, is_active, email_verified_at")
    .eq("id", id)
    .single();
  if (!target?.is_active) return { message: "الحساب معطّل. فعّله أولًا." };
  if (kind === "verify_email" && target.email_verified_at) return { message: "البريد مؤكد بالفعل." };

  try {
    const result = await sendAuthLink(kind, id, target.email);
    if (result === "throttled") return { message: "تم إرسال رابط منذ أقل من دقيقة. انتظر قليلًا." };
  } catch {
    return { message: "تعذّر إرسال البريد الآن. حاول مرة أخرى بعد قليل." };
  }
  await createAdminClient().rpc("audit_event", {
    p_actor: actor.id,
    p_action: kind === "reset_password" ? "password_reset_link_sent" : "verification_link_sent",
    p_target: id,
  });
  return {
    ok: true,
    message: kind === "reset_password" ? "تم إرسال رابط تعيين كلمة المرور (صالح 15 دقيقة)." : "تم إرسال رابط التحقق (صالح 24 ساعة).",
  };
}
