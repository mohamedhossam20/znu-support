import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { Card, PageSkeleton, PageTitle } from "@/components/ui";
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
        <div className="flex flex-col gap-md">
          <Link
            href="/scan"
            className="flex flex-1 flex-col items-center justify-center gap-xs rounded-md bg-accent px-md py-xl text-center text-ink-950 transition hover:brightness-110"
          >
            <Icon name="qr" size={56} />
            <span className="font-display text-headline-sm">امسح كود المكان</span>
            <span className="text-body-md">افتح الكاميرا وبلّغ عن العطل</span>
          </Link>
          <Link
            href="/new-ticket"
            className="glass-panel flex flex-col gap-xxs rounded-md p-md transition-colors hover:border-accent"
          >
            <span className="text-body-md font-bold">الكود مش موجود؟</span>
            <span className="text-label-lg text-on-surface-variant">اختر المبنى والدور والموقع بنفسك</span>
          </Link>
        </div>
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
