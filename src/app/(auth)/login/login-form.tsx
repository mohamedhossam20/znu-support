"use client";

import { useActionState } from "react";
import Link from "next/link";
import { loginAction, type LoginState } from "../actions";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<LoginState, FormData>(loginAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && (
        <Alert tone={state.unverified ? "warning" : "error"}>
          {state.message}
          {state.unverified && (
            <>
              {" "}
              <Link href="/verify-email" className="underline">
                إعادة إرسال الرابط
              </Link>
            </>
          )}
        </Alert>
      )}
      <input type="hidden" name="next" value={next} />
      <Field label="اسم المستخدم" name="username" ltr autoComplete="username" autoCapitalize="none" spellCheck={false} required />
      <Field label="كلمة المرور" name="password" type="password" ltr autoComplete="current-password" required />
      <SubmitButton pendingText="جارٍ الدخول…">دخول</SubmitButton>
    </form>
  );
}
