import Link from "next/link";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Alert, Card, PageTitle, Badge, cx } from "@/components/ui";
import { BUILDING_TYPE_LABELS, type AdminLocation, type Building, type Floor } from "@/lib/locations/types";
import { BuildingButton, BuildingPanel } from "./locations-manager";

/**
 * Buildings, floors, locations and QR (Planning §6.3). One screen for the Super Admin
 * and the engineer (DSN-03); the database checks the role on every write.
 */
export async function LocationsPage({
  basePath,
  searchParams,
}: {
  basePath: "/admin/locations" | "/engineer/locations";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireRole("super_admin", "engineer");
  const params = await searchParams;
  const supabase = await createClient();

  const [{ data: b }, { data: units }] = await Promise.all([
    supabase.from("buildings").select("id, code, name, type, org_unit_id, is_active").order("name"),
    supabase.from("org_units").select("id, name, is_active").order("name"),
  ]);
  const buildings: Building[] = (b ?? []).map((x) => ({
    id: x.id,
    code: x.code,
    name: x.name,
    type: x.type,
    orgUnitId: x.org_unit_id ?? "",
    isActive: x.is_active,
  }));
  const orgUnits = (units ?? []).map((u) => ({ id: u.id, name: u.name, active: u.is_active }));

  const wanted = typeof params.building === "string" ? params.building : "";
  const selected = buildings.find((x) => x.id === wanted) ?? buildings.find((x) => x.isActive) ?? buildings[0];

  let floors: Floor[] = [];
  let locations: AdminLocation[] = [];
  let users: { id: string; name: string }[] = [];
  if (selected) {
    const [{ data: f }, { data: l }, { data: p }] = await Promise.all([
      supabase.from("floors").select("id, building_id, name, level, is_active").eq("building_id", selected.id).order("level"),
      supabase.rpc("admin_list_locations", { p_building_id: selected.id }),
      supabase.from("profiles").select("id, full_name").eq("is_active", true).order("full_name").limit(1000),
    ]);
    floors = (f ?? []).map((x) => ({ id: x.id, buildingId: x.building_id, name: x.name, level: x.level, isActive: x.is_active }));
    locations = (l ?? []).map((x: Record<string, unknown>) => ({
      id: String(x.id),
      floorId: String(x.floor_id),
      floorName: String(x.floor_name),
      name: String(x.name),
      type: x.type as AdminLocation["type"],
      isActive: Boolean(x.is_active),
      code: String(x.code),
      token: String(x.token),
      workstationUserId: x.workstation_user_id ? String(x.workstation_user_id) : "",
      workstationUserName: x.workstation_user_name ? String(x.workstation_user_name) : "",
    }));
    users = (p ?? []).map((x) => ({ id: x.id, name: x.full_name }));
  }

  return (
    <>
      <PageTitle
        title="المباني والمواقع وQR"
        description="كل موقع له QR ثابت. تعديل الاسم أو نقله لدور آخر لا يغيّر الكود ولا الرابط."
        actions={<BuildingButton orgUnits={orgUnits} />}
      />

      {params.deleted === "1" && (
        <div className="mb-md">
          <Alert tone="success">تم حذف المبنى نهائيًا.</Alert>
        </div>
      )}
      {buildings.length === 0 ? (
        <Card>
          <p className="text-body-md text-on-surface-variant">لا توجد مبانٍ بعد. ابدأ بإضافة مبنى.</p>
        </Card>
      ) : (
        <div className="flex flex-col gap-md">
          <nav aria-label="المباني" className="flex flex-wrap gap-xs">
            {buildings.map((x) => (
              <Link
                key={x.id}
                href={`${basePath}?building=${x.id}`}
                aria-current={x.id === selected?.id ? "page" : undefined}
                className={cx(
                  "inline-flex items-center gap-xs rounded-full border px-md py-xs text-label-lg",
                  x.id === selected?.id ? "border-accent bg-accent/15 text-on-surface" : "border-outline text-on-surface-variant",
                )}
              >
                <span dir="ltr">{x.code}</span>
                <span>{x.name}</span>
                {!x.isActive && <Badge tone="error">مؤرشف</Badge>}
              </Link>
            ))}
          </nav>

          {selected && (
            <BuildingPanel
              key={selected.id}
              building={selected}
              typeLabel={BUILDING_TYPE_LABELS[selected.type]}
              floors={floors}
              locations={locations}
              orgUnits={orgUnits}
              users={users}
              canDelete={me.role === "super_admin"}
            />
          )}
        </div>
      )}
    </>
  );
}
