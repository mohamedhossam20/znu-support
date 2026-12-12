import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Card, PageSkeleton, buttonClass } from "@/components/ui";
import Link from "next/link";

export const metadata: Metadata = { title: "رابط QR" };

/**
 * The QR link (ARCHITECTURE: r/[qrToken]). The proxy already sent signed-out visitors to
 * the login page and back here. A wrong, archived or unknown token gets the same message,
 * so tokens cannot be probed (SECURITY_PLAN T4, test T14).
 */
async function Resolve({ params }: { params: Promise<{ token: string }> }) {
  await requireUser();
  const { token } = await params;
  const supabase = await createClient();
  const { data } = /^[\w-]{16,64}$/.test(token)
    ? await supabase.rpc("resolve_qr", { p_token: token }).maybeSingle<{ location_id: string }>()
    : { data: null };

  if (data?.location_id) redirect(`/new-ticket?location=${data.location_id}`);

  return (
    <Card className="max-w-[560px]">
      <h1 className="font-display text-headline-sm mb-sm">الكود غير صالح</h1>
      <p className="text-body-md text-on-surface-variant mb-md">
        الكود ده مش مرتبط بموقع متاح حاليًا. تقدر تختار الموقع بنفسك.
      </p>
      <Link href="/new-ticket" className={buttonClass("primary")}>
        اختيار الموقع يدويًا
      </Link>
    </Card>
  );
}

export default function QrLinkPage({ params }: PageProps<"/r/[token]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Resolve params={params} />
    </Suspense>
  );
}
