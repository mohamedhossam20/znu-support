"use client";

import { useActionState } from "react";
import type { ActionState } from "@/lib/errors";
import { previewImportAction } from "@/lib/import/actions";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

/** Step 1: upload the file. The server reads it and opens the preview. */
export function UploadForm({ entity }: { entity: string }) {
  const [state, action] = useActionState<ActionState, FormData>(previewImportAction, {});
  const error = state.fieldErrors?.file;
  return (
    <form action={action} className="flex flex-col gap-md">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <input type="hidden" name="entity" value={entity} />
      <div className="flex flex-col gap-xxs">
        <label htmlFor="import-file" className="text-label-lg">
          ملف Excel (‎.xlsx، 2 ميجابايت بحد أقصى)
        </label>
        <input
          id="import-file"
          name="file"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "import-file-error" : undefined}
          className="rounded-sm border border-field-border bg-surface-high p-sm text-body-md file:me-sm file:rounded-xs file:border-0 file:bg-primary file:px-sm file:py-xxs file:text-on-primary"
        />
        {error && (
          <p id="import-file-error" className="text-label-md text-error">
            {error}
          </p>
        )}
      </div>
      <div>
        <SubmitButton pendingText="جارٍ قراءة الملف…">رفع ومعاينة</SubmitButton>
      </div>
    </form>
  );
}
