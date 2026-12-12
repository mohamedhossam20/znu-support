"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}>
      طباعة / حفظ PDF
    </button>
  );
}
