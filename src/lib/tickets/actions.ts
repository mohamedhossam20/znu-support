"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { errorMessage, type ActionState } from "@/lib/errors";
import { PRIORITIES, type DuplicateIssue } from "./types";

const read = (formData: FormData, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));

function firstIssue(e: z.ZodError, values: Record<string, string>): ActionState {
  const i = e.issues[0];
  return { fieldErrors: { [String(i.path[0] ?? "form")]: i.message }, values };
}

const refreshTickets = () => {
  revalidatePath("/track");
  revalidatePath("/admin/tickets", "layout");
};

// ---------------------------------------------------------------------------
// Create (Planning §8)
// ---------------------------------------------------------------------------

export type CreateTicketState = ActionState & {
  ticketNumber?: string | null;
  duplicates?: DuplicateIssue[];
};

const createSchema = z.object({
  locationId: z.uuid("اختر مكان العطل: المبنى ثم الدور ثم الموقع"),
  categoryIds: z.array(z.uuid()).min(1, "اختر نوع عطل واحد على الأقل"),
  description: z.string().trim().max(2000, "الوصف 2000 حرف بحد أقصى"),
  reporterUsername: z.string().trim().toLowerCase(),
});

export async function createTicketAction(_prev: CreateTicketState, formData: FormData): Promise<CreateTicketState> {
  const user = await requireRole("reporter", "super_admin");
  const values = {
    ...read(formData, ["locationId", "description", "reporterUsername"]),
    categoryIds: formData.getAll("categoryIds").map(String).join(","),
  };
  const parsed = createSchema.safeParse({
    ...values,
    categoryIds: formData.getAll("categoryIds").map(String),
  });
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();

  // The admin reports on behalf of a reporter (OPN-03), chosen by username.
  let reporterId: string | null = null;
  if (user.role === "super_admin") {
    if (!v.reporterUsername) {
      return { fieldErrors: { reporterUsername: "اختر صاحب البلاغ" }, values };
    }
    const { data: reporter } = await supabase
      .from("profiles")
      .select("id")
      .eq("username", v.reporterUsername)
      .eq("role", "reporter")
      .eq("is_active", true)
      .maybeSingle();
    if (!reporter) {
      return { fieldErrors: { reporterUsername: "لا يوجد مقدم بلاغ نشط بهذا الاسم" }, values };
    }
    reporterId = reporter.id;
  }

  const { data, error } = await supabase.rpc("create_ticket", {
    p_location_id: v.locationId,
    p_category_ids: v.categoryIds,
    p_description: v.description || null,
    p_reporter_id: reporterId,
  });
  if (error) return { message: errorMessage(error), values };

  const result = data as { ticket_number: string | null; duplicates: DuplicateIssue[] };
  refreshTickets();
  return { ok: true, ticketNumber: result.ticket_number, duplicates: result.duplicates };
}

// ---------------------------------------------------------------------------
// Changes before work starts (reporter) or any time (admin)
// ---------------------------------------------------------------------------

const ticketId = z.uuid();

export async function updateDescriptionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("reporter", "super_admin");
  const values = read(formData, ["ticketId", "description"]);
  const parsed = z
    .object({ ticketId, description: z.string().trim().max(2000, "الوصف 2000 حرف بحد أقصى") })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_ticket_description", {
    p_ticket_id: parsed.data.ticketId,
    p_description: parsed.data.description || null,
  });
  if (error) return { message: errorMessage(error), values };
  refreshTickets();
  return { ok: true, message: "تم حفظ الوصف." };
}

export async function addClarificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("reporter", "super_admin");
  const values = read(formData, ["ticketId", "body"]);
  const parsed = z
    .object({ ticketId, body: z.string().trim().min(1, "اكتب التوضيح").max(1000, "التوضيح 1000 حرف بحد أقصى") })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_ticket_clarification", {
    p_ticket_id: parsed.data.ticketId,
    p_body: parsed.data.body,
  });
  if (error) return { message: errorMessage(error), values };
  refreshTickets();
  return { ok: true, message: "تم إرسال التوضيح." };
}

const reason = z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)").max(500, "السبب 500 حرف بحد أقصى");

export async function cancelTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("reporter", "super_admin");
  const values = read(formData, ["ticketId", "reason"]);
  const parsed = z.object({ ticketId, reason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_ticket", {
    p_ticket_id: parsed.data.ticketId,
    p_reason: parsed.data.reason,
  });
  if (error) return { message: errorMessage(error), values };
  refreshTickets();
  return { ok: true, message: "تم إلغاء البلاغ." };
}

export async function setPriorityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["ticketId", "priority", "reason"]);
  const parsed = z.object({ ticketId, priority: z.enum(PRIORITIES, "اختر الأولوية"), reason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_ticket_priority", {
    p_ticket_id: parsed.data.ticketId,
    p_priority: parsed.data.priority,
    p_reason: parsed.data.reason,
  });
  if (error) return { message: errorMessage(error), values };
  refreshTickets();
  return { ok: true, message: "تم تغيير الأولوية." };
}
