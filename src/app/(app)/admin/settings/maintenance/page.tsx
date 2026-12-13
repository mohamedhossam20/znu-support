import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Alert, Card, PageSkeleton, PageTitle } from "@/components/ui";
import { MaintenanceForm } from "@/components/admin-forms";

export const metadata: Metadata = { title: "وضع الصيانة" };

/** Maintenance mode (§19): everyone but the Super Admin can only read and follow tickets. */
async function Maintenance() {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { data } = await supabase.rpc("maintenance_status");
  const status = (data ?? { on: false, message: "" }) as { on: boolean; message: string };

  return (
    <>
      <PageTitle
        title="وضع الصيانة"
        description="أثناء الصيانة لا يستطيع أحد غيرك إنشاء بلاغ أو تعديل أي بيانات. القراءة ومتابعة البلاغات تظل متاحة."
      />
      <Card className="flex flex-col gap-md max-w-[720px]">
        {status.on ? (
          <Alert tone="warning">وضع الصيانة يعمل الآن.</Alert>
        ) : (
          <Alert tone="info">النظام يعمل بشكل طبيعي.</Alert>
        )}
        <MaintenanceForm on={status.on} message={status.message} />
      </Card>
    </>
  );
}

export default function MaintenancePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Maintenance />
    </Suspense>
  );
}
