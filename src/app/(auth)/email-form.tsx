"use client";

import { useActionState } from "react";
import type { ActionState } from "@/lib/errors";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

/** One email field + submit. Used by "forgot password" and "resend verification". */
export function EmailForm({
  action,
  submitLabel,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState<ActionState, FormData>(action, {});
  if (state.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={formAction} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field label="البريد الإلكتروني" name="email" type="email" ltr autoComplete="email" required error={state.fieldErrors?.email} />
      <SubmitButton>{submitLabel}</SubmitButton>
    </form>
  );
}
