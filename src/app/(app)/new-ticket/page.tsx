import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Card, PageSkeleton, PageTitle, Alert } from "@/components/ui";
import { LocationPicker, type PickerData } from "@/components/locations/location-picker";

export const metadata: Metadata = { title: "إبلاغ عن عطل" };

/**
 * Phase 2 part of the "new ticket" screen: choosing the location, from a QR scan or by hand.
 * The rest of the form (issue categories, description, sending) is Phase 3.
 */
async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const params = await searchParams;
  const supabase = await createClient();

  // Only active places are offered. QR codes themselves stay hidden (resolve_qr only).
  const [{ data: b }, { data: f }, { data: l }] = await Promise.all([
    supabase.from("buildings").select("id, name").eq("is_active", true).order("name"),
    supabase.from("floors").select("id, building_id, name, level").eq("is_active", true).order("level"),
    supabase.from("locations").select("id, floor_id, name").eq("is_active", true).order("name").limit(5000),
  ]);
  const buildingIds = new Set((b ?? []).map((x) => x.id));
  const floors = (f ?? []).filter((x) => buildingIds.has(x.building_id));
  const floorIds = new Set(floors.map((x) => x.id));

  const data: PickerData = {
    buildings: (b ?? []).map((x) => ({ id: x.id, name: x.name })),
    floors: floors.map((x) => ({ id: x.id, buildingId: x.building_id, name: x.name })),
    locations: (l ?? []).filter((x) => floorIds.has(x.floor_id)).map((x) => ({ id: x.id, floorId: x.floor_id, name: x.name })),
  };
  const initial = typeof params.location === "string" ? params.location : undefined;

  return (
    <>
      <PageTitle title="إبلاغ عن عطل" description="اختر مكان العطل." />
      <Card className="max-w-[640px] flex flex-col gap-md">
        <LocationPicker data={data} initialLocationId={initial} />
        <Alert tone="info">باقي نموذج البلاغ (نوع العطل والوصف والإرسال) هيتضاف في المرحلة القادمة.</Alert>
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
