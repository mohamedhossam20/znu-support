import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { PerformanceReport } from "@/components/performance-report";

export const metadata: Metadata = { title: "أداء الفنيين" };

export default function PerformancePage({ searchParams }: PageProps<"/admin/performance">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PerformanceReport base="/admin/performance" searchParams={searchParams} />
    </Suspense>
  );
}
