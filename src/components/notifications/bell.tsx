"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { browserClient, type RealtimeConfig } from "@/lib/supabase/browser";
import { markAllReadAction, openNotificationAction } from "@/lib/notifications/actions";
import type { NotificationRow } from "@/lib/notifications/load";
import { formatDateTime } from "@/lib/tickets/types";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";
import { playChime, soundEnabled, unlockAudio } from "@/components/notifications/sound";

/**
 * Header bell (DESIGN.md §4): unread count and the latest notifications. New ones arrive at
 * once over Realtime; staff hear a chime (§13.1), and the page data refreshes so lists stay current.
 */
export function NotificationBell({
  userId,
  withSound,
  unread: initialUnread,
  recent: initialRecent,
  realtime,
}: {
  realtime: RealtimeConfig;
  userId: string;
  withSound: boolean;
  unread: number;
  recent: NotificationRow[];
}) {
  const router = useRouter();
  const { url: realtimeUrl, anonKey: realtimeKey } = realtime;
  const [unread, setUnread] = useState(initialUnread);
  const [recent, setRecent] = useState(initialRecent);
  const [open, setOpen] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  // The server's numbers win whenever the page is refreshed or navigated.
  const [seen, setSeen] = useState({ unread: initialUnread, recent: initialRecent });
  if (seen.unread !== initialUnread || seen.recent !== initialRecent) {
    setSeen({ unread: initialUnread, recent: initialRecent });
    setUnread(initialUnread);
    setRecent(initialRecent);
  }

  useEffect(() => {
    if (!withSound) return;
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [withSound]);

  useEffect(() => {
    const supabase = browserClient({ url: realtimeUrl, anonKey: realtimeKey });
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let stopped = false;
    // Realtime must carry the user's token, or RLS hides every row: the client asks the server for it.
    void supabase.realtime.setAuth().then(() => {
      if (stopped) return;
      channel = supabase
        // A fresh name each time: channel() returns an existing channel with the same name, even one being removed.
        .channel(`notifications:${userId}:${crypto.randomUUID()}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
          (payload) => {
            const row = payload.new as NotificationRow;
            setUnread((n) => n + 1);
            setRecent((list) => [row, ...list.filter((r) => r.id !== row.id)].slice(0, 8));
            setAnnounce(row.title);
            if (withSound && soundEnabled()) playChime();
            router.refresh();
          },
        )
        .subscribe();
    });
    return () => {
      stopped = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [userId, withSound, router, realtimeUrl, realtimeKey]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={unread > 0 ? `الإشعارات، ${unread} غير مقروء` : "الإشعارات"}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-sm border border-outline bg-surface-high text-on-surface-variant hover:text-on-surface"
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="absolute -top-1 -left-1 min-w-5 rounded-full bg-error px-1 text-center text-label-sm leading-5 text-on-error">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      <div aria-live="polite" className="sr-only">
        {announce && `إشعار جديد: ${announce}`}
      </div>
      {open && (
        <div className="absolute left-0 top-12 z-30 w-[min(360px,calc(100vw-2rem))] rounded-md border border-outline bg-surface-container shadow-lg">
          <div className="flex items-center justify-between gap-sm border-b border-outline px-md py-sm">
            <span className="text-label-lg">الإشعارات</span>
            {unread > 0 && (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    await markAllReadAction();
                    setUnread(0);
                    setRecent((list) => list.map((r) => ({ ...r, is_read: true })));
                  })
                }
                className="text-label-md text-primary hover:underline disabled:opacity-60"
              >
                تحديد الكل كمقروء
              </button>
            )}
          </div>
          {recent.length === 0 ? (
            <p className="px-md py-lg text-center text-body-md text-on-surface-variant">لا توجد إشعارات.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto">
              {recent.map((n) => (
                <li key={n.id} className="border-b border-outline last:border-0">
                  <form action={openNotificationAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <button
                      type="submit"
                      className={cx("flex w-full flex-col gap-xxs px-md py-sm text-start hover:bg-surface-high", !n.is_read && "bg-primary-container/30")}
                    >
                      <span className="flex items-center gap-xs text-label-lg text-on-surface">
                        {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="غير مقروء" />}
                        {n.title}
                      </span>
                      {n.body && <span className="text-body-sm text-on-surface-variant">{n.body}</span>}
                      <span className="text-label-sm text-on-surface-variant">{formatDateTime(n.created_at)}</span>
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <Link href="/notifications" onClick={() => setOpen(false)} className="block border-t border-outline px-md py-sm text-center text-label-lg text-primary hover:bg-surface-high">
            كل الإشعارات والإعدادات
          </Link>
        </div>
      )}
    </div>
  );
}
