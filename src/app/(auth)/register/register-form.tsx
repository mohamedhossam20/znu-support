"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerAction, type RegisterState } from "@/lib/auth/register";
import { Alert, Field, SelectField } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function RegisterForm({ orgUnits }: { orgUnits: { id: string; name: string }[] }) {
  const [state, action] = useActionState<RegisterState, FormData>(registerAction, {});

  if (state.done) {
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="success">
          تم إنشاء حسابك. اسم المستخدم: <span dir="ltr" className="font-bold">{state.done.username}</span>
        </Alert>
        {state.done.emailSent ? (
          <p className="text-body-md">
            أرسلنا رابط تأكيد إلى <span dir="ltr">{state.done.email}</span>. افتحه لتأكيد بريدك، ثم سجّل الدخول. الرابط صالح
            24 ساعة.
          </p>
        ) : (
          <Alert tone="warning">
            تعذر إرسال رابط التأكيد الآن. اطلبه مرة أخرى من{" "}
            <Link href="/verify-email" className="underline">
              إعادة إرسال رابط التحقق
            </Link>
            .
          </Alert>
        )}
        <Link href="/login" className="text-primary hover:underline text-label-lg">
          الذهاب إلى تسجيل الدخول
        </Link>
      </div>
    );
  }

  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <Field label="الاسم الكامل" name="fullName" autoComplete="name" defaultValue={v.fullName} error={e.fullName} required />
      <Field
        label="البريد الإلكتروني"
        name="email"
        type="email"
        ltr
        autoComplete="email"
        defaultValue={v.email}
        error={e.email}
        hint="سيصلك عليه رابط تأكيد قبل أول دخول."
        required
      />
      <Field
        label="اسم المستخدم"
        name="username"
        ltr
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        defaultValue={v.username}
        error={e.username}
        hint="تدخل به النظام: حروف إنجليزية صغيرة وأرقام ونقطة، مثل a.ahmed"
        required
      />
      <Field
        label="رقم الموبايل"
        name="phone"
        type="tel"
        ltr
        autoComplete="tel"
        inputMode="tel"
        placeholder="01xxxxxxxxx"
        defaultValue={v.phone}
        error={e.phone}
        required
      />
      <SelectField
        label="الكلية أو الإدارة"
        name="orgUnitId"
        defaultValue={v.orgUnitId ?? ""}
        error={e.orgUnitId}
        required
      >
        <option value="" disabled>
          اختر من القائمة
        </option>
        {orgUnits.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </SelectField>
      <Field
        label="كلمة المرور"
        name="password"
        type="password"
        ltr
        autoComplete="new-password"
        error={e.password}
        hint="8 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم ورمز مثل ! أو #"
        required
      />
      <Field label="تأكيد كلمة المرور" name="confirm" type="password" ltr autoComplete="new-password" error={e.confirm} required />
      <SubmitButton pendingText="جارٍ إنشاء الحساب…">إنشاء الحساب</SubmitButton>
    </form>
  );
}
