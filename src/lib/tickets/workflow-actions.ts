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

const refresh = () => {
  revalidatePath("/technician", "layout");
  revalidatePath("/admin/tickets", "layout");
  revalidatePath("/engineer", "layout");
  revalidatePath("/track");
};

const id = z.uuid();
const reason = z.string().trim().min(3, "اكتب السبب (3 أحرف على الأقل)").max(500, "السبب 500 حرف بحد أقصى");
const optionalReason = z.string().trim().max(500, "السبب 500 حرف بحد أقصى");

async function rpc(fn: string, args: Record<string, unknown>, values: Record<string, string>, ok: string): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { message: errorMessage(error), values };
  refresh();
  return { ok: true, message: ok };
}

// ---------------------------------------------------------------------------
// Technician (Planning §10)
// ---------------------------------------------------------------------------

const NEXT_STEPS = ["accepted", "on_the_way", "started", "closed", "eng_on_the_way", "eng_started"] as const;

export async function advanceTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("technician", "engineer");
  const values = read(formData, ["ticketId", "to"]);
  const parsed = z.object({ ticketId: id, to: z.enum(NEXT_STEPS) }).safeParse(values);
  if (!parsed.success) return { message: "خطوة غير صحيحة.", values };
  return rpc("advance_ticket", { p_ticket_id: parsed.data.ticketId, p_to: parsed.data.to }, values, "تم تحديث حالة البلاغ.");
}

export async function requestTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("technician");
  const values = read(formData, ["ticketId", "reason"]);
  const parsed = z.object({ ticketId: id, reason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc("request_transfer", { p_ticket_id: parsed.data.ticketId, p_reason: parsed.data.reason }, values, "تم إرسال طلب النقل للمشرف العام.");
}

export async function addNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("technician", "engineer", "super_admin");
  const values = read(formData, ["ticketId", "body"]);
  const parsed = z
    .object({ ticketId: id, body: z.string().trim().min(1, "اكتب الملاحظة").max(2000, "الملاحظة 2000 حرف بحد أقصى") })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc("add_internal_note", { p_ticket_id: parsed.data.ticketId, p_body: parsed.data.body }, values, "تمت إضافة الملاحظة.");
}

/** Planning §12.1: after "started", with the reason, the steps tried and what happened. */
export async function escalateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("technician");
  const values = read(formData, ["ticketId", "reason", "steps", "results"]);
  const text = (label: string, max: number) =>
    z.string().trim().min(3, `اكتب ${label} (3 أحرف على الأقل)`).max(max, `${label} ${max} حرف بحد أقصى`);
  const parsed = z
    .object({ ticketId: id, reason: text("سبب التصعيد", 1000), steps: text("الخطوات التي جربتها", 2000), results: text("النتيجة", 2000) })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  return rpc(
    "escalate_ticket",
    { p_ticket_id: v.ticketId, p_reason: v.reason, p_steps: v.steps, p_results: v.results },
    values,
    "تم تصعيد البلاغ للمهندسين.",
  );
}

// ---------------------------------------------------------------------------
// Engineers (Planning §12.2–§12.5)
// ---------------------------------------------------------------------------

export async function claimEscalationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("engineer");
  const values = read(formData, ["ticketId"]);
  if (!id.safeParse(values.ticketId).success) return { message: "بلاغ غير صحيح." };
  return rpc("claim_escalation", { p_ticket_id: values.ticketId }, values, "أصبحت المسؤول عن هذا البلاغ.");
}

export async function requestHelperAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("engineer");
  const values = read(formData, ["ticketId", "helperId"]);
  const parsed = z.object({ ticketId: id, helperId: z.uuid("اختر المهندس") }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc("request_helper", { p_ticket_id: parsed.data.ticketId, p_helper_id: parsed.data.helperId }, values, "تم إرسال طلب المساعدة.");
}

export async function respondHelperAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("engineer");
  const values = read(formData, ["requestId", "answer"]);
  if (!id.safeParse(values.requestId).success) return { message: "طلب غير صحيح." };
  const accept = values.answer === "accept";
  return rpc("respond_helper", { p_request_id: values.requestId, p_accept: accept }, values, accept ? "قبلت طلب المساعدة." : "تم رفض الطلب.");
}

