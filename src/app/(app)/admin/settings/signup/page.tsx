import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Alert, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { SelfSignupForm } from "@/components/admin-forms";

export const metadata: Metadata = { title: "التسجيل الذاتي" };

/** REG-03: the Super Admin opens or closes the public sign-up page for reporters. */
async function Signup() {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { data } = await supabase.rpc("self_signup_is_open");
  const open = data === true;

  return (
    <>
      <PageTitle
        title="التسجيل الذاتي"
        description="صفحة عامة ينشئ منها أي شخص حساب مقدم بلاغ بنفسه، ويعمل الحساب بعد تأكيد البريد. حسابات الفنيين والمهندسين تُنشأ من «المستخدمون والصلاحيات» فقط."
      />
      <Card className="flex flex-col gap-md max-w-[720px]">
        {open ? (
          <Alert tone="info">صفحة التسجيل مفتوحة الآن.</Alert>
        ) : (
          <Alert tone="warning">صفحة التسجيل مقفولة الآن، ولا يمكن إنشاء حساب منها.</Alert>
        )}
        <p className="text-body-md text-on-surface-variant">
          بحد أقصى 20 حسابًا في الساعة من نفس الجهاز أو الشبكة.
        </p>
        <SelfSignupForm open={open} />
      </Card>
    </>
  );
}

export default function SignupSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Signup />
    </Suspense>
  );
}
