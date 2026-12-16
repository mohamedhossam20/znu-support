import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { PageSkeleton, PageTitle } from "@/components/ui";
import { QrScanner } from "./qr-scanner";

export const metadata: Metadata = { title: "مسح كود المكان" };

/** The only way to use a place's QR code (QR-01): the camera opens here, inside the system. */
async function Scan() {
  await requireRole("reporter", "super_admin");
  return (
    <div className="mx-auto max-w-[560px]">
      <PageTitle title="مسح كود المكان" description="وجّه الكاميرا على الكود الموجود في المكان، وهيتحدد لوحده." />
      <QrScanner />
    </div>
  );
}

export default function ScanPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Scan />
    </Suspense>
  );
}
