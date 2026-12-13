import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { PerformanceReport } from "@/components/performance-report";

export const metadata: Metadata = { title: "أداء الفنيين" };

export default function PerformancePage({ searchParams }: PageProps<"/engineer/performance">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PerformanceReport base="/engineer/performance" searchParams={searchParams} />
    </Suspense>
  );
}
