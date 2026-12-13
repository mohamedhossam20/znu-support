import Link from "next/link";
import type { ReactNode } from "react";
import { Card, cx } from "@/components/ui";

/** A headline number (dataviz: a single figure is a tile, not a chart). */
export function StatTile({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: string; href?: string; tone?: "error" }) {
  const body = (
    <Card className={cx("flex h-full flex-col gap-xxs", href && "hover:border-primary")}>
      <span className="text-label-lg text-on-surface-variant">{label}</span>
      <span className={cx("font-display text-headline-md tabular-nums", tone === "error" ? "text-error" : "text-on-surface")}>{value}</span>
      {hint && <span className="text-label-md text-on-surface-variant">{hint}</span>}
    </Card>
  );
  return href ? (
    <Link href={href} className="block h-full rounded-md">
      {body}
    </Link>
  ) : (
    body
  );
}

/** One series, sorted: horizontal bars with the value as text beside each (no legend needed). */
export function BarList({ rows, empty }: { rows: { label: string; count: number }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-body-md text-on-surface-variant">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <ul className="flex flex-col gap-sm">
      {rows.map((r) => (
        <li key={r.label} className="flex flex-col gap-xxs" title={`${r.label}: ${r.count}`}>
          <div className="flex justify-between gap-sm text-body-sm">
            <span className="text-on-surface">{r.label}</span>
            <span className="tabular-nums text-on-surface-variant">{r.count}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-high">
            <div className="h-2 rounded-full bg-primary" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Tickets per day: thin columns from a shared baseline, hover shows the day; a table for screen readers. */
export function DayColumns({ rows }: { rows: { day: string; count: number }[] }) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  const fmt = (d: string) => new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d));
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex h-40 items-end gap-[2px]" aria-hidden="true" dir="ltr">
        {rows.map((r) => (
          <div key={r.day} className="group relative flex h-full flex-1 items-end" title={`${fmt(r.day)}: ${r.count}`}>
            <div
              className="w-full rounded-t-[4px] bg-primary group-hover:bg-accent"
              style={{ height: r.count ? `${Math.max((r.count / max) * 100, 3)}%` : "1px", opacity: r.count ? 1 : 0.3 }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-label-sm text-on-surface-variant" dir="ltr">
        <span>{rows[0] && fmt(rows[0].day)}</span>
        <span>{rows.at(-1) && fmt(rows.at(-1)!.day)}</span>
      </div>
      <table className="sr-only">
        <caption>عدد البلاغات في كل يوم</caption>
        <tbody>
          {rows.map((r) => (
            <tr key={r.day}>
              <th scope="row">{fmt(r.day)}</th>
              <td>{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function formatMinutes(m: number | null): string {
  if (m === null || m === undefined) return "—";
  if (m < 60) return `${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} س ${m % 60} د`;
  return `${Math.floor(h / 24)} يوم ${h % 24} س`;
}
