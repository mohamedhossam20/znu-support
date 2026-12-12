"use client";

import { useActionState } from "react";
import type { ActionState } from "@/lib/errors";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { changeEmailAction, changePasswordAction, updateNameAction } from "./actions";

function Message({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>;
}

export function NameForm({ fullName }: { fullName: string }) {
  const [state, action] = useActionState<ActionState, FormData>(updateNameAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      <Message state={state} />
      <Field label="الاسم الكامل" name="fullName" defaultValue={fullName} required error={state.fieldErrors?.fullName} />
      <SubmitButton className="self-start">حفظ الاسم</SubmitButton>
    </form>
  );
}

export function EmailForm({ email }: { email: string }) {
  const [state, action] = useActionState<ActionState, FormData>(changeEmailAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      <Message state={state} />
      <p className="text-label-lg text-on-surface-variant">
        البريد الحالي: <span dir="ltr">{email}</span>
      </p>
      <Field label="البريد الجديد" name="email" type="email" ltr autoComplete="email" required error={state.fieldErrors?.email} />
      <SubmitButton className="self-start">إرسال رابط التأكيد</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState<ActionState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate key={state.ok ? "done" : "form"}>
      <Message state={state} />
      <Field label="كلمة المرور الحالية" name="current" type="password" ltr autoComplete="current-password" required error={state.fieldErrors?.current} />
      <Field
        label="كلمة المرور الجديدة"
        name="password"
        type="password"
        ltr
        autoComplete="new-password"
        required
        error={state.fieldErrors?.password}
        hint="8 أحرف على الأقل، وفيها حرف كبير وحرف صغير ورقم ورمز."
      />
      <Field label="تأكيد كلمة المرور الجديدة" name="confirm" type="password" ltr autoComplete="new-password" required error={state.fieldErrors?.confirm} />
      <p className="text-label-md text-on-surface-variant">سيتم تسجيل خروجك من كل الأجهزة الأخرى.</p>
      <SubmitButton className="self-start">تغيير كلمة المرور</SubmitButton>
    </form>
  );
}
