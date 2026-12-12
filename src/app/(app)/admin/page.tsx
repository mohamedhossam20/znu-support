import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "لوحة تحكم المشرف العام" };

export default function Dashboard() {
  return (
    <>
      <PageTitle title="لوحة تحكم المشرف العام" />
      <Card>
        <p className="text-body-md text-on-surface-variant">مؤشرات البلاغات ستظهر هنا بعد مرحلة البلاغات.</p>
      </Card>
    </>
  );
}
