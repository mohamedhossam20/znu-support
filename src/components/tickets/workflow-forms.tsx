"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/errors";
import {
  addNoteAction,
  advanceTicketAction,
  assignTicketAction,
  decideTransferAction,
  reopenTicketAction,
  requestTransferAction,
} from "@/lib/tickets/workflow-actions";
import { NEXT_STEP, type TicketStatus } from "@/lib/tickets/types";
import { Alert, Button, SelectField, TextAreaField } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { DialogButton, useDialogAction } from "@/components/tickets/ticket-actions";

export type TechnicianOption = {
  id: string;
  full_name: string;
  is_available: boolean;
  open_tickets: number;
  on_mission: boolean;
};

/** The technician's one next step (Planning §10). Closing asks for a confirmation first. */
export function StepButton({ ticketId, status }: { ticketId: string; status: TicketStatus }) {
  const [state, action] = useActionState<ActionState, FormData>(advanceTicketAction, {});
  const [confirming, setConfirming] = useState(false);
  const next = NEXT_STEP[status];
  if (!next) return null;
  const closing = next.to === "closed";
  return (
    <form action={action} className="flex flex-col gap-sm">
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <input type="hidden" name="to" value={next.to} />
      {closing && !confirming ? (
        <Button type="button" onClick={() => setConfirming(true)} className="w-full sm:w-auto">
          {next.label}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-sm">
          {closing && <span className="text-body-md">تأكيد إغلاق البلاغ؟ لن تستطيع تعديله بعد الإغلاق.</span>}
          <SubmitButton pendingText="جارٍ الحفظ…">{closing ? "نعم، أغلق البلاغ" : next.label}</SubmitButton>
          {closing && (
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
              تراجع
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

/** There is no "reject": the technician can only ask the admin to transfer the ticket (§11.6). */
export function TransferRequestButton({ ticketId }: { ticketId: string }) {
  return (
    <DialogButton label="طلب نقل البلاغ" title="طلب نقل البلاغ لفني آخر">
      {(close) => <TransferRequestForm ticketId={ticketId} onDone={close} />}
    </DialogButton>
  );
}

function TransferRequestForm({ ticketId, onDone }: { ticketId: string; onDone: () => void }) {
  const [state, action] = useDialogAction(requestTransferAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <Alert tone="info">يبقى البلاغ معك حتى يوافق المشرف العام على النقل.</Alert>
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        label="سبب طلب النقل"
        name="reason"
        rows={3}
        maxLength={500}
        required
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton pendingText="جارٍ الإرسال…">إرسال الطلب</SubmitButton>
      </div>
    </form>
  );
}

/** Internal note (§14.4): visible to the team only. */
export function NoteForm({ ticketId }: { ticketId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addNoteAction, {});
  return (
    <form action={action} className="flex flex-col gap-sm" noValidate key={state.ok ? state.message : "note"}>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        label="ملاحظة داخلية"
        name="body"
        rows={3}
        maxLength={2000}
        defaultValue={state.values?.body}
        error={state.fieldErrors?.body}
        hint="لا تظهر لمقدم البلاغ."
      />
      <div>
        <SubmitButton variant="secondary" pendingText="جارٍ الحفظ…">
          إضافة الملاحظة
        </SubmitButton>
      </div>
    </form>
  );
}

function technicianLabel(t: TechnicianOption) {
  const state = t.is_available ? "متاح" : "غير متاح";
  const mission = t.on_mission ? " · في مهمة" : "";
  return `${t.full_name} (${state}${mission} · ${t.open_tickets} مفتوح)`;
}

function TechnicianSelect({
  technicians,
  exclude,
  name = "technicianId",
  label,
  defaultValue,
  error,
}: {
  technicians: TechnicianOption[];
  exclude?: string | null;
  name?: string;
  label: string;
  defaultValue?: string;
  error?: string;
}) {
  const options = technicians.filter((t) => t.id !== exclude);
  return (
    <SelectField label={label} name={name} defaultValue={defaultValue ?? ""} error={error}>
      <option value="" disabled>
        اختر الفني
      </option>
      {options.map((t) => (
        <option key={t.id} value={t.id}>
          {technicianLabel(t)}
        </option>
      ))}
    </SelectField>
  );
}

/** Manual assignment from the queue, or reassignment with a reason (§11.4, §11.6). */
export function AssignButton({
  ticketId,
  currentTechnicianId,
  technicians,
}: {
  ticketId: string;
  currentTechnicianId: string | null;
  technicians: TechnicianOption[];
}) {
  const reassign = Boolean(currentTechnicianId);
  return (
    <DialogButton label={reassign ? "إعادة التوزيع" : "إسناد لفني"} title={reassign ? "إعادة توزيع البلاغ" : "إسناد البلاغ لفني"}>
      {(close) => (
        <AssignForm ticketId={ticketId} currentTechnicianId={currentTechnicianId} technicians={technicians} onDone={close} />
      )}
    </DialogButton>
  );
}

function AssignForm({
  ticketId,
  currentTechnicianId,
  technicians,
  onDone,
}: {
  ticketId: string;
  currentTechnicianId: string | null;
  technicians: TechnicianOption[];
  onDone: () => void;
}) {
  const [state, action] = useDialogAction(assignTicketAction, onDone);
  const reassign = Boolean(currentTechnicianId);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      {reassign && <Alert tone="info">الفني الجديد يبدأ من «مُسند لفني»، ومهلة الاستجابة تبدأ من جديد.</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <TechnicianSelect
        technicians={technicians}
        exclude={currentTechnicianId}
        label="الفني"
        defaultValue={state.values?.technicianId}
        error={state.fieldErrors?.technicianId}
      />
      <TextAreaField
        label={reassign ? "سبب إعادة التوزيع" : "سبب الإسناد (اختياري)"}
        name="reason"
        rows={3}
        maxLength={500}
        required={reassign}
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton pendingText="جارٍ الإسناد…">{reassign ? "إعادة التوزيع" : "إسناد"}</SubmitButton>
      </div>
    </form>
  );
}

/** The admin's answer to a transfer request (Planning §10). */
export function TransferDecision({
  requestId,
  currentTechnicianId,
  technicians,
}: {
  requestId: string;
  currentTechnicianId: string | null;
  technicians: TechnicianOption[];
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      <DialogButton label="موافقة ونقل" title="الموافقة على نقل البلاغ">
        {(close) => (
          <DecisionForm requestId={requestId} approve currentTechnicianId={currentTechnicianId} technicians={technicians} onDone={close} />
        )}
      </DialogButton>
      <DialogButton label="رفض الطلب" title="رفض طلب النقل" variant="danger">
        {(close) => (
          <DecisionForm requestId={requestId} approve={false} currentTechnicianId={currentTechnicianId} technicians={technicians} onDone={close} />
        )}
      </DialogButton>
    </div>
  );
}

function DecisionForm({
  requestId,
  approve,
  currentTechnicianId,
  technicians,
  onDone,
}: {
  requestId: string;
  approve: boolean;
  currentTechnicianId: string | null;
  technicians: TechnicianOption[];
  onDone: () => void;
}) {
  const [state, action] = useDialogAction(decideTransferAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="decision" value={approve ? "approve" : "reject"} />
      {approve ? (
        <TechnicianSelect
          technicians={technicians}
          exclude={currentTechnicianId}
          label="الفني الجديد"
          defaultValue={state.values?.technicianId}
          error={state.fieldErrors?.technicianId}
        />
      ) : (
        <input type="hidden" name="technicianId" value="" />
      )}
      <TextAreaField
        label={approve ? "ملاحظة (اختياري)" : "سبب الرفض"}
        name="reason"
        rows={3}
        maxLength={500}
        required={!approve}
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton variant={approve ? "primary" : "danger"} pendingText="جارٍ الحفظ…">
          {approve ? "تأكيد النقل" : "تأكيد الرفض"}
        </SubmitButton>
      </div>
    </form>
  );
}

/** IMP-02: back to the same technician, or to the queue if they are no longer active. */
export function ReopenButton({ ticketId }: { ticketId: string }) {
  return (
    <DialogButton label="إعادة فتح البلاغ" title="إعادة فتح البلاغ">
      {(close) => <ReopenForm ticketId={ticketId} onDone={close} />}
    </DialogButton>
  );
}

function ReopenForm({ ticketId, onDone }: { ticketId: string; onDone: () => void }) {
  const [state, action] = useDialogAction(reopenTicketAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <Alert tone="info">يرجع البلاغ لنفس الفني ويبدأ المراحل من أولها. لو الفني معطّل، يرجع لقائمة غير المسندة.</Alert>
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        label="سبب إعادة الفتح"
        name="reason"
        rows={3}
        maxLength={500}
        required
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">إعادة الفتح</SubmitButton>
      </div>
    </form>
  );
}
