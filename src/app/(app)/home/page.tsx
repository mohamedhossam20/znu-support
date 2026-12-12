import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/ui";
import { requireUser } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "الرئيسية" };

async function ReporterHomeContent() {
  const user = await requireUser();
  return (
    <>
      <PageTitle title={`أهلًا، ${user.fullName}`} description="من هنا هتقدر تبلّغ عن عطل وتتابع بلاغك برقمه." />
      <Card>
        <p className="text-body-md text-on-surface-variant">إنشاء البلاغات ومتابعتها متاحة في المرحلة القادمة.</p>
      </Card>
    </>
  );
}

export default function ReporterHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReporterHomeContent />
    </Suspense>
  );
}
