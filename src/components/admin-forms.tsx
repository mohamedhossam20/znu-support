"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/errors";
import { addReleaseAction, saveCategoryAction, setMaintenanceAction, setSelfSignupAction, setSupportContactAction } from "@/lib/admin/actions";
import { Alert, Badge, Button, Field, TextAreaField } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export type Category = { id: string; name: string; is_active: boolean; sort_order: number; used: number };

/** Add a new issue category (§18.1). */
export function NewCategoryForm({ nextOrder }: { nextOrder: number }) {
  const [state, action] = useActionState<ActionState, FormData>(saveCategoryAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate key={state.ok ? state.message : "new"}>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="id" value="" />
      <input type="hidden" name="isActive" value="on" />
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-md">
        <Field label="اسم نوع العطل" name="name" defaultValue={v.name} error={e.name} maxLength={100} required />
        <Field
          label="الترتيب"
          name="sortOrder"
          type="number"
          min={0}
          max={999}
          ltr
          defaultValue={v.sortOrder ?? String(nextOrder)}
          error={e.sortOrder}
        />
      </div>
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">إضافة النوع</SubmitButton>
      </div>
    </form>
  );
}

/** One category row: shown as text, edited in place. */
export function CategoryRow({ c }: { c: Category }) {
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(async (prev: ActionState, fd: FormData) => {
    const r = await saveCategoryAction(prev, fd);
    if (r.ok) setEditing(false);
    return r;
  }, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};

  if (!editing) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-sm px-md py-sm">
        <div className="flex flex-wrap items-center gap-sm">
          <span className="w-10 text-label-md text-on-surface-variant" dir="ltr">
            {c.sort_order}
          </span>
          <span className="text-body-md">{c.name}</span>
          <Badge tone={c.is_active ? "success" : "neutral"}>{c.is_active ? "مفعّل" : "متوقف"}</Badge>
          <span className="text-label-md text-on-surface-variant">
            {c.used > 0 ? `مستخدم في ${c.used} بلاغ` : "لم يُستخدم بعد"}
          </span>
        </div>
        <div className="flex items-center gap-xs">
          {state.ok && state.message && <span className="text-label-md text-success" role="status">{state.message}</span>}
          <Button variant="text" onClick={() => setEditing(true)} aria-label={`تعديل ${c.name}`}>
            تعديل
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="px-md py-sm">
      <form action={action} className="flex flex-col gap-sm" noValidate>
        {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
        <input type="hidden" name="id" value={c.id} />
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_120px] gap-sm">
          <Field label="الاسم" name="name" id={`name-${c.id}`} defaultValue={v.name ?? c.name} error={e.name} maxLength={100} />
          <Field
            label="الترتيب"
            name="sortOrder"
            id={`order-${c.id}`}
            type="number"
            min={0}
            max={999}
            ltr
            defaultValue={v.sortOrder ?? String(c.sort_order)}
            error={e.sortOrder}
          />
        </div>
        <label className="flex items-center gap-xs text-label-lg">
          <input
            type="checkbox"
            name="isActive"
            defaultChecked={v.isActive !== undefined ? v.isActive === "on" : c.is_active}
            className="h-5 w-5"
          />
          مفعّل (يظهر لمقدم البلاغ)
        </label>
        {c.used > 0 && (
          <p className="text-label-md text-on-surface-variant">
            البلاغات السابقة تحتفظ بالاسم القديم. لا يُحذف النوع، يمكنك إيقافه فقط.
          </p>
        )}
        <div className="flex flex-wrap gap-xs">
          <SubmitButton pendingText="جارٍ الحفظ…">حفظ</SubmitButton>
          <Button variant="secondary" onClick={() => setEditing(false)}>
            تراجع
          </Button>
        </div>
      </form>
    </li>
  );
}

/** Turn maintenance mode on or off, with the message users see (§19). */
export function MaintenanceForm({ on, message }: { on: boolean; message: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setMaintenanceAction, {});
  const e = state.fieldErrors ?? {};
  const typed = state.ok ? undefined : state.values?.message;
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <TextAreaField
        label="الرسالة التي تظهر للمستخدمين"
        name="message"
        rows={3}
        maxLength={500}
        defaultValue={typed ?? message}
        placeholder="مثال: النظام تحت الصيانة حتى الساعة 2 ظهرًا. يمكنك متابعة بلاغاتك فقط."
        hint="اختيارية، 500 حرف بحد أقصى."
        error={e.message}
      />
      <div>
        <SubmitButton variant={on ? "primary" : "danger"} pendingText="جارٍ الحفظ…">
          {on ? "إيقاف وضع الصيانة" : "تشغيل وضع الصيانة"}
        </SubmitButton>
      </div>
    </form>
  );
}

/** REG-03: open or close the public sign-up page. */
export function SelfSignupForm({ open }: { open: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(setSelfSignupAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="open" value={open ? "0" : "1"} />
      <div>
        <SubmitButton variant={open ? "danger" : "primary"} pendingText="جارٍ الحفظ…">
          {open ? "قفل صفحة التسجيل" : "فتح صفحة التسجيل"}
        </SubmitButton>
      </div>
    </form>
  );
}

/** Name and number shown on the "forgot password" page (USR-02). */
export function SupportContactForm({ name, phone }: { name: string; phone: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setSupportContactAction, {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="اسم المشرف" name="name" defaultValue={state.values?.name ?? name} error={e.name} maxLength={120} required />
      <Field label="رقم الهاتف" name="phone" type="tel" ltr defaultValue={state.values?.phone ?? phone} error={e.phone} required />
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">حفظ</SubmitButton>
      </div>
    </form>
  );
}

/** Record a new release (§18.3). */
export function ReleaseForm({ today }: { today: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addReleaseAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate key={state.ok ? state.message : "release"}>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
        <Field label="رقم الإصدار" name="version" ltr placeholder="0.8.0" defaultValue={v.version} error={e.version} required />
        <Field label="تاريخ الإصدار" name="releasedAt" type="date" ltr defaultValue={v.releasedAt ?? today} error={e.releasedAt} required />
      </div>
      <TextAreaField label="التغييرات" name="changes" rows={3} maxLength={4000} defaultValue={v.changes} error={e.changes} required />
      <TextAreaField label="ملاحظات" name="notes" rows={2} maxLength={4000} defaultValue={v.notes} error={e.notes} />
      <div>
        <SubmitButton pendingText="جارٍ الحفظ…">تسجيل الإصدار</SubmitButton>
      </div>
    </form>
  );
}
