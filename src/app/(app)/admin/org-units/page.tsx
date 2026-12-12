import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { Card, PageTitle } from "@/components/ui";
import { OrgUnitsManager, type OrgUnitRow } from "./manager";

export const metadata: Metadata = { title: "الكليات والإدارات" };

async function OrgUnitsContent() {
  const supabase = await createClient();
  const { data } = await supabase.from("org_units").select("id, name, type, is_active").order("type").order("name");
  const rows: OrgUnitRow[] = (data ?? []).map((u) => ({ id: u.id, name: u.name, type: u.type, isActive: u.is_active }));
  return (
    <>
      <PageTitle title="الكليات والإدارات" description="مطلوبة لحسابات مقدمي البلاغ. الاستيراد من Excel يأتي في مرحلة لاحقة." />
      <Card>
        <OrgUnitsManager rows={rows} />
      </Card>
    </>
  );
}

export default function OrgUnitsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OrgUnitsContent />
    </Suspense>
  );
}
