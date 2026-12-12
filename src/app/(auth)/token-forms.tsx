"use client";

import { useActionState } from "react";
import Link from "next/link";
import type { ActionState } from "@/lib/errors";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

/** A single confirm button for a link token (verify email / confirm new email). */
export function ConfirmTokenForm({
  token,
  action,
  label,
}: {
  token: string;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  label: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});
  if (state.message) {
    return (
      <div className="flex flex-col gap-md">
        <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>
        <Link href="/login" className="text-label-lg text-primary hover:underline">
          الذهاب لتسجيل الدخول
        </Link>
      </div>
    );
  }
  return (
    <form action={formAction}>
      <input type="hidden" name="token" value={token} />
      <SubmitButton className="w-full">{label}</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({
  token,
  action,
}: {
  token: string;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});
  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="token" value={token} />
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
      <Field label="تأكيد كلمة المرور" name="confirm" type="password" ltr autoComplete="new-password" required error={state.fieldErrors?.confirm} />
      <p className="text-label-md text-on-surface-variant">بعد الحفظ سيتم تسجيل خروجك من كل الأجهزة.</p>
      <SubmitButton>حفظ كلمة المرور</SubmitButton>
    </form>
  );
}
