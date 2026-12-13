import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { ImportPage } from "@/components/import/import-page";

export const metadata: Metadata = { title: "استيراد من Excel" };

export default function Page({ searchParams }: PageProps<"/admin/import">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ImportPage base="/admin/import" searchParams={searchParams} />
    </Suspense>
  );
}
