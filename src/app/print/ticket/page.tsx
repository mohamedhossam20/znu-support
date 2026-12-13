import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import {
  PRIORITY_LABELS,
  REPORTER_STATUS_LABELS,
  TICKET_NUMBER_RE,
  formatDateTime,
  normalizeTicketNumber,
  type ReporterTicket,
} from "@/lib/tickets/types";
import { Logo } from "@/components/ui";
import { PrintButton } from "../print-button";
import styles from "../print.module.css";

export const metadata: Metadata = { title: "بلاغ للطباعة" };

/** The reporter's own ticket as PDF (OPN-16): the same data the tracking page shows. */
async function TicketSheet({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("reporter");
  const raw = (await searchParams).number;
  const number = normalizeTicketNumber(typeof raw === "string" ? raw : "");
  let t: ReporterTicket | null = null;
  if (TICKET_NUMBER_RE.test(number)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("get_my_ticket", { p_number: number });
    t = (data as ReporterTicket | null) ?? null;
  }
  if (!t) return <p className={styles.empty}>البلاغ غير موجود.</p>;

  return (
    <div className={styles.page} dir="rtl">
      <div className={styles.toolbar}>
        <p className={styles.meta}>اختر «حفظ بصيغة PDF» من نافذة الطباعة.</p>
        <PrintButton kind="ticket" filters={{ number: t.ticket_number }} rows={1} />
      </div>
      <header className={styles.head}>
        <Logo size={44} />
        <div>
          <h1>
            بلاغ رقم <span dir="ltr">{t.ticket_number}</span>
          </h1>
          <p className={styles.meta}>ZNU Technical Support · طُبع في {formatDateTime(new Date().toISOString())}</p>
        </div>
      </header>
      <dl className={styles.details}>
        <div>
          <dt>الحالة</dt>
          <dd>{REPORTER_STATUS_LABELS[t.status]}</dd>
        </div>
        <div>
          <dt>الأولوية</dt>
          <dd>{PRIORITY_LABELS[t.priority]}</dd>
        </div>
        <div>
          <dt>المكان</dt>
          <dd>
            {t.building} · {t.floor} · {t.location}
          </dd>
        </div>
        <div>
          <dt>تاريخ البلاغ</dt>
          <dd>{formatDateTime(t.created_at)}</dd>
        </div>
        <div>
          <dt>نوع العطل</dt>
          <dd>{t.categories.join("، ")}</dd>
        </div>
        <div>
          <dt>الفني</dt>
          <dd>{t.technician ?? "لم يُسند بعد"}</dd>
        </div>
        <div className={styles.wide}>
          <dt>الوصف</dt>
          <dd>{t.description ?? "بدون وصف"}</dd>
        </div>
        {t.cancel_reason && (
          <div className={styles.wide}>
            <dt>سبب الإلغاء</dt>
            <dd>{t.cancel_reason}</dd>
          </div>
        )}
      </dl>
      <h2>سجل البلاغ</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>الوقت</th>
            <th>الحدث</th>
            <th>التفاصيل</th>
          </tr>
        </thead>
        <tbody>
          {t.timeline.map((e, i) => (
            <tr key={i}>
              <td>{formatDateTime(e.at)}</td>
              <td>
                {e.kind === "created"
                  ? "تم استلام البلاغ"
                  : e.kind === "status"
                    ? REPORTER_STATUS_LABELS[e.status]
                    : e.kind === "clarification"
                      ? "توضيح"
                      : "تعديل الوصف"}
                {e.by_admin ? " (المشرف العام)" : ""}
              </td>
              <td>{"body" in e ? (e.body ?? "") : (e.reason ?? "")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PrintTicketPage({ searchParams }: PageProps<"/print/ticket">) {
  return (
    <Suspense fallback={<p className={styles.empty}>جارٍ التجهيز…</p>}>
      <TicketSheet searchParams={searchParams} />
    </Suspense>
  );
}
