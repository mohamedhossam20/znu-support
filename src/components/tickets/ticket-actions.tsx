"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/errors";
import {
  addClarificationAction,
  cancelTicketAction,
  setPriorityAction,
  updateDescriptionAction,
} from "@/lib/tickets/actions";
import { PRIORITIES, PRIORITY_LABELS, type TicketPriority } from "@/lib/tickets/types";
import { Alert, Button, SelectField, TextAreaField } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Modal } from "@/components/modal";

/** Runs a server action and closes the dialog when it succeeds. */
export function useDialogAction(action: (prev: ActionState, fd: FormData) => Promise<ActionState>, onSuccess: () => void) {
  return useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await action(prev, fd);
    if (r.ok) onSuccess();
    return r;
  }, {});
}

export function DialogButton({
  label,
  title,
  variant = "secondary",
  children,
}: {
  label: string;
  title: string;
  variant?: "secondary" | "danger";
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={title}>
        {open && children(() => setOpen(false))}
      </Modal>
    </>
  );
}

function DescriptionForm({ ticketId, description, onDone }: { ticketId: string; description: string | null; onDone: () => void }) {
  const [state, action] = useDialogAction(updateDescriptionAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        label="الوصف"
        name="description"
        rows={6}
        maxLength={2000}
        defaultValue={state.values?.description ?? description ?? ""}
        error={state.fieldErrors?.description}
        hint="التعديل يظهر في سجل البلاغ."
      />
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">حفظ الوصف</SubmitButton>
      </div>
    </form>
  );
}

function CancelForm({ ticketId, onDone }: { ticketId: string; onDone: () => void }) {
  const [state, action] = useDialogAction(cancelTicketAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <Alert tone="warning">الإلغاء يشمل كل الأعطال في البلاغ، ولا يمكن التراجع عنه.</Alert>
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        label="سبب الإلغاء"
        name="reason"
        rows={3}
        maxLength={500}
        required
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton variant="danger" pendingText="جارٍ الإلغاء…">
          تأكيد الإلغاء
        </SubmitButton>
      </div>
    </form>
  );
}

function PriorityForm({ ticketId, priority, onDone }: { ticketId: string; priority: TicketPriority; onDone: () => void }) {
  const [state, action] = useDialogAction(setPriorityAction, onDone);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <SelectField label="الأولوية" name="priority" defaultValue={state.values?.priority ?? priority} error={state.fieldErrors?.priority}>
        {PRIORITIES.map((p) => (
          <option key={p} value={p}>
            {PRIORITY_LABELS[p]}
          </option>
        ))}
      </SelectField>
      <TextAreaField
        label="سبب التغيير"
        name="reason"
        rows={3}
        maxLength={500}
        required
        defaultValue={state.values?.reason}
        error={state.fieldErrors?.reason}
      />
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">حفظ الأولوية</SubmitButton>
      </div>
    </form>
  );
}

/** Clarification box (Planning §8.8): a separate message, the description stays as it is. */
export function ClarificationForm({ ticketId }: { ticketId: string }) {
  const [round, setRound] = useState(0);
  const [state, action] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await addClarificationAction(prev, fd);
    if (r.ok) setRound((n) => n + 1);
    return r;
  }, {});
  return (
    <form action={action} className="flex flex-col gap-sm" noValidate>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="ticketId" value={ticketId} />
      <TextAreaField
        key={round}
        label="إضافة توضيح"
        name="body"
        rows={3}
        maxLength={1000}
        defaultValue={state.ok ? "" : state.values?.body}
        error={state.fieldErrors?.body}
        hint="يصل للفريق كرسالة منفصلة، ولا يغيّر الوصف الأصلي."
      />
      <div>
        <SubmitButton variant="secondary" pendingText="جارٍ الإرسال…">
          إرسال التوضيح
        </SubmitButton>
      </div>
    </form>
  );
}

export function TicketActions({
  ticketId,
  ticketNumber,
  description,
  priority,
  canEdit,
  canCancel,
  canSetPriority,
}: {
  ticketId: string;
  ticketNumber: string;
  description: string | null;
  priority?: TicketPriority;
  canEdit: boolean;
  canCancel: boolean;
  canSetPriority?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-sm">
      {canEdit && (
        <DialogButton label="تعديل الوصف" title="تعديل وصف البلاغ">
          {(close) => <DescriptionForm ticketId={ticketId} description={description} onDone={close} />}
        </DialogButton>
      )}
      {canSetPriority && priority && (
        <DialogButton label="تغيير الأولوية" title="تغيير أولوية البلاغ">
          {(close) => <PriorityForm ticketId={ticketId} priority={priority} onDone={close} />}
        </DialogButton>
      )}
      {canCancel && (
        <DialogButton label="إلغاء البلاغ" title={`إلغاء البلاغ \u2066${ticketNumber}\u2069؟`} variant="danger">
          {(close) => <CancelForm ticketId={ticketId} onDone={close} />}
        </DialogButton>
      )}
    </div>
  );
}
