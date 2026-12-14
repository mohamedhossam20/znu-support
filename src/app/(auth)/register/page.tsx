import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "إنشاء حساب مقدم بلاغ" };

/** Self sign-up for reporters (REG-01..03); the Super Admin can close it. */
async function Register() {
  await connection();
  const admin = createAdminClient();
  const [{ data: open }, { data: units }] = await Promise.all([
    admin.rpc("self_signup_is_open"),
    admin.rpc("self_signup_org_units"),
  ]);
  // Closed (REG-03): the site's address then opens the sign-in page, as before.
  if (open !== true) redirect("/login");
  return <RegisterForm orgUnits={(units ?? []) as { id: string; name: string }[]} />;
}

export default function RegisterPage() {
  return (
    <div className="flex flex-col gap-md">
      <div className="flex flex-col gap-xxs">
        <h1 className="font-display text-headline-sm">إنشاء حساب مقدم بلاغ</h1>
        <p className="text-body-md text-on-surface-variant">
          لتقديم بلاغات الأعطال ومتابعتها. حسابات الفنيين والمهندسين ينشئها المشرف.
        </p>
      </div>
      <Alert tone="info">
        عندك حساب بالفعل (موظف أو فني أو مهندس)؟{" "}
        <Link href="/login" className="font-bold underline">
          تسجيل الدخول
        </Link>
      </Alert>
      <Suspense fallback={<p className="text-body-md text-on-surface-variant">جارٍ التحميل…</p>}>
        <Register />
      </Suspense>
    </div>
  );
}
