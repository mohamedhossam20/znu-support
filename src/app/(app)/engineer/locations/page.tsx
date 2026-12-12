import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { LocationsPage } from "@/components/locations/locations-page";

export const metadata: Metadata = { title: "المباني والمواقع وQR" };

export default function Page({ searchParams }: PageProps<"/engineer/locations">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LocationsPage basePath="/engineer/locations" searchParams={searchParams} />
    </Suspense>
  );
}