export async function cancelHelperAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("engineer");
  const values = read(formData, ["requestId", "reason"]);
  const parsed = z.object({ requestId: id, reason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc("cancel_helper", { p_request_id: parsed.data.requestId, p_reason: parsed.data.reason }, values, "انتهت مشاركة المهندس المساعد.");
}

// ---------------------------------------------------------------------------
// Admin and engineer (Planning §11.4–§11.6, IMP-02)
// ---------------------------------------------------------------------------

export async function assignTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin", "engineer");
  const values = read(formData, ["ticketId", "technicianId", "reason"]);
  const parsed = z
    .object({ ticketId: id, technicianId: z.uuid("اختر الفني"), reason: optionalReason })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc(
    "assign_ticket",
    { p_ticket_id: parsed.data.ticketId, p_technician_id: parsed.data.technicianId, p_reason: parsed.data.reason || null },
    values,
    "تم إسناد البلاغ.",
  );
}

export async function decideTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["requestId", "decision", "technicianId", "reason"]);
  const approve = values.decision === "approve";
  const schema = approve
    ? z.object({ requestId: id, technicianId: z.uuid("اختر الفني الجديد"), reason: optionalReason })
    : z.object({ requestId: id, technicianId: z.string(), reason });
  const parsed = schema.safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc(
    "decide_transfer",
    {
      p_request_id: parsed.data.requestId,
      p_approve: approve,
      p_technician_id: approve ? parsed.data.technicianId : null,
      p_reason: parsed.data.reason || null,
    },
    values,
    approve ? "تمت الموافقة على النقل." : "تم رفض طلب النقل.",
  );
}

/** Planning §12.3, §12.6: assign a waiting escalation, or move an accepted one with a reason. */
export async function assignEngineerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["ticketId", "engineerId", "reason"]);
  const parsed = z.object({ ticketId: id, engineerId: z.uuid("اختر المهندس"), reason: optionalReason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc(
    "admin_assign_engineer",
    { p_ticket_id: parsed.data.ticketId, p_engineer_id: parsed.data.engineerId, p_reason: parsed.data.reason || null },
    values,
    "تم إسناد البلاغ للمهندس.",
  );
}

export async function reopenTicketAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["ticketId", "reason"]);
  const parsed = z.object({ ticketId: id, reason }).safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  return rpc("reopen_ticket", { p_ticket_id: parsed.data.ticketId, p_reason: parsed.data.reason }, values, "تمت إعادة فتح البلاغ.");
}

// ---------------------------------------------------------------------------
// Working schedule (OPN-18)
// ---------------------------------------------------------------------------

const date = z.iso.date("اختر التاريخ");
const time = z.string().regex(/^\d{2}:\d{2}$/, "اختر الوقت");
const name = z.string().trim().min(2, "الاسم حرفان على الأقل").max(100);

const refreshSchedule = () => revalidatePath("/admin/settings/schedule");

export async function addPeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["name", "startDate", "endDate", "startTime", "endTime"]);
  const parsed = z
    .object({ name, startDate: date, endDate: date, startTime: time, endTime: time })
    .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "تاريخ النهاية بعد تاريخ البداية" })
    .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "وقت النهاية بعد وقت البداية" })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_add_period", {
    p_name: v.name,
    p_start_date: v.startDate,
    p_end_date: v.endDate,
    p_start_time: v.startTime,
    p_end_time: v.endTime,
  });
  if (error) return { message: errorMessage(error), values };
  refreshSchedule();
  return { ok: true, message: "تمت إضافة الفترة." };
}

export async function addClosureAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole("super_admin");
  const values = read(formData, ["name", "startDate", "endDate"]);
  const parsed = z
    .object({ name, startDate: date, endDate: date })
    .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "تاريخ النهاية بعد تاريخ البداية" })
    .safeParse(values);
  if (!parsed.success) return firstIssue(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_add_closure", { p_name: v.name, p_start_date: v.startDate, p_end_date: v.endDate });
  if (error) return { message: errorMessage(error), values };
  refreshSchedule();
  return { ok: true, message: "تمت إضافة الإجازة." };
}

export async function deleteScheduleItemAction(kind: "period" | "closure", itemId: string): Promise<ActionState> {
  await requireRole("super_admin");
  if (!id.safeParse(itemId).success) return { message: "عنصر غير صحيح." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_delete_schedule_item", { p_kind: kind, p_id: itemId });
  if (error) return { message: errorMessage(error) };
  refreshSchedule();
  return { ok: true };
}
