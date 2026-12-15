"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, type ActionState } from "@/lib/errors";

const read = (formData: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));

function firstIssue(e: z.ZodError, values: Record<string, string>): ActionState {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message }, values };
}

// ---------------------------------------------------------------------------
// Issue categories (§18.1): added, renamed, reordered and switched off; never deleted.
// ---------------------------------------------------------------------------
const category = z.object({
  id: z.union([z.uuid(), z.literal("")]),
  name: z.string().trim().min(2, "اسم النوع حرفان على الأقل").max(100, "اسم النوع 100 حرف بحد أقصى"),
  sortOrder: z.coerce.number().int("الترتيب رقم صحيح").min(0, "الترتيب من 0 إلى 999").max(999, "الترتيب من 0 إلى 999"),
  isActive: z.enum(["on", ""]),
});

export async function saveCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["id", "name", "sortOrder", "isActive"]);
  const parsed = category.safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_category", {
    p_id: v.id || null,
    p_name: v.name,
    p_is_active: v.isActive === "on",
    p_sort_order: v.sortOrder,
  });
  if (error) return { message: errorMessage(error), values };
  revalidatePath("/admin/settings/categories");
  revalidatePath("/new-ticket");
  return { ok: true, message: v.id ? "تم حفظ التعديل." : "تمت إضافة نوع العطل." };
}

// ---------------------------------------------------------------------------
// Maintenance mode (§19)
// ---------------------------------------------------------------------------
export async function setMaintenanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["on", "message"]);
  const parsed = z
    .object({ on: z.enum(["1", "0"]), message: z.string().trim().max(500, "الرسالة 500 حرف بحد أقصى") })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const on = parsed.data.on === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_maintenance", { p_on: on, p_message: parsed.data.message });
  if (error) return { message: errorMessage(error), values };
  revalidatePath("/", "layout");
  return { ok: true, message: on ? "تم تشغيل وضع الصيانة." : "تم إيقاف وضع الصيانة." };
}

// ---------------------------------------------------------------------------
// Self sign-up for reporters (REG-03)
// ---------------------------------------------------------------------------
export async function setSelfSignupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const open = formData.get("open") === "1";
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_self_signup", { p_open: open });
  if (error) return { message: errorMessage(error) };
  revalidatePath("/admin/settings/signup");
  return { ok: true, message: open ? "تم فتح صفحة التسجيل." : "تم قفل صفحة التسجيل." };
}

// ---------------------------------------------------------------------------
// Whom to contact for a forgotten password (USR-02)
// ---------------------------------------------------------------------------
export async function setSupportContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["name", "phone"]);
  const parsed = z
    .object({
      name: z.string().trim().min(3, "الاسم 3 أحرف على الأقل").max(120, "الاسم طويل جدًا"),
      phone: z.string().regex(/^\+?[0-9]{3,15}$/, "رقم الهاتف أرقام فقط (3–15 رقمًا)"),
    })
    .safeParse({ name: values.name, phone: values.phone.replace(/[\s-]/g, "") });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { fieldErrors: { [String(issue.path[0])]: issue.message }, values };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_support_contact", { p_name: parsed.data.name, p_phone: parsed.data.phone });
  if (error) return { message: errorMessage(error), values };
  revalidatePath("/admin/settings/contact");
  return { ok: true, message: "تم حفظ رقم التواصل." };
}

// ---------------------------------------------------------------------------
// Version history (§18.3, OPN-11)
// ---------------------------------------------------------------------------
export async function addReleaseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["version", "releasedAt", "changes", "notes"]);
  const parsed = z
    .object({
      version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, "رقم الإصدار بالشكل 1.2.3"),
      releasedAt: z.iso.date("اختر تاريخ الإصدار"),
      changes: z.string().trim().min(3, "اكتب التغييرات (3 أحرف على الأقل)").max(4000, "التغييرات 4000 حرف بحد أقصى"),
      notes: z.string().trim().max(4000, "الملاحظات 4000 حرف بحد أقصى"),
    })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_add_release", {
    p_version: v.version,
    p_released_at: v.releasedAt,
    p_changes: v.changes,
    p_notes: v.notes || null,
  });
  if (error) return { message: errorMessage(error), values };
  revalidatePath("/admin/settings/versions");
  return { ok: true, message: `تم تسجيل الإصدار ${v.version}.` };
}
