import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/tickets/types";
import { Alert, Badge, Card, PageSkeleton, PageTitle, buttonClass } from "@/components/ui";
import { CreateBackupButton, DeleteBackupButton, RestoreConfirm, RestoreUpload } from "@/components/backup/backup-forms";

export const metadata: Metadata = { title: "النسخ الاحتياطي والاستعادة" };

type BackupRow = {
  id: string;
  file_name: string;
  size_bytes: number;
  checksum: string;
  app_version: string;
  created_by_name: string | null;
  created_at: string;
  restored_at: string | null;
};

type RestoreRow = {
  id: string;
  file_name: string;
  checksum: string;
  size_bytes: number;
  status: string;
  manifest: {
    created_at: string;
    created_by: string;
    app_version: string;
    schema_version: string;
    counts: Record<string, number>;
  };
};

const formatSize = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** What the admin sees in the preview (§20.3 step 4), out of the 35 tables. */
const PREVIEW_COUNTS: Array<[string, string]> = [
  ["public.profiles", "المستخدمون"],
  ["public.tickets", "البلاغات"],
  ["public.buildings", "المباني"],
  ["public.locations", "المواقع"],
  ["public.org_units", "الكليات والإدارات"],
  ["public.audit_logs", "سجل التدقيق"],
];

function Preview({ restore, currentSchema }: { restore: RestoreRow; currentSchema: string }) {
  const m = restore.manifest;
  const compatible = m.schema_version === currentSchema;
  const open = restore.status === "preview";
  return (
    <div className="flex flex-col gap-sm rounded-sm border border-outline bg-surface-container-high/70 p-md">
      <Alert tone="success">تم التحقق من سلامة الملف وفك تشفيره (SHA-256 سليم).</Alert>
      {compatible ? (
        <Alert tone="success">النسخة متوافقة مع إصدار قاعدة البيانات الحالي.</Alert>
      ) : (
        <Alert tone="error">
          النسخة من إصدار مختلف لقاعدة البيانات (<span dir="ltr">{m.schema_version}</span> والحالي{" "}
          <span dir="ltr">{currentSchema}</span>)، ولا يمكن استعادتها على هذا الإصدار.
        </Alert>
      )}
      <dl className="grid grid-cols-2 gap-xs text-label-md">
        <dt className="text-on-surface-variant">اسم الملف</dt>
        <dd dir="ltr" className="text-left">{restore.file_name}</dd>
        <dt className="text-on-surface-variant">تاريخ النسخة</dt>
        <dd>{formatDateTime(m.created_at)}</dd>
        <dt className="text-on-surface-variant">أنشأها</dt>
        <dd>{m.created_by}</dd>
        <dt className="text-on-surface-variant">إصدار النظام وقت النسخة</dt>
        <dd dir="ltr" className="text-left tabular-nums">{m.app_version}</dd>
        <dt className="text-on-surface-variant">الحجم</dt>
        <dd dir="ltr" className="text-left tabular-nums">{formatSize(restore.size_bytes)}</dd>
        {PREVIEW_COUNTS.map(([key, label]) => (
          <div key={key} className="contents">
            <dt className="text-on-surface-variant">{label}</dt>
            <dd className="tabular-nums">{(m.counts[key] ?? 0).toLocaleString("ar-EG")}</dd>
          </div>
        ))}
      </dl>
      {open ? (
        <RestoreConfirm id={restore.id} canRestore={compatible} />
      ) : (
        <Alert tone="info">تم إغلاق عملية الاستعادة هذه. ارفع الملف مرة أخرى للبدء من جديد.</Alert>
      )}
    </div>
  );
}

