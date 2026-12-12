import type { Metadata } from "next";
import { Card, PageTitle } from "@/components/ui";

export const metadata: Metadata = { title: "لوحة تحكم الفني" };

export default function Dashboard() {
  return (
    <>
      <PageTitle title="لوحة تحكم الفني" />
      <Card>
        <p className="text-body-md text-on-surface-variant">البلاغات المسندة إليك ستظهر هنا.</p>
      </Card>
    </>
  );
}
