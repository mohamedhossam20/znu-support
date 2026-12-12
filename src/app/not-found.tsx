import Link from "next/link";
import { buttonClass, Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="min-h-dvh flex items-center justify-center p-md">
      <div className="glass-panel rounded-lg p-lg w-full max-w-[420px] flex flex-col items-center gap-md text-center">
        <Logo size={56} />
        <p className="font-display text-display-lg text-primary" dir="ltr">
          404
        </p>
        <h1 className="font-display text-headline-sm">الصفحة غير موجودة</h1>
        <p className="text-body-md text-on-surface-variant">الرابط غير صحيح أو الصفحة لم تعد متاحة.</p>
        <Link href="/" className={buttonClass("primary")}>
          الذهاب لصفحتي الرئيسية
        </Link>
      </div>
    </main>
  );
}
