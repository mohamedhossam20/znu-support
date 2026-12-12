import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert } from "@/components/ui";
import { confirmEmailChangeAction } from "@/app/(app)/account/actions";
import { ConfirmTokenForm } from "../token-forms";

export const metadata: Metadata = { title: "تأكيد البريد الجديد" };

async function Content({ searchParams }: { searchParams: PageProps<"/confirm-email">["searchParams"] }) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token) return <Alert tone="error">الرابط غير صالح.</Alert>;
  return <ConfirmTokenForm token={token} action={confirmEmailChangeAction} label="تأكيد البريد الجديد" />;
}

export default function ConfirmEmailPage({ searchParams }: PageProps<"/confirm-email">) {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">تأكيد البريد الإلكتروني الجديد</h1>
      <Suspense>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
