import { SubmitButton } from "@/components/submit-button";

/** Search box: a plain GET form, so the number stays in the address. */
export function TrackForm({ number }: { number?: string }) {
  return (
    <form action="/track" className="flex flex-wrap items-end gap-sm">
      <div className="flex flex-col gap-xxs flex-1 min-w-[220px]">
        <label htmlFor="track-number" className="text-label-lg">
          رقم البلاغ
        </label>
        <input
          id="track-number"
          name="number"
          dir="ltr"
          required
          defaultValue={number}
          placeholder="ZNU-2026-000001"
          autoComplete="off"
          className="h-11 w-full rounded-sm bg-surface-high px-sm text-left font-mono text-body-md border border-field-border"
        />
      </div>
      <SubmitButton pendingText="جارٍ البحث…">عرض البلاغ</SubmitButton>
    </form>
  );
}
