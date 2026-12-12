import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "لوحة تحكم المهندس" };

export default function Dashboard() {
  return (
    <>
      <PageTitle title="لوحة تحكم المهندس" />
      <Card>
        <p className="text-body-md text-on-surface-variant">التصعيدات وتوزيع البلاغات ستظهر هنا.</p>
      </Card>
    </>
  );
}
