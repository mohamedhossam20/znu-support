import type { Metadata } from "next";
import { logoutAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "انتهت الجلسة" };

/** Shown when the session is gone or the account was disabled (OPN-12). */
export default function SessionEndedPage() {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">انتهت الجلسة</h1>
      <p className="text-body-md text-on-surface-variant">
        تم تسجيل خروجك، أو أن الحساب غير مفعّل. سجّل الدخول مرة أخرى، ولو استمرت المشكلة تواصل مع مسؤول النظام.
      </p>
      <form action={logoutAction}>
        <SubmitButton className="w-full">تسجيل الدخول</SubmitButton>
      </form>
    </div>
  );
}
