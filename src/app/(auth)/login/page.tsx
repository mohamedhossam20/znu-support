import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "تسجيل الدخول" };

async function Notices({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : "";
  return (
    <>
      {params.restored === "1" && (
        <Alert tone="success">
          تمت استعادة النسخة الاحتياطية، وخرج كل المستخدمين. سجّل الدخول بكلمة المرور التي كانت لك وقت النسخة.
          وضع الصيانة يعمل: راجع البيانات ثم أوقفه.
        </Alert>
      )}
      <LoginForm next={next} />
    </>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">تسجيل الدخول</h1>
      <Suspense fallback={<LoginForm next="" />}>
        <Notices searchParams={searchParams} />
      </Suspense>
      <p className="text-label-lg">
        ليس لديك حساب؟{" "}
        <Link href="/register" className="text-primary hover:underline">
          إنشاء حساب مقدم بلاغ
        </Link>
      </p>
      <Link href="/forgot-password" className="text-label-lg text-primary hover:underline">
        نسيت كلمة المرور؟
      </Link>
    </div>
  );
}
