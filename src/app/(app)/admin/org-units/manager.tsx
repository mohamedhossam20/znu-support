"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "@/lib/errors";
import { Alert, Badge, Button, Field, SelectField } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveOrgUnitAction } from "./actions";

export type OrgUnitRow = { id: string; name: string; type: "college" | "administration"; isActive: boolean };

const TYPE_LABEL = { college: "كلية", administration: "إدارة" } as const;

function UnitForm({ unit, onDone }: { unit?: OrgUnitRow; onDone: () => void }) {
  const [state, action] = useActionState<ActionState, FormData>(async (prev, fd) => {
    const r = await saveOrgUnitAction(prev, fd);
    if (r.ok) onDone();
    return r;
  }, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-sm rounded-sm border border-outline p-sm" noValidate>
      {state.message && !state.ok && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="id" value={unit?.id ?? ""} />
      <Field label="الاسم" name="name" defaultValue={unit?.name} required error={state.fieldErrors?.name} className="grow min-w-[220px]" />
      <SelectField label="النوع" name="type" defaultValue={unit?.type ?? "college"} error={state.fieldErrors?.type}>
        <option value="college">كلية</option>
        <option value="administration">إدارة</option>
      </SelectField>
      <label className="flex h-11 items-center gap-xs text-label-lg">
        <input type="checkbox" name="isActive" defaultChecked={unit?.isActive ?? true} className="h-5 w-5 accent-accent" />
        مفعّلة
      </label>
      <SubmitButton>حفظ</SubmitButton>
      <Button variant="text" onClick={onDone}>
        إلغاء
      </Button>
    </form>
  );
}

export function OrgUnitsManager({ rows }: { rows: OrgUnitRow[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  return (
    <div className="flex flex-col gap-md">
      {editing === "new" ? <UnitForm onDone={() => setEditing(null)} /> : <Button className="self-start" onClick={() => setEditing("new")}>إضافة كلية أو إدارة</Button>}
      {rows.length === 0 && <p className="text-body-md text-on-surface-variant">لا توجد كليات أو إدارات بعد.</p>}
      <ul className="flex flex-col divide-y divide-outline">
        {rows.map((u) =>
          editing === u.id ? (
            <li key={u.id} className="py-sm">
              <UnitForm unit={u} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <li key={u.id} className="flex items-center justify-between gap-sm py-sm">
              <div className="flex items-center gap-sm">
                <span className="text-label-lg">{u.name}</span>
                <Badge tone="neutral">{TYPE_LABEL[u.type]}</Badge>
                {!u.isActive && <Badge tone="error">موقوفة</Badge>}
              </div>
              <Button variant="secondary" onClick={() => setEditing(u.id)}>
                تعديل
              </Button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
