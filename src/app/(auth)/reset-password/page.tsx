import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/auth/tokens";
import { Alert } from "@/components/ui";
import { resetPasswordAction } from "../actions";
import { ResetPasswordForm } from "../token-forms";

export const metadata: Metadata = { title: "تعيين كلمة مرور جديدة" };

async function Content({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const { token } = await searchParams;
  const valid =
    typeof token === "string" &&
    token.length > 20 &&
    Boolean(
      (await createAdminClient().rpc("peek_auth_token", { p_hash: hashToken(token), p_purpose: "reset_password" }).maybeSingle())
        .data,
    );

  if (!valid) {
    return (
      <>
        <Alert tone="error">الرابط غير صالح أو انتهت صلاحيته (15 دقيقة) أو استُخدم من قبل.</Alert>
        <Link href="/forgot-password" className="text-label-lg text-primary hover:underline">
          طلب رابط جديد
        </Link>
      </>
    );
  }
  return <ResetPasswordForm token={token} action={resetPasswordAction} />;
}

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <div className="flex flex-col gap-md">
      <h1 className="font-display text-headline-sm">تعيين كلمة مرور جديدة</h1>
      <Suspense>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
