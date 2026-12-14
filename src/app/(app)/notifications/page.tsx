import type { Metadata } from "next";
import { supabaseConfig } from "@/lib/supabase/config";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { loadNotifications, loadSettings } from "@/lib/notifications/load";
import { markAllReadAction, openNotificationAction } from "@/lib/notifications/actions";
import { formatDateTime } from "@/lib/tickets/types";
import { Card, PageSkeleton, PageTitle, buttonClass, cx } from "@/components/ui";
import { PreferenceList, PushSetting, SoundSetting } from "@/components/notifications/settings";

export const metadata: Metadata = { title: "الإشعارات" };

/** Notification center (Planning §13): separate from the ticket timeline and the audit log. */
async function Center({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const filter = (await searchParams).filter === "unread" ? "unread" : "all";
  const [rows, settings] = await Promise.all([loadNotifications(filter), loadSettings()]);
  const tab = (value: "all" | "unread", label: string) => (
    <Link
      href={value === "all" ? "/notifications" : "/notifications?filter=unread"}
      aria-current={filter === value ? "page" : undefined}
      className={cx("rounded-sm px-md py-xs text-label-lg", filter === value ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant hover:bg-surface-high")}
    >
      {label}
    </Link>
  );

  return (
    <>
      <PageTitle
        title="الإشعارات"
        description="الإشعارات المقروءة تُحذف تلقائيًا بعد 30 يومًا، وغير المقروءة تبقى حتى تقرأها."
        actions={
          <form action={markAllReadAction}>
            <button type="submit" className={buttonClass("secondary")}>
              تحديد الكل كمقروء
            </button>
          </form>
        }
      />
      <div className="grid gap-lg xl:grid-cols-[1fr_380px]">
        <Card className="flex flex-col gap-md">
          <nav aria-label="تصفية الإشعارات" className="flex gap-xs">
            {tab("all", "الكل")}
            {tab("unread", "غير المقروءة")}
          </nav>
          {rows.length === 0 ? (
            <p className="py-xl text-center text-body-md text-on-surface-variant">
              {filter === "unread" ? "لا توجد إشعارات غير مقروءة." : "لا توجد إشعارات."}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-outline">
              {rows.map((n) => (
                <li key={n.id}>
                  <form action={openNotificationAction}>
                    <input type="hidden" name="id" value={n.id} />
                    <button
                      type="submit"
                      className={cx("flex w-full flex-col gap-xxs rounded-sm px-sm py-sm text-start hover:bg-surface-high", !n.is_read && "bg-primary-container/30")}
                    >
                      <span className="flex items-center gap-xs text-label-lg">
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
        </Card>
        <div className="flex flex-col gap-lg">
          <Card className="flex flex-col gap-sm">
            <h2 className="text-title-md">أنواع الإشعارات</h2>
            <p className="text-body-sm text-on-surface-variant">الاختيارية مفعّلة من البداية، والإجبارية لا يمكن إيقافها.</p>
            <PreferenceList settings={settings} />
          </Card>
          <Card className="flex flex-col gap-sm">
            <h2 className="text-title-md">إشعارات المتصفح (Push)</h2>
            <PushSetting publicKey={supabaseConfig.vapidPublicKey} />
          </Card>
          {user.role !== "reporter" && (
            <Card className="flex flex-col gap-sm">
              <h2 className="text-title-md">الصوت</h2>
              <SoundSetting />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default function NotificationsPage(props: PageProps<"/notifications">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Center searchParams={props.searchParams} />
    </Suspense>
  );
}
