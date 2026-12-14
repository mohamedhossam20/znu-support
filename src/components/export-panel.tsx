import { buttonClass } from "@/components/ui";
import { EXPORT_MAX_ROWS } from "@/lib/export/limits";

type Col = { key: string; label: string };

/**
 * Export box (§15.6): pick the columns and dates, then download Excel or open a printable PDF.
 * A plain GET form, so the file carries exactly the filters on screen. `hidden` are the page's
 * current filters; the dates here override theirs.
 */
export function ExportPanel({
  kind,
  columns,
  hidden = {},
  from = "",
  to = "",
  datesRequired = false,
  title = "تصدير",
}: {
  kind: string;
  columns: Col[];
  hidden?: Record<string, string>;
  from?: string;
  to?: string;
  datesRequired?: boolean;
  title?: string;
}) {
  const id = `export-${kind}`;
  return (
    <details className="rounded-md border border-outline bg-surface-container p-md">
      <summary className="cursor-pointer text-label-lg">{title}</summary>
      <form method="get" action={`/export/${kind}`} className="mt-md flex flex-col gap-md">
        {Object.entries(hidden)
          .filter(([k, v]) => v && k !== "from" && k !== "to")
          .map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        <fieldset className="flex flex-col gap-xs">
          <legend className="text-label-lg mb-xs">الأعمدة (اترك الكل بدون تحديد لتصدير كل الأعمدة)</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-xs">
            {columns.map((c) => (
              <label key={c.key} className="flex items-center gap-xs text-body-md">
                <input type="checkbox" name="cols" value={c.key} className="h-4 w-4" />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
          <label htmlFor={`${id}-from`} className="flex flex-col gap-xxs text-label-lg">
            من تاريخ
            <input id={`${id}-from`} type="date" name="from" defaultValue={from} required={datesRequired} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
          <label htmlFor={`${id}-to`} className="flex flex-col gap-xxs text-label-lg">
            إلى تاريخ
            <input id={`${id}-to`} type="date" name="to" defaultValue={to} required={datesRequired} className="h-10 w-full min-w-0 rounded-sm border border-field-border bg-surface-high px-sm text-body-md" />
          </label>
        </div>
        <p className="text-label-md text-on-surface-variant">
          يُصدَّر بحد أقصى {EXPORT_MAX_ROWS} صف، وتُسجَّل كل عملية تصدير في سجل التدقيق.
        </p>
        <div className="flex flex-wrap gap-xs">
          <button type="submit" className={buttonClass("primary")}>
            تنزيل Excel
          </button>
          <button type="submit" formAction={`/print/${kind}`} formTarget="_blank" className={buttonClass("secondary")}>
            فتح نسخة PDF للطباعة
          </button>
        </div>
      </form>
    </details>
  );
}
