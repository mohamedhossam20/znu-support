import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { readSupportContact } from "@/lib/support-contact";
import { Alert, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { SupportContactForm } from "@/components/admin-forms";

export const metadata: Metadata = { title: "رقم التواصل" };

/** USR-02: whom a user contacts for a new password. */
async function Contact() {
  await requireRole("super_admin");
  const contact = await readSupportContact(await createClient());
  return (
    <>
      <PageTitle
        title="رقم التواصل"
        description="يظهر في صفحة «نسيت كلمة المرور» لأي شخص، ليتواصل مع المشرف ويأخذ كلمة مرور جديدة."
      />
      <Card className="flex flex-col gap-md max-w-[720px]">
        {!contact && <Alert tone="warning">لم يُحدد رقم بعد، والصفحة لا تعرض رقمًا لأحد.</Alert>}
        <SupportContactForm name={contact?.name ?? ""} phone={contact?.phone ?? ""} />
      </Card>
    </>
  );
}

export default function ContactSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Contact />
    </Suspense>
  );
}
