"use client";

import { useActionState, useTransition, useState } from "react";
import type { ActionState } from "@/lib/errors";
import { addClosureAction, addPeriodAction, deleteScheduleItemAction } from "@/lib/tickets/workflow-actions";
import { Alert, Button, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

/** Exceptional working hours, e.g. Ramadan (OPN-18). */
export function PeriodForm() {
  const [state, action] = useActionState<ActionState, FormData>(addPeriodAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate key={state.ok ? state.message : "period"}>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="اسم الفترة" name="name" placeholder="مثال: شهر رمضان" defaultValue={v.name} error={e.name} required />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
        <Field label="من تاريخ" name="startDate" type="date" ltr defaultValue={v.startDate} error={e.startDate} required />
        <Field label="إلى تاريخ" name="endDate" type="date" ltr defaultValue={v.endDate} error={e.endDate} required />
        <Field label="بداية الدوام" name="startTime" type="time" ltr defaultValue={v.startTime ?? "10:00"} error={e.startTime} required />
        <Field label="نهاية الدوام" name="endTime" type="time" ltr defaultValue={v.endTime ?? "14:00"} error={e.endTime} required />
      </div>
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">إضافة الفترة</SubmitButton>
      </div>
    </form>
  );
}

/** Holidays and closures: no automatic assignment (§11.3). */
export function ClosureForm() {
  const [state, action] = useActionState<ActionState, FormData>(addClosureAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate key={state.ok ? state.message : "closure"}>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="اسم الإجازة" name="name" placeholder="مثال: إجازة عيد الفطر" defaultValue={v.name} error={e.name} required />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
        <Field label="من تاريخ" name="startDate" type="date" ltr defaultValue={v.startDate} error={e.startDate} required />
        <Field label="إلى تاريخ" name="endDate" type="date" ltr defaultValue={v.endDate} error={e.endDate} required />
      </div>
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">إضافة الإجازة</SubmitButton>
      </div>
    </form>
  );
}

export function DeleteScheduleItem({ kind, id, name }: { kind: "period" | "closure"; id: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <Button variant="text" onClick={() => setConfirming(true)} aria-label={`حذف ${name}`}>
        حذف
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-xs">
      {error && <span className="text-label-md text-error">{error}</span>}
      <Button
        variant="danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteScheduleItemAction(kind, id);
            if (!r.ok) setError(r.message);
          })
        }
      >
        تأكيد الحذف
      </Button>
      <Button variant="secondary" onClick={() => setConfirming(false)}>
        تراجع
      </Button>
    </span>
  );
}