async function Backup({ searchParams }: { searchParams: PageProps<"/admin/settings/backup">["searchParams"] }) {
  await requireRole("super_admin");
  const params = await searchParams;
  const restoreId = typeof params.restore === "string" && /^[0-9a-f-]{36}$/.test(params.restore) ? params.restore : null;
  const supabase = await createClient();
  const [{ data: backups }, restore, schema] = await Promise.all([
    supabase
      .from("backup_metadata")
      .select("id, file_name, size_bytes, checksum, app_version, created_by_name, created_at, restored_at")
      .order("created_at", { ascending: false }),
    restoreId
      ? supabase.from("backup_restores").select("id, file_name, checksum, size_bytes, status, manifest").eq("id", restoreId).maybeSingle()
      : Promise.resolve({ data: null }),
    createAdminClient().rpc("backup_schema_version"),
  ]);
  const list = (backups ?? []) as BackupRow[];
  const keyMissing = !process.env.BACKUP_ENCRYPTION_KEY;

  return (
    <>
      <PageTitle
        title="النسخ الاحتياطي والاستعادة"
        description="نسخة كاملة بصيغة ZIP مشفّرة، فيها كل البيانات وحسابات الدخول، تُحفظ على السيرفر ويمكن تنزيلها واستعادتها."
        actions={<CreateBackupButton />}
      />
      {keyMissing && <Alert tone="error">مفتاح تشفير النسخ (BACKUP_ENCRYPTION_KEY) غير مضبوط على السيرفر، فلا يمكن إنشاء نسخة أو استعادتها.</Alert>}
      <Alert tone="info">
        النسخة مشفّرة بمفتاح السيرفر، ولا تُفتح إلا على سيرفر عليه نفس المفتاح. احتفظ بنسخة من المفتاح في مكان آمن خارج السيرفر.
        النسخ لا تُحذف تلقائيًا.
      </Alert>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <Card className="lg:col-span-7 flex flex-col gap-md">
          <div className="flex items-center justify-between border-b border-outline pb-sm">
            <h2 className="font-display text-headline-sm">النسخ المحفوظة على السيرفر</h2>
            <span className="text-label-md text-on-surface-variant tabular-nums">{list.length} نسخة</span>
          </div>
          {list.length === 0 && <p className="text-body-md text-on-surface-variant">لا توجد نسخ بعد.</p>}
          <ul className="flex flex-col gap-sm">
            {list.map((b) => (
              <li
                key={b.id}
                className="rounded-sm border border-outline bg-surface-container-high/70 p-md flex flex-col sm:flex-row sm:items-center justify-between gap-sm"
              >
                <div className="flex flex-col gap-xxs min-w-0">
                  <span dir="ltr" className="font-display text-label-lg text-right truncate">{b.file_name}</span>
                  <div className="flex flex-wrap items-center gap-x-md gap-y-xxs text-label-md text-on-surface-variant">
                    <span dir="ltr" className="tabular-nums">{formatSize(b.size_bytes)}</span>
                    <span>{formatDateTime(b.created_at)}</span>
                    {b.created_by_name && <span>{b.created_by_name}</span>}
                    <span dir="ltr" className="tabular-nums">v{b.app_version}</span>
                    {b.restored_at && <Badge tone="info">استُعيدت {formatDateTime(b.restored_at)}</Badge>}
                  </div>
                  <span dir="ltr" className="text-label-sm text-on-surface-variant text-right font-mono truncate" title="SHA-256">
                    {b.checksum.slice(0, 16)}…
                  </span>
                </div>
                <div className="flex gap-xs shrink-0">
                  <a href={`/backup/download/${b.id}`} className={buttonClass("secondary")} download>
                    تنزيل (‎.zip)
                  </a>
                  <DeleteBackupButton id={b.id} fileName={b.file_name} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-5 flex flex-col gap-md">
          <h2 className="font-display text-headline-sm">استعادة نسخة احتياطية</h2>
          {/* OPN-19: restore from a computer only. */}
          <p className="lg:hidden text-body-md">استعادة النسخة متاحة من الكمبيوتر فقط. افتح هذه الصفحة من جهاز كمبيوتر.</p>
          <div className="hidden lg:flex flex-col gap-md">
            {restore.data ? (
              <Preview restore={restore.data as RestoreRow} currentSchema={String(schema.data ?? "")} />
            ) : (
              <RestoreUpload />
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

export default function BackupPage({ searchParams }: PageProps<"/admin/settings/backup">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Backup searchParams={searchParams} />
    </Suspense>
  );
}
