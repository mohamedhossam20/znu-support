import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Card, PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import type { PickerData } from "@/components/locations/location-picker";
import { NewTicketForm } from "@/components/tickets/new-ticket-form";

export const metadata: Metadata = { title: "إبلاغ عن عطل" };

/**
 * New ticket (Planning §8, screens 44 / 45). Reporters report for themselves; the admin
 * reports on behalf of a reporter (OPN-03). Technicians and engineers cannot (§8.1).
 */
async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireRole("reporter", "super_admin");
  const isAdmin = user.role === "super_admin";
  const params = await searchParams;
  const supabase = await createClient();

  // Only active places and categories are offered. QR codes themselves stay hidden (resolve_qr only).
  const [{ data: b }, { data: f }, { data: l }, { data: c }, reporters] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("is_active", true).order("name"),
    supabase.from("floors").select("id, building_id, name, level").eq("is_active", true).order("level"),
    supabase.from("locations").select("id, floor_id, name").eq("is_active", true).order("name").limit(5000),
    supabase.from("issue_categories").select("id, name").eq("is_active", true).order("sort_order"),
    isAdmin
      ? supabase
          .from("profiles")
          .select("username, full_name")
          .eq("role", "reporter")
          .eq("is_active", true)
          .order("full_name")
          .limit(5000)
          .then((r) => (r.data ?? []).map((p) => ({ username: p.username as string, fullName: p.full_name as string })))
      : Promise.resolve(undefined),
  ]);
  const buildingIds = new Set((b ?? []).map((x) => x.id));
  const floors = (f ?? []).filter((x) => buildingIds.has(x.building_id));
  const floorIds = new Set(floors.map((x) => x.id));

  const picker: PickerData = {
    buildings: (b ?? []).map((x) => ({ id: x.id, name: x.name })),
    floors: floors.map((x) => ({ id: x.id, buildingId: x.building_id, name: x.name })),
    locations: (l ?? []).filter((x) => floorIds.has(x.floor_id)).map((x) => ({ id: x.id, floorId: x.floor_id, name: x.name })),
  };
  const initial = typeof params.location === "string" ? params.location : undefined;
  // Next.js keeps a page left behind as it was: without a key, a new scan would show the old form.
  const scan = typeof params.scan === "string" ? params.scan : "";

  return (
    <>
      <PageTitle
        title={isAdmin ? "إنشاء بلاغ نيابةً عن مستخدم" : "إبلاغ عن عطل"}
        description={isAdmin ? "اختر صاحب البلاغ ثم مكان العطل ونوعه." : "اختر مكان العطل ونوعه، ثم أرسل البلاغ."}
        actions={
          <Link href="/scan" className={buttonClass("secondary")}>
            <Icon name="qr" />
            امسح كود المكان
          </Link>
        }
      />
      <Card className="max-w-[720px]">
        <NewTicketForm key={scan} picker={picker} initialLocationId={initial} categories={c ?? []} reporters={reporters} />
      </Card>
    </>
  );
}

export default function NewTicketPage({ searchParams }: PageProps<"/new-ticket">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewTicket searchParams={searchParams} />
    </Suspense>
  );
}
