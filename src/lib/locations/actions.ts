"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { GENERIC_ERROR, errorMessage, type ActionState } from "@/lib/errors";
import { BUILDING_TYPES, LOCATION_TYPES, parseLocationLines } from "./types";

const refresh = () => {
  revalidatePath("/admin/locations");
  revalidatePath("/engineer/locations");
};

const optionalUuid = z
  .string()
  .trim()
  .transform((v) => v || null)
  .pipe(z.uuid().nullable());

function firstIssue(e: z.ZodError, values: Record<string, string>): ActionState {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message }, values };
}

function read(formData: FormData, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));
}

// ---------------------------------------------------------------------------

const buildingSchema = z.object({
  id: optionalUuid,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "الكود من 2 إلى 10 حروف إنجليزية أو أرقام، ويبدأ بحرف (مثل ENG)"),
  name: z.string().trim().min(2, "الاسم حرفان على الأقل").max(200),
  type: z.enum(BUILDING_TYPES, "اختر نوع المبنى"),
  orgUnitId: optionalUuid,
  isActive: z.boolean(),
});

export async function saveBuildingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = read(formData, ["id", "code", "name", "type", "orgUnitId"]);
  // On edit the code is fixed (it is printed on the labels); send any valid value.
  const parsed = buildingSchema.safeParse({
    ...values,
    code: values.id ? "AA" : values.code,
    isActive: formData.get("isActive") === "on",
  });
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_building", {
    p_id: v.id,
    p_code: v.code,
    p_name: v.name,
    p_type: v.type,
    p_org_unit_id: v.orgUnitId,
    p_is_active: v.isActive,
  });
  if (error) {
    if (error.code === "23505") {
      const field = error.message.includes("code") ? "code" : "name";
      return { fieldErrors: { [field]: field === "code" ? "الكود مستخدم لمبنى آخر" : "الاسم مستخدم لمبنى آخر" }, values };
    }
    return { message: errorMessage(error), values };
  }
  refresh();
  return { ok: true, message: "تم حفظ المبنى." };
}

/** LOC-01: for good. The database checks the caller and open tickets; old tickets keep the names. */
export async function deleteBuildingAction(id: string): Promise<ActionState> {
  await requireRole("super_admin");
  if (!z.uuid().safeParse(id).success) return { message: GENERIC_ERROR };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_building", { p_id: id });
  if (error) return { message: errorMessage(error) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------

const floorSchema = z.object({
  id: optionalUuid,
  buildingId: z.uuid(),
  name: z.string().trim().min(1, "اكتب اسم الدور").max(100),
  level: z.coerce.number().int("رقم صحيح").min(-10).max(200),
  isActive: z.boolean(),
});

export async function saveFloorAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = read(formData, ["id", "buildingId", "name", "level"]);
  const parsed = floorSchema.safeParse({ ...values, isActive: formData.get("isActive") === "on" });
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_floor", {
    p_id: v.id,
    p_building_id: v.buildingId,
    p_name: v.name,
    p_level: v.level,
    p_is_active: v.isActive,
  });
  if (error) {
    return error.code === "23505"
      ? { fieldErrors: { name: "يوجد دور بنفس الاسم في هذا المبنى" }, values }
      : { message: errorMessage(error), values };
  }
  refresh();
  return { ok: true, message: "تم حفظ الدور." };
}

// ---------------------------------------------------------------------------

const createSchema = z.object({
  floorId: z.uuid("اختر الدور"),
  type: z.enum(LOCATION_TYPES, "اختر نوع الموقع"),
  lines: z.string().trim().min(1, "اكتب اسم موقع واحد على الأقل"),
});

export type CreateLocationsState = ActionState & { created?: string[] };

export async function createLocationsAction(_prev: CreateLocationsState, formData: FormData): Promise<CreateLocationsState> {
  await requireRole("super_admin", "engineer");
  const values = read(formData, ["floorId", "type", "lines"]);
  const parsed = createSchema.safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const items = parseLocationLines(parsed.data.lines);
  if (items.length > 200) return { fieldErrors: { lines: "200 موقع بحد أقصى في المرة" }, values };
  const badLine = items.find((i) => !i.name);
  if (badLine) return { fieldErrors: { lines: "كل سطر لازم يبدأ باسم الموقع" }, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_locations", {
    p_floor_id: parsed.data.floorId,
    p_type: parsed.data.type,
    p_items: items,
  });
  if (error) {
    const detail = error.details ? ` (${error.details})` : "";
    return error.message === "code_taken" || error.message === "invalid_code"
      ? { fieldErrors: { lines: errorMessage(error) + detail }, values }
      : { message: errorMessage(error), values };
  }
  refresh();
  const created = (data ?? []).map((r: { code: string }) => r.code);
  return { ok: true, message: `تمت إضافة ${created.length} موقع.`, created };
}

// ---------------------------------------------------------------------------

const updateSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "اكتب اسم الموقع").max(200),
  type: z.enum(LOCATION_TYPES, "اختر نوع الموقع"),
  floorId: z.uuid("اختر الدور"),
  workstationUserId: optionalUuid,
  isActive: z.boolean(),
});

export async function updateLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = read(formData, ["id", "name", "type", "floorId", "workstationUserId"]);
  const parsed = updateSchema.safeParse({ ...values, isActive: formData.get("isActive") === "on" });
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_location", {
    p_id: v.id,
    p_name: v.name,
    p_type: v.type,
    p_floor_id: v.floorId,
    p_workstation_user_id: v.type === "workstation" ? v.workstationUserId : null,
    p_is_active: v.isActive,
  });
  if (error) return { message: errorMessage(error), values };
  refresh();
  return { ok: true, message: "تم حفظ الموقع." };
}
