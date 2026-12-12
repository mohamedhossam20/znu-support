import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { resendVerificationAction, verifyEmailAction } from "../actions";
import { EmailForm } from "../email-form";
import { ConfirmTokenForm } from "../token-forms";

export const metadata: Metadata = { title: "تأكيد البريد الإلكتروني" };

async function Content({ searchParams }: { searchParams: PageProps<"/verify-email">["searchParams"] }) {
  const { token } = await searchParams;
  if (typeof token === "string" && token) {
    return (
      <>
        <p className="text-body-md text-on-surface-variant">اضغط الزر لتأكيد بريدك الإلكتروني وتفعيل الدخول.</p>
        <ConfirmTokenForm token={token} action={verifyEmailAction} label="تأكيد البريد الإلكتروني" />
      </>
    );
  }
  return (
    <>
      <p className="text-body-md text-on-surface-variant">
        لم يصلك رابط التحقق أو انتهت صلاحيته؟ اكتب بريدك وهنرسل رابطًا جديدًا صالحًا لمدة 24 ساعة. الرابط الجديد يلغي القديم.
      </p>
      <EmailForm action={resendVerificationAction} submitLabel="إرسال رابط جديد" />
    </>
  );
}

export default function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">تأكيد البريد الإلكتروني</h1>
      <Suspense>
        <Content searchParams={searchParams} />
      </Suspense>
      <Link href="/login" className="text-label-lg text-primary hover:underline">
        العودة لتسجيل الدخول
      </Link>
    </div>
  );
}
