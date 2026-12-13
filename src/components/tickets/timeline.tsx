import { formatDateTime } from "@/lib/tickets/types";
import { cx } from "@/components/ui";

export type TimelineItem = {
  at: string;
  title: string;
  /** Who did it, shown after the time. */
  actor?: string | null;
  /** Free text written by a person (clarification, new description, reason). */
  body?: string | null;
  tone?: "info" | "success" | "warning" | "error" | "neutral";
};

const DOT = {
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
  neutral: "bg-outline",
} as const;

/** The ticket timeline (Planning §17.3), newest last. */
export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="flex flex-col">
      {items.map((item, i) => (
        <li key={i} className="relative flex gap-sm pb-md last:pb-0">
          <div className="flex flex-col items-center">
            <span className={cx("mt-1.5 h-3 w-3 shrink-0 rounded-full", DOT[item.tone ?? "neutral"])} aria-hidden="true" />
            {i < items.length - 1 && <span className="mt-xxs w-px flex-1 bg-outline" aria-hidden="true" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-label-lg text-on-surface">{item.title}</p>
            <p className="text-label-md text-on-surface-variant">
              {formatDateTime(item.at)}
              {item.actor ? ` · ${item.actor}` : ""}
            </p>
            {item.body && (
              <p className="mt-xxs whitespace-pre-wrap break-words rounded-sm bg-surface-high px-sm py-xs text-body-md">{item.body}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
