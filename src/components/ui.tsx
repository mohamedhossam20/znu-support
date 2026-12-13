import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import Image from "next/image";

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "text" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:brightness-110",
  secondary: "border border-field-border text-on-surface hover:bg-surface-high",
  text: "text-primary hover:bg-surface-high",
  danger: "bg-error text-on-status hover:brightness-110",
};

export function buttonClass(variant: Variant = "primary", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-xs h-11 lg:h-10 px-md rounded-sm font-body text-label-lg",
    "transition duration-150 ease-standard disabled:opacity-60 disabled:cursor-not-allowed",
    VARIANTS[variant],
    extra,
  );
}

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={buttonClass(variant, className)} {...props} />;
}

type FieldProps = {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  ltr?: boolean;
} & InputHTMLAttributes<HTMLInputElement>;

export function Field({ label, name, error, hint, ltr, id, className, ...input }: FieldProps) {
  const fieldId = id ?? `f-${name}`;
  const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={cx("flex flex-col gap-xxs", className)}>
      <label htmlFor={fieldId} className="text-label-lg text-on-surface">
        {label}
      </label>
      <input
        id={fieldId}
        name={name}
        dir={ltr ? "ltr" : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          "h-11 w-full rounded-sm bg-surface-high px-sm text-body-md text-on-surface",
          "border placeholder:text-on-surface-variant/70",
          ltr && "text-left",
          error ? "border-error" : "border-field-border",
        )}
        {...input}
      />
      {error ? (
        <p id={`${fieldId}-error`} className="text-label-md text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="text-label-md text-on-surface-variant">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type TextAreaProps = {
  label: string;
  name: string;
  error?: string;
  hint?: string;
} & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function TextAreaField({ label, name, error, hint, id, className, rows = 4, ...area }: TextAreaProps) {
  const fieldId = id ?? `f-${name}`;
  const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={cx("flex flex-col gap-xxs", className)}>
      <label htmlFor={fieldId} className="text-label-lg text-on-surface">
        {label}
      </label>
      <textarea
        id={fieldId}
        name={name}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          "w-full rounded-sm bg-surface-high px-sm py-xs text-body-md text-on-surface border resize-y",
          "placeholder:text-on-surface-variant/70",
          error ? "border-error" : "border-field-border",
        )}
        {...area}
      />
      {error ? (
        <p id={`${fieldId}-error`} className="text-label-md text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="text-label-md text-on-surface-variant">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type SelectProps = {
  label: string;
  name: string;
  error?: string;
  children: ReactNode;
} & SelectHTMLAttributes<HTMLSelectElement>;

export function SelectField({ label, name, error, children, id, className, ...select }: SelectProps) {
  const fieldId = id ?? `f-${name}`;
  return (
    <div className={cx("flex flex-col gap-xxs", className)}>
      <label htmlFor={fieldId} className="text-label-lg text-on-surface">
        {label}
      </label>
      <select
        id={fieldId}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : undefined}
        className={cx(
          "h-11 w-full rounded-sm bg-surface-high px-sm text-body-md text-on-surface border",
          error ? "border-error" : "border-field-border",
        )}
        {...select}
      >
        {children}
      </select>
      {error && (
        <p id={`${fieldId}-error`} className="text-label-md text-error">
          {error}
        </p>
      )}
    </div>
  );
}

type Tone = "info" | "success" | "warning" | "error";
const TONES: Record<Tone, string> = {
  info: "border-info/40 bg-info/10 text-on-surface",
  success: "border-success/40 bg-success/10 text-on-surface",
  warning: "border-warning/40 bg-warning/10 text-on-surface",
  error: "border-error/40 bg-error/10 text-on-surface",
};

export function Alert({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("rounded-sm border px-sm py-xs text-label-lg", TONES[tone])}>
      {children}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("glass-panel rounded-md p-lg", className)}>{children}</section>;
}

export function Badge({ tone, children }: { tone: Tone | "neutral"; children: ReactNode }) {
  const map = {
    neutral: "bg-surface-highest text-on-surface-variant border-outline",
    info: "bg-info/15 text-info border-info/30",
    success: "bg-success/15 text-success border-success/30",
    warning: "bg-warning/15 text-warning border-warning/30",
    error: "bg-error/15 text-error border-error/30",
  } as const;
  return (
    <span className={cx("inline-flex items-center px-sm py-xxs rounded-full border text-label-md whitespace-nowrap", map[tone])}>
      {children}
    </span>
  );
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Image
      src="/logo.png"
      alt="شعار الجامعة"
      width={size}
      height={size}
      className="rounded-full ring-2 ring-accent/60"
      priority
    />
  );
}

export function PageTitle({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-md mb-lg">
      <div>
        <h1 className="font-display text-headline-sm lg:text-headline-md">{title}</h1>
        {description && <p className="mt-xxs text-body-md text-on-surface-variant">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** Placeholder shown while a page's data streams in (Cache Components: every data read sits in Suspense). */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="جارٍ التحميل" className="flex flex-col gap-md">
      <div className="h-9 w-64 rounded-sm bg-surface-high animate-pulse" />
      <div className="h-48 rounded-lg bg-surface-high animate-pulse" />
    </div>
  );
}
