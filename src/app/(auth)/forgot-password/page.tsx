import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readSupportContact } from "@/lib/support-contact";

export const metadata: Metadata = { title: "نسيت كلمة المرور" };

/** USR-02: the Super Admin makes a new password, so the page only says whom to contact. */
async function Contact() {
  await connection();
  const contact = await readSupportContact(createAdminClient());
  if (!contact) {
    return <p className="text-body-md font-bold">تواصل مع مشرف الدعم الفني بالجامعة.</p>;
  }
  return (
    <div className="rounded-sm border border-outline bg-surface-high px-md py-sm">
      <p className="text-label-lg">{contact.name}</p>
      <a href={`tel:${contact.phone}`} dir="ltr" className="inline-block text-headline-sm text-primary hover:underline">
        {contact.phone}
      </a>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">نسيت كلمة المرور</h1>
      <p className="text-body-md text-on-surface-variant">
        تواصل مع المشرف واذكر اسمك واسم المستخدم، وهيعمل لك كلمة مرور جديدة تدخل بها.
      </p>
      <Suspense fallback={<p className="text-body-md text-on-surface-variant">جارٍ التحميل…</p>}>
        <Contact />
      </Suspense>
      <Link href="/login" className="text-label-lg text-primary hover:underline">
        العودة لتسجيل الدخول
      </Link>
    </div>
  );
}
