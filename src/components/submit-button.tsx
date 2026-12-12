"use client";

import { useFormStatus } from "react-dom";
import { buttonClass } from "@/components/ui";

/** Disables itself while the form is submitting, so a double click can't send twice. */
export function SubmitButton({
  children,
  pendingText = "جارٍ التنفيذ…",
  variant = "primary",
  className,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={buttonClass(variant, className)}>
      {pending ? pendingText : children}
    </button>
  );
}
