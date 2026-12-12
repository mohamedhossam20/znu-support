"use client";

import { useState } from "react";
import { SelectField, Alert } from "@/components/ui";

export type PickerData = {
  buildings: { id: string; name: string }[];
  floors: { id: string; buildingId: string; name: string }[];
  locations: { id: string; floorId: string; name: string }[];
};

/**
 * Building → floor → location (Planning §6.5, DESIGN.md "cascading location lists").
 * Each list waits for the previous one. A location coming from a QR scan is preselected.
 */
export function LocationPicker({ data, initialLocationId }: { data: PickerData; initialLocationId?: string }) {
  const initial = data.locations.find((l) => l.id === initialLocationId);
  const initialFloor = initial ? data.floors.find((f) => f.id === initial.floorId) : undefined;
  const [buildingId, setBuildingId] = useState(initialFloor?.buildingId ?? "");
  const [floorId, setFloorId] = useState(initialFloor?.id ?? "");
  const [locationId, setLocationId] = useState(initial?.id ?? "");
  const fromQr = Boolean(initial) && locationId === initial?.id;

  const floors = data.floors.filter((f) => f.buildingId === buildingId);
  const locations = data.locations.filter((l) => l.floorId === floorId);

  return (
    <div className="flex flex-col gap-md">
      {fromQr && <Alert tone="success">تم التعرف على الموقع تلقائيًا من كود الـ QR.</Alert>}
      <SelectField
        label="المبنى"
        name="buildingId"
        value={buildingId}
        onChange={(e) => {
          setBuildingId(e.target.value);
          setFloorId("");
          setLocationId("");
        }}
      >
        <option value="">— اختر المبنى —</option>
        {data.buildings.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="الدور"
        name="floorId"
        value={floorId}
        disabled={!buildingId}
        onChange={(e) => {
          setFloorId(e.target.value);
          setLocationId("");
        }}
      >
        <option value="">— اختر الدور —</option>
        {floors.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="الموقع"
        name="locationId"
        value={locationId}
        disabled={!floorId}
        onChange={(e) => setLocationId(e.target.value)}
      >
        <option value="">— اختر الموقع —</option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </SelectField>
    </div>
  );
}
