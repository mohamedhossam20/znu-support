import type { IconName } from "@/lib/roles";

/** A small inline SVG set (Material Symbols shapes), so no icon font is downloaded. */
const PATHS: Record<IconName | "logout" | "menu" | "close" | "sun" | "moon" | "copy" | "lock", string> = {
  home: "M4 21V9l8-6 8 6v12h-6v-7h-4v7H4Z",
  users:
    "M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4Zm8 0c-.3 0-.7 0-1.1.1 1.2.9 2.1 2.1 2.1 3.9v3h7v-3c0-2.7-5.3-4-8-4Z",
  building: "M3 21V7l9-4 9 4v14h-7v-5h-4v5H3Zm5-9h2v-2H8v2Zm6 0h2v-2h-2v2Z",
  qr: "M3 11V3h8v8H3Zm2-2h4V5H5v4Zm-2 12v-8h8v8H3Zm2-2h4v-4H5v4Zm8-8V3h8v8h-8Zm2-2h4V5h-4v4Zm4 12v-2h2v2h-2Zm-6-6v-2h2v2h-2Zm2 2v-2h2v2h-2Zm-2 2v-2h2v2h-2Zm2 2v-2h2v2h-2Zm2-2v-2h2v2h-2Zm0-4v-2h2v2h-2Zm2 2v-2h2v2h-2Z",
  account:
    "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-10 1.7-10 5v3h20v-3c0-3.3-6.7-5-10-5Z",
  ticket: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4V7Z",
  search: "m19.6 21-6.3-6.3A6.5 6.5 0 1 1 15 13.3l6.3 6.3-1.7 1.4ZM9.5 14a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z",
  add: "M11 19v-6H5v-2h6V5h2v6h6v2h-6v6h-2Z",
  history: "M12 21q-3.5 0-6.1-2.3T3 13h2q.4 2.7 2.4 4.4T12 19q2.9 0 5-2t2-5q0-2.9-2-5t-5-2q-1.7 0-3.2.8T6.3 8H9v2H3V4h2v2.4q1.3-1.6 3.1-2.5T12 3q1.9 0 3.5.7t2.9 1.9q1.2 1.2 1.9 2.9T21 12q0 1.9-.7 3.5t-1.9 2.9q-1.2 1.2-2.9 1.9T12 21Zm2.8-4.8L11 12.4V7h2v4.6l3.2 3.2-1.4 1.4Z",
  schedule: "M5 22q-.8 0-1.4-.6T3 20V6q0-.8.6-1.4T5 4h1V2h2v2h8V2h2v2h1q.8 0 1.4.6T21 6v14q0 .8-.6 1.4T19 22H5Zm0-2h14V10H5v10Zm2-6v-2h10v2H7Zm0 4v-2h7v2H7Z",
  settings:
    "M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.7 7.7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.7 7.7 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.7 7.7 0 0 0 1.7 1L11 21h4l.4-2.9a7.7 7.7 0 0 0 1.7-1l2.5 1 2-3.5-2.2-1.6ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z",
  logout: "M10 17v-2h6V9h-6V7h8v10h-8Zm-1-1-4-4 4-4 1.4 1.4L8.8 11H14v2H8.8l1.6 1.6L9 16Z",
  bell: "M4 19v-2h2v-7q0-2.1 1.3-3.7T10.5 4.2V3.5q0-.6.4-1.1T12 2q.6 0 1.1.4t.4 1.1v.7q2 .5 3.2 2.1T18 10v7h2v2H4Zm8 3q-.8 0-1.4-.6T10 20h4q0 .8-.6 1.4T12 22Z",
  menu: "M3 18v-2h18v2H3Zm0-5v-2h18v2H3Zm0-5V6h18v2H3Z",
  upload: "M11 16V7.8l-2.6 2.6L7 9l5-5 5 5-1.4 1.4L13 7.8V16h-2Zm-5 4q-.8 0-1.4-.6T4 18v-3h2v3h12v-3h2v3q0 .8-.6 1.4T18 20H6Z",
  chart: "M3 21v-2h18v2H3Zm1-4v-7h3v7H4Zm5 0V5h3v12H9Zm5 0V9h3v8h-3Zm5 0V3h3v14h-3Z",
  audit: "M12 22q-3.5-.9-5.7-4T4 11.1V5l8-3 8 3v6.1q0 3.8-2.3 6.9T12 22Zm-1-6 6-6-1.4-1.4-4.6 4.6-2.1-2.1L7.5 12.5 11 16Z",
  category: "M3 11V3h8v8H3Zm0 10v-8h8v8H3Zm10-10V3h8v8h-8Zm0 10v-8h8v8h-8ZM5 9h4V5H5v4Zm10 0h4V5h-4v4Zm0 10h4v-4h-4v4ZM5 19h4v-4H5v4Z",
  maintenance: "m21.7 18.6-9.1-9.1q.4-1.1.2-2.3T11.7 5q-1-1-2.4-1.3T6.6 4l3.1 3.1-2.6 2.6L4 6.6q-.4 1.3-.1 2.7T5.3 11.7q1 1 2.2 1.2t2.3-.2l9.1 9.1q.3.3.7.3t.7-.3l1.4-1.4q.3-.3.3-.7t-.3-.7Z",
  backup: "M6.5 20q-2.3 0-3.9-1.6T1 14.5q0-2 1.2-3.5t3.1-1.9q.6-2.4 2.6-3.9T12.4 3.7q2.9 0 4.9 2t2 4.9q1.7.2 2.8 1.5t1.1 3q0 1.9-1.3 3.2T18.5 20H13v-7.2l1.6 1.6L16 13l-4-4-4 4 1.4 1.4 1.6-1.6V20H6.5Z",
  version: "M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3L18.6 8 12 11.7 5.4 8 12 4.3ZM5 9.7l6 3.4v6.6l-6-3.3V9.7Zm8 10v-6.6l6-3.4v6.7l-6 3.3Z",
  close: "m6.4 19-1.4-1.4 5.6-5.6L5 6.4 6.4 5l5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19Z",
  sun: "M12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10ZM11 1h2v3h-2V1Zm0 19h2v3h-2v-3ZM1 11h3v2H1v-2Zm19 0h3v2h-3v-2ZM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4-2.1-2.1Zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4-2.1-2.1ZM18.4 4.2l1.4 1.4-2.1 2.1-1.4-1.4 2.1-2.1ZM6.3 16.3l1.4 1.4-2.1 2.1-1.4-1.4 2.1-2.1Z",
  moon: "M12 21a9 9 0 0 1-1-17.9A7 7 0 0 0 20.9 13 9 9 0 0 1 12 21Z",
  copy: "M9 18q-.8 0-1.4-.6T7 16V4q0-.8.6-1.4T9 2h9q.8 0 1.4.6T20 4v12q0 .8-.6 1.4T18 18H9Zm-4 4q-.8 0-1.4-.6T3 20V6h2v14h11v2H5Z",
  lock: "M6 22q-.8 0-1.4-.6T4 20V10q0-.8.6-1.4T6 8h1V6q0-2.1 1.5-3.6T12 1q2.1 0 3.6 1.5T17 6v2h1q.8 0 1.4.6T20 10v10q0 .8-.6 1.4T18 22H6Zm3-14h6V6q0-1.3-.9-2.1T12 3q-1.3 0-2.1.9T9 6v2Z",
};

export type AnyIcon = keyof typeof PATHS;

export function Icon({ name, size = 20, className }: { name: AnyIcon; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={className}>
      <path d={PATHS[name]} />
    </svg>
  );
}
