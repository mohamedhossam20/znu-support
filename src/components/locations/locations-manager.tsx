"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import type { ActionState } from "@/lib/errors";
import {
  createLocationsAction,
  deleteBuildingAction,
  saveBuildingAction,
  saveFloorAction,
  updateLocationAction,
  type CreateLocationsState,
} from "@/lib/locations/actions";
import {
  BUILDING_TYPE_LABELS,
  BUILDING_TYPES,
  LOCATION_TYPE_LABELS,
  TYPES_BY_BUILDING,
  type AdminLocation,
  type Building,
  type Floor,
  type LocationType,
} from "@/lib/locations/types";
import { Alert, Badge, Button, Card, Field, SelectField, buttonClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Modal } from "@/components/modal";
import { Icon } from "@/components/icons";

type Option = { id: string; name: string; active?: boolean };

/** Runs a server action and closes the dialog when it succeeds. */
function useDialogAction(
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>,
  onSuccess: () => void,
) {
  return useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await action(prev, fd);
    if (r.ok) onSuccess();
    return r;
  }, {});
}

function ActiveBox({ defaultChecked, label }: { defaultChecked: boolean; label: string }) {
  return (
    <label className="flex items-center gap-xs text-label-lg">
      <input type="checkbox" name="isActive" defaultChecked={defaultChecked} className="h-5 w-5 accent-accent" />
      {label}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

function BuildingForm({ building, orgUnits, onDone }: { building?: Building; orgUnits: Option[]; onDone: () => void }) {
  const [state, action] = useDialogAction(saveBuildingAction, onDone);
  const v = (k: string, saved?: string) => state.values?.[k] ?? saved ?? "";
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="id" value={building?.id ?? ""} />
      {building ? (
        <p className="text-label-lg text-on-surface-variant">
          كود المبنى: <span dir="ltr" className="font-mono">{building.code}</span> (ثابت لأنه مطبوع على ملصقات الـ QR)
        </p>
      ) : (
        <Field
          label="كود المبنى"
          name="code"
          ltr
          required
          defaultValue={v("code")}
          error={state.fieldErrors?.code}
          hint="حروف إنجليزية وأرقام، مثل ENG. يظهر في كل أكواد المبنى (ZNU-QR-ENG-204) ولا يمكن تغييره بعد الحفظ."
        />
      )}
      <Field label="اسم المبنى" name="name" required defaultValue={v("name", building?.name)} error={state.fieldErrors?.name} />
      <SelectField label="نوع المبنى" name="type" defaultValue={v("type", building?.type ?? "educational")} error={state.fieldErrors?.type}>
        {BUILDING_TYPES.map((t) => (
          <option key={t} value={t}>
            {BUILDING_TYPE_LABELS[t]}
          </option>
        ))}
      </SelectField>
      <SelectField label="الكلية أو الإدارة (اختياري)" name="orgUnitId" defaultValue={v("orgUnitId", building?.orgUnitId)}>
        <option value="">— بدون —</option>
        {orgUnits
          .filter((u) => u.active || u.id === building?.orgUnitId)
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
      </SelectField>
      <ActiveBox defaultChecked={building?.isActive ?? true} label="مفعّل (إلغاء التفعيل يؤرشف المبنى ويوقف كل أكواد الـ QR فيه)" />
      <SubmitButton>حفظ</SubmitButton>
    </form>
  );
}

export function BuildingButton({ orgUnits }: { orgUnits: Option[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>إضافة مبنى</Button>
      <Modal open={open} onOpenChange={setOpen} title="إضافة مبنى">
        {open && <BuildingForm orgUnits={orgUnits} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

/** LOC-01. The page that comes back no longer has this building, so it says that it was deleted. */
function DeleteBuilding({ building, places, onCancel }: { building: Building; places: number; onCancel: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [isPending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      const r = await deleteBuildingAction(building.id);
      if (r.ok) router.replace("/admin/locations?deleted=1");
      else setError(r.message);
    });
  return (
    <div className="flex flex-col gap-md">
      {error && <Alert tone="error">{error}</Alert>}
      <p className="text-body-md">
        حذف مبنى «{building.name}» نهائيًا؟ تتحذف معاه كل أدواره ومواقعه ({places})، وملصقات الـ QR المطبوعة ليه تقف، ولا يمكن
        استرجاعه. البلاغات القديمة تبقى محفوظة باسم المكان. لو عايز توقفه مؤقتًا بس، ألغِ تفعيله من «تعديل المبنى».
      </p>
      <div className="flex flex-wrap gap-xs">
        <Button variant="danger" disabled={isPending} onClick={run}>
          حذف نهائي
        </Button>
        <Button variant="secondary" disabled={isPending} onClick={onCancel}>
          رجوع
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Floors
// ---------------------------------------------------------------------------

function FloorForm({ buildingId, floor, onDone }: { buildingId: string; floor?: Floor; onDone: () => void }) {
  const [state, action] = useDialogAction(saveFloorAction, onDone);
  const v = (k: string, saved?: string) => state.values?.[k] ?? saved ?? "";
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="id" value={floor?.id ?? ""} />
      <input type="hidden" name="buildingId" value={buildingId} />
      <Field label="اسم الدور" name="name" required defaultValue={v("name", floor?.name)} error={state.fieldErrors?.name} hint="مثل: الدور الأرضي، الدور الثاني" />
      <Field
        label="رقم الدور (للترتيب)"
        name="level"
        type="number"
        ltr
        defaultValue={v("level", String(floor?.level ?? 0))}
        error={state.fieldErrors?.level}
        hint="الأرضي 0، والبدروم -1"
      />
      <ActiveBox defaultChecked={floor?.isActive ?? true} label="مفعّل" />
      <SubmitButton>حفظ</SubmitButton>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

function CreateLocationsForm({
  building,
  floors,
  onDone,
}: {
  building: Building;
  floors: Floor[];
  onDone: () => void;
}) {
  const [state, action] = useActionState<CreateLocationsState, FormData>(createLocationsAction, {});
  const v = (k: string, saved?: string) => state.values?.[k] ?? saved ?? "";
  const types = TYPES_BY_BUILDING[building.type];

  if (state.ok && state.created) {
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="success">{state.message}</Alert>
        <ul className="flex flex-wrap gap-xs">
          {state.created.map((c) => (
            <li key={c} dir="ltr" className="rounded-xs border border-outline px-xs py-xxs font-mono text-label-md">
              {c}
            </li>
          ))}
        </ul>
        <Button onClick={onDone}>تم</Button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <SelectField label="الدور" name="floorId" defaultValue={v("floorId", floors.find((f) => f.isActive)?.id)} error={state.fieldErrors?.floorId}>
        {floors
          .filter((f) => f.isActive)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
      </SelectField>
      <SelectField label="نوع المواقع" name="type" defaultValue={v("type", types[0])} error={state.fieldErrors?.type}>
        {types.map((t) => (
          <option key={t} value={t}>
            {LOCATION_TYPE_LABELS[t as LocationType]}
          </option>
        ))}
      </SelectField>
      <div className="flex flex-col gap-xxs">
        <label htmlFor="lines" className="text-label-lg">
          المواقع (موقع في كل سطر)
        </label>
        <textarea
          id="lines"
          name="lines"
          rows={7}
          defaultValue={v("lines")}
          aria-invalid={Boolean(state.fieldErrors?.lines)}
          aria-describedby="lines-help"
          className="rounded-sm bg-surface-high px-sm py-xs text-body-md border border-field-border"
          placeholder={"قاعة 204 | 204\nمدرج 1 | A1\nكمبيوتر شؤون العاملين"}
        />
        {state.fieldErrors?.lines ? (
          <p id="lines-help" className="text-label-md text-error">
            {state.fieldErrors.lines}
          </p>
        ) : (
          <p id="lines-help" className="text-label-md text-on-surface-variant">
            لو الموقع له رقم موجود (قاعة أو مدرج أو معمل) اكتبه بعد علامة | . لو مالوش رقم (زي أجهزة المبنى الإداري)
            سيبه فاضي، والنظام هيرقّمه لوحده. الكود النهائي بيبقى ZNU-QR-{building.code}-الرقم.
          </p>
        )}
      </div>
      <SubmitButton>إضافة وإنشاء أكواد QR</SubmitButton>
    </form>
  );
}

function EditLocationForm({
  location,
  floors,
  users,
  onDone,
}: {
  location: AdminLocation;
  floors: Floor[];
  users: Option[];
  onDone: () => void;
}) {
  const [state, action] = useDialogAction(updateLocationAction, onDone);
  const v = (k: string, saved?: string) => state.values?.[k] ?? saved ?? "";
  const [type, setType] = useState<LocationType>((state.values?.type as LocationType) ?? location.type);
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="id" value={location.id} />
      <p className="text-label-lg text-on-surface-variant">
        الكود: <span dir="ltr" className="font-mono">{location.code}</span> (ثابت)
      </p>
      <Field label="اسم الموقع" name="name" required defaultValue={v("name", location.name)} error={state.fieldErrors?.name} />
      <SelectField label="النوع" name="type" value={type} onChange={(e) => setType(e.target.value as LocationType)}>
        {Object.entries(LOCATION_TYPE_LABELS).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </SelectField>
      <SelectField label="الدور" name="floorId" defaultValue={v("floorId", location.floorId)}>
        {floors
          .filter((f) => f.isActive || f.id === location.floorId)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
      </SelectField>
      {type === "workstation" && (
        <SelectField
          label="مستخدم محطة العمل (اختياري، لا يظهر على الملصق)"
          name="workstationUserId"
          defaultValue={v("workstationUserId", location.workstationUserId)}
        >
          <option value="">— بدون —</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </SelectField>
      )}
      <ActiveBox defaultChecked={location.isActive} label="مفعّل (إلغاء التفعيل يؤرشف الموقع ويوقف الـ QR بتاعه)" />
      <SubmitButton>حفظ</SubmitButton>
    </form>
  );
}

// ---------------------------------------------------------------------------

type Dialog =
  | { kind: "building" }
  | { kind: "delete" }
  | { kind: "floor"; floor?: Floor }
  | { kind: "create" }
  | { kind: "location"; location: AdminLocation }
  | null;

export function BuildingPanel({
  building,
  typeLabel,
  floors,
  locations,
  orgUnits,
  users,
  canDelete,
}: {
  building: Building;
  typeLabel: string;
  floors: Floor[];
  locations: AdminLocation[];
  orgUnits: Option[];
  users: Option[];
  canDelete: boolean;
}) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const activeFloors = floors.filter((f) => f.isActive);

  return (
    <Card className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-start justify-between gap-md">
        <div>
          <h2 className="font-display text-headline-sm">{building.name}</h2>
          <p className="text-label-lg text-on-surface-variant">
            <span dir="ltr" className="font-mono">{building.code}</span> · {typeLabel} · {locations.length} موقع
            {!building.isActive && " · مؤرشف"}
          </p>
        </div>
        <div className="flex flex-wrap gap-xs">
          <Button variant="secondary" onClick={() => setDialog({ kind: "building" })}>
            تعديل المبنى
          </Button>
          {locations.some((l) => l.isActive) && (
            <a className={buttonClass("secondary")} href={`/labels?building=${building.id}`} target="_blank" rel="noopener">
              <Icon name="qr" size={16} />
              طباعة كل الملصقات
            </a>
          )}
          {canDelete && (
            <Button variant="danger" onClick={() => setDialog({ kind: "delete" })}>
              حذف المبنى
            </Button>
          )}
        </div>
      </div>

      <section aria-labelledby="floors-title" className="flex flex-col gap-sm">
        <div className="flex items-center justify-between">
          <h3 id="floors-title" className="text-title-md">الأدوار</h3>
          <Button variant="secondary" onClick={() => setDialog({ kind: "floor" })}>
            إضافة دور
          </Button>
        </div>
        {floors.length === 0 ? (
          <p className="text-body-md text-on-surface-variant">أضف دورًا واحدًا على الأقل قبل إضافة المواقع.</p>
        ) : (
          <ul className="flex flex-wrap gap-xs">
            {floors.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setDialog({ kind: "floor", floor: f })}
                  className="inline-flex items-center gap-xs rounded-full border border-outline px-md py-xs text-label-lg"
                  aria-label={`تعديل ${f.name}`}
                >
                  {f.name}
                  {!f.isActive && <Badge tone="error">مؤرشف</Badge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="locations-title" className="flex flex-col gap-sm">
        <div className="flex items-center justify-between">
          <h3 id="locations-title" className="text-title-md">المواقع</h3>
          {activeFloors.length > 0 && <Button onClick={() => setDialog({ kind: "create" })}>إضافة مواقع</Button>}
        </div>
        {locations.length === 0 ? (
          <p className="text-body-md text-on-surface-variant">لا توجد مواقع في هذا المبنى بعد.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-outline">
            {locations.map((l) => (
              <li key={l.id} className="flex flex-col gap-xs py-sm md:flex-row md:items-center md:justify-between">
                <div className="min-w-0">
                  <p className="text-label-lg">
                    {l.name} {!l.isActive && <Badge tone="error">مؤرشف</Badge>}
                  </p>
                  <p className="text-label-md text-on-surface-variant">
                    <span dir="ltr" className="font-mono">{l.code}</span> · {LOCATION_TYPE_LABELS[l.type]} · {l.floorName}
                    {l.workstationUserName && ` · ${l.workstationUserName}`}
                  </p>
                </div>
                <div className="flex gap-xs">
                  <Button variant="secondary" onClick={() => setDialog({ kind: "location", location: l })}>
                    تعديل
                  </Button>
                  {l.isActive && (
                    <a className={buttonClass("secondary")} href={`/labels?location=${l.id}`} target="_blank" rel="noopener">
                      الملصق
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal open={dialog?.kind === "building"} onOpenChange={(o) => !o && close()} title="تعديل المبنى">
        {dialog?.kind === "building" && <BuildingForm building={building} orgUnits={orgUnits} onDone={close} />}
      </Modal>
      <Modal open={dialog?.kind === "delete"} onOpenChange={(o) => !o && close()} title="حذف المبنى نهائيًا">
        {dialog?.kind === "delete" && <DeleteBuilding building={building} places={locations.length} onCancel={close} />}
      </Modal>
      <Modal open={dialog?.kind === "floor"} onOpenChange={(o) => !o && close()} title={dialog?.kind === "floor" && dialog.floor ? "تعديل الدور" : "إضافة دور"}>
        {dialog?.kind === "floor" && <FloorForm buildingId={building.id} floor={dialog.floor} onDone={close} />}
      </Modal>
      <Modal open={dialog?.kind === "create"} onOpenChange={(o) => !o && close()} title="إضافة مواقع">
        {dialog?.kind === "create" && <CreateLocationsForm building={building} floors={floors} onDone={close} />}
      </Modal>
      <Modal open={dialog?.kind === "location"} onOpenChange={(o) => !o && close()} title="تعديل الموقع">
        {dialog?.kind === "location" && <EditLocationForm location={dialog.location} floors={floors} users={users} onDone={close} />}
      </Modal>
    </Card>
  );
}
