import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Card, PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import { TrackForm } from "@/components/tickets/track-form";
import { requireUser } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "الرئيسية" };

/** Reporter home (screens 56 / 57): report a fault, or follow one by its number. No ticket list (§8.9). */
async function ReporterHomeContent() {
  const user = await requireUser();
  return (
    <>
      <PageTitle title={`أهلًا، ${user.fullName}`} description="من هنا تقدر تبلّغ عن عطل وتتابع بلاغك برقمه." />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg max-w-[1000px]">
        <Card className="flex flex-col gap-md">
          <h2 className="font-display text-headline-sm">إبلاغ عن عطل</h2>
          <p className="text-body-md text-on-surface-variant">
            امسح كود الـ QR الموجود في المكان، أو اختر المبنى والدور والموقع بنفسك.
          </p>
          <div>
            <Link href="/new-ticket" className={buttonClass("primary")}>
              إبلاغ عن عطل
            </Link>
          </div>
        </Card>
        <Card className="flex flex-col gap-md">
          <h2 className="font-display text-headline-sm">متابعة بلاغ</h2>
          <TrackForm />
        </Card>
      </div>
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
