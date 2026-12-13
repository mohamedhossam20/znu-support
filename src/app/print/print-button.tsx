"use client";

import { useEffect, useRef } from "react";
import { logPrintAction } from "@/lib/export/actions";

/**
 * Opens the browser's print dialog ("Save as PDF"). The export is logged once, whether the
 * dialog was opened by this button or by Ctrl+P.
 */
export function PrintButton({ kind, filters, rows }: { kind: string; filters: Record<string, string | string[]>; rows: number }) {
  const logged = useRef(false);
  useEffect(() => {
    const log = () => {
      if (logged.current) return;
      logged.current = true;
      void logPrintAction(kind, filters, rows);
    };
    window.addEventListener("beforeprint", log);
    return () => window.removeEventListener("beforeprint", log);
  }, [kind, filters, rows]);
  return (
    <button type="button" onClick={() => window.print()}>
      طباعة / حفظ PDF
    </button>
  );
}
