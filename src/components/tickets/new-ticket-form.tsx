"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { createTicketAction, type CreateTicketState } from "@/lib/tickets/actions";
import type { DuplicateIssue } from "@/lib/tickets/types";
import { Alert, Button, Field, TextAreaField, buttonClass, cx } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { CopyRow } from "@/components/copy-row";
import { LocationPicker, type PickerData } from "@/components/locations/location-picker";

type Category = { id: string; name: string };
type ReporterOption = { username: string; fullName: string };

type Props = {
  picker: PickerData;
  initialLocationId?: string;
  categories: Category[];
  /** Set for the admin only: they report on behalf of one of these (OPN-03). */
  reporters?: ReporterOption[];
};

/** The new ticket screen (44 / 45), with its success state (17) and the duplicate notice (Planning §8.5). */
export function NewTicketForm(props: Props) {
  const [round, setRound] = useState(0);
  return <TicketForm key={round} {...props} onAnother={() => setRound((r) => r + 1)} />;
}

function TicketForm({ picker, initialLocationId, categories, reporters, onAnother }: Props & { onAnother: () => void }) {
  const [state, action] = useActionState<CreateTicketState, FormData>(createTicketAction, {});
  const isAdmin = Boolean(reporters);

  if (state.ok) {
    return <Result number={state.ticketNumber ?? null} duplicates={state.duplicates ?? []} isAdmin={isAdmin} onAnother={onAnother} />;
  }

  const chosen = new Set((state.values?.categoryIds ?? "").split(",").filter(Boolean));
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-lg" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}

      {reporters && (
        <>
          <Field
            label="صاحب البلاغ"
            name="reporterUsername"
            list="reporters"
            ltr
            autoComplete="off"
            required
            defaultValue={state.values?.reporterUsername}
            error={errors.reporterUsername}
            hint="اكتب اسم المستخدم (Username) أو اختره من القائمة. البلاغ يُسجَّل باسمه وهو من يتابعه، ويُسجَّل أنك المنشئ."
          />
          <datalist id="reporters">
            {reporters.map((r) => (
              <option key={r.username} value={r.username}>
                {r.fullName}
              </option>
            ))}
          </datalist>
        </>
      )}

      <fieldset className="flex flex-col gap-md">
        <legend className="font-display text-body-lg font-bold mb-sm">1. مكان العطل</legend>
        <LocationPicker data={picker} initialLocationId={state.values?.locationId || initialLocationId} />
        {errors.locationId && <p className="text-label-md text-error">{errors.locationId}</p>}
      </fieldset>

      <fieldset className="flex flex-col gap-sm" aria-describedby={errors.categoryIds ? "categories-error" : undefined}>
        <legend className="font-display text-body-lg font-bold mb-sm">2. نوع العطل</legend>
        <p className="text-label-md text-on-surface-variant">اختر نوعًا واحدًا أو أكثر.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
          {categories.map((c) => (
            <label
              key={c.id}
              className={cx(
                "flex items-center gap-sm rounded-sm border px-sm min-h-12 cursor-pointer text-body-md",
                "has-[:checked]:border-accent has-[:checked]:bg-accent/10",
                errors.categoryIds ? "border-error" : "border-field-border",
              )}
            >
              <input type="checkbox" name="categoryIds" value={c.id} defaultChecked={chosen.has(c.id)} className="h-5 w-5 accent-accent" />
              {c.name}
            </label>
          ))}
        </div>
        {errors.categoryIds && (
          <p id="categories-error" className="text-label-md text-error">
            {errors.categoryIds}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="font-display text-body-lg font-bold mb-sm">3. الوصف (اختياري)</legend>
        <TextAreaField
          label="اكتب أي تفاصيل تساعد الفني"
          name="description"
          maxLength={2000}
          defaultValue={state.values?.description}
          error={errors.description}
          placeholder="مثال: البروجيكتور يعمل لكن لا تظهر صورة من اللابتوب."
        />
      </fieldset>

      <div>
        <SubmitButton pendingText="جارٍ الإرسال…">إرسال البلاغ</SubmitButton>
      </div>
    </form>
  );
}

function DuplicateList({ duplicates }: { duplicates: DuplicateIssue[] }) {
  return (
    <ul className="mt-xs flex flex-col gap-xxs">
      {duplicates.map((d) => (
        <li key={d.category_id}>
          {d.category_name}: مُبلّغ عنه في البلاغ المفتوح{" "}
          <span dir="ltr" className="font-mono">
            {d.ticket_number}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Result({
  number,
  duplicates,
  isAdmin,
  onAnother,
}: {
  number: string | null;
  duplicates: DuplicateIssue[];
  isAdmin: boolean;
  onAnother: () => void;
}) {
  if (!number) {
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="warning">
          <p className="font-bold">لم يتم إنشاء بلاغ جديد: كل الأعطال المختارة مُبلّغ عنها بالفعل في هذا الموقع، والفريق يتابعها.</p>
          <DuplicateList duplicates={duplicates} />
        </Alert>
        <div>
          <Button variant="secondary" onClick={onAnother}>
            رجوع لنموذج البلاغ
          </Button>
        </div>
      </div>
    );
  }

  const trackHref = isAdmin ? `/admin/tickets/${number}` : `/track?number=${number}`;
  return (
    <div className="flex flex-col gap-md">
      <Alert tone="success">
        <p className="font-bold">تم إرسال البلاغ بنجاح.</p>
        <p>احتفظ برقم البلاغ لمتابعته.</p>
      </Alert>
      <CopyRow label="رقم البلاغ" value={number} />
      {duplicates.length > 0 && (
        <Alert tone="info">
          <p className="font-bold">بعض الأعطال لم تُضف لأنها مُبلّغ عنها بالفعل:</p>
          <DuplicateList duplicates={duplicates} />
        </Alert>
      )}
      <div className="flex flex-wrap gap-sm">
        <Link href={trackHref} className={buttonClass("primary")}>
          متابعة البلاغ
        </Link>
        <Button variant="secondary" onClick={onAnother}>
          إبلاغ عن عطل آخر
        </Button>
      </div>
    </div>
  );
}
