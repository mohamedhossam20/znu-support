import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/dal";
import { ROLE_LABELS } from "@/lib/roles";
import { Card, PageTitle } from "@/components/ui";
import { EmailForm, NameForm, PasswordForm } from "./forms";

export const metadata: Metadata = { title: "حسابي" };

async function AccountContent() {
  const user = await requireUser();
  return (
    <>
      <PageTitle title="حسابي" description="بياناتك الشخصية وكلمة المرور." />
      <div className="grid gap-lg lg:grid-cols-2">
        <Card>
          <h2 className="font-display text-headline-sm mb-md">البيانات الأساسية</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-md gap-y-xs mb-lg text-label-lg">
            <dt className="text-on-surface-variant">اسم المستخدم</dt>
            <dd dir="ltr" className="text-left">{user.username}</dd>
            <dt className="text-on-surface-variant">الدور</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
          </dl>
          <NameForm fullName={user.fullName} />
        </Card>
        <Card>
          <h2 className="font-display text-headline-sm mb-md">تغيير البريد الإلكتروني</h2>
          <EmailForm email={user.email} />
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="font-display text-headline-sm mb-md">تغيير كلمة المرور</h2>
          <div className="max-w-[420px]">
            <PasswordForm />
          </div>
        </Card>
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AccountContent />
    </Suspense>
  );
}
