import type { Metadata } from "next";
import Link from "next/link";
import { forgotPasswordAction } from "../actions";
import { EmailForm } from "../email-form";

export const metadata: Metadata = { title: "نسيت كلمة المرور" };

export default function ForgotPasswordPage() {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">نسيت كلمة المرور</h1>
      <p className="text-body-md text-on-surface-variant">
        اكتب البريد المسجّل في حسابك، وهنرسلك رابطًا لتعيين كلمة مرور جديدة. الرابط صالح لمدة 15 دقيقة.
      </p>
      <EmailForm action={forgotPasswordAction} submitLabel="إرسال الرابط" />
      <Link href="/login" className="text-label-lg text-primary hover:underline">
        العودة لتسجيل الدخول
      </Link>
    </div>
  );
}
