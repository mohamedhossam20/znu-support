import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass } from "@/components/ui";

export const metadata: Metadata = { title: "غير مصرح" };

export default function ForbiddenPage() {
  return (
    <div className="flex flex-col gap-md text-center">
      <p className="font-display text-display-lg text-primary" dir="ltr">
        403
      </p>
      <h1 className="font-display text-headline-sm">غير مصرح لك بفتح هذه الصفحة</h1>
      <p className="text-body-md text-on-surface-variant">هذه الصفحة ليست ضمن صلاحيات حسابك.</p>
      <Link href="/" className={buttonClass("primary")}>
        الذهاب لصفحتي الرئيسية
      </Link>
    </div>
  );
}
