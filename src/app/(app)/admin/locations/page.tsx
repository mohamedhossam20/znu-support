import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { LocationsPage } from "@/components/locations/locations-page";

export const metadata: Metadata = { title: "المباني والمواقع وQR" };

export default function Page({ searchParams }: PageProps<"/admin/locations">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LocationsPage basePath="/admin/locations" searchParams={searchParams} />
    </Suspense>
  );
}
