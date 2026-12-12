"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, type ActionState } from "@/lib/errors";

const schema = z.object({
  id: z
    .string()
    .transform((v) => v || null)
    .pipe(z.uuid().nullable()),
  name: z.string().trim().min(2, "الاسم حرفان على الأقل").max(200),
  type: z.enum(["college", "administration"], "اختر النوع"),
  isActive: z.boolean(),
});

export async function saveOrgUnitAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const parsed = schema.safeParse({
    id: String(formData.get("id") ?? ""),
    name: formData.get("name"),
    type: formData.get("type"),
    isActive: formData.get("isActive") === "on",
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { fieldErrors: { [String(i.path[0])]: i.message } };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_save_org_unit", {
    p_id: parsed.data.id,
    p_name: parsed.data.name,
    p_type: parsed.data.type,
    p_is_active: parsed.data.isActive,
  });
  if (error) {
    return error.code === "23505" ? { fieldErrors: { name: "الاسم موجود بالفعل" } } : { message: errorMessage(error) };
  }
  revalidatePath("/admin/org-units");
  return { ok: true, message: "تم الحفظ." };
}
