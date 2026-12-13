import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

/** Shown to everyone while maintenance mode is on (§19); the Super Admin gets a link to turn it off. */
export async function MaintenanceBanner({ isAdmin }: { isAdmin: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("maintenance_status");
  const status = data as { on: boolean; message: string } | null;
  if (!status?.on) return null;
  return (
    <div role="status" className="border-b border-warning/40 bg-warning/15 px-md lg:px-xl py-sm text-label-lg text-on-surface">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-sm">
        <p>
          <strong>النظام في وضع الصيانة.</strong>{" "}
          {status.message || (isAdmin ? "المستخدمون يستطيعون القراءة ومتابعة البلاغات فقط." : "يمكنك متابعة بلاغاتك والقراءة فقط حتى انتهاء الصيانة.")}
        </p>
        {isAdmin && (
          <Link href="/admin/settings/maintenance" className="underline">
            إعدادات الصيانة
          </Link>
        )}
      </div>
    </div>
  );
}
