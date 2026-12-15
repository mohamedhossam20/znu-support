"use client";

import { useActionState } from "react";
import type { ActionState } from "@/lib/errors";
import { loginAction } from "../actions";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<ActionState, FormData>(loginAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="next" value={next} />
      <Field label="اسم المستخدم" name="username" ltr autoComplete="username" autoCapitalize="none" spellCheck={false} required />
      <Field label="كلمة المرور" name="password" type="password" ltr autoComplete="current-password" required />
      <SubmitButton pendingText="جارٍ الدخول…">دخول</SubmitButton>
    </form>
  );
}
