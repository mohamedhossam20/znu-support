import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { EXPORT_MAX_ROWS, isExportKind, loadDataset } from "@/lib/export/datasets";
import { formatDateTime } from "@/lib/tickets/types";
import { Logo } from "@/components/ui";
import { PrintButton } from "../print-button";
import styles from "../print.module.css";

export const metadata: Metadata = { title: "تقرير للطباعة" };

/**
 * PDF export (§15.6): an Arabic, right-to-left page the browser saves as PDF
 * (TECH_STACK_PROPOSAL: server PDF libraries shape Arabic poorly).
 */
async function Report({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { kind } = await params;
  if (!isExportKind(kind)) notFound();
  const user = await requireUser();
  const supabase = await createClient();
  const data = await loadDataset(kind, supabase, user, await searchParams);
  if (!data) redirect("/403");

  return (
    <div className={styles.page} dir="rtl">
      <div className={styles.toolbar}>
        <p className={styles.meta}>اختر «حفظ بصيغة PDF» من نافذة الطباعة.</p>
        <PrintButton kind={kind} filters={data.filters} rows={data.rows.length} />
      </div>
      <header className={styles.head}>
        <Logo size={44} />
        <div>
          <h1>{data.title}</h1>
          <p className={styles.meta}>
            ZNU Technical Support · {data.rows.length} صف · أُعدّ بواسطة {user.fullName} في {formatDateTime(new Date().toISOString())}
          </p>
        </div>
      </header>
      {data.truncated && <p className={styles.warning}>عدد الصفوف أكبر من {EXPORT_MAX_ROWS}. ضيّق الفلاتر أو المدة لعرض الباقي.</p>}
      {data.rows.length === 0 ? (
        <p className={styles.empty}>لا توجد بيانات بهذه الفلاتر.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              {data.header.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c ?? ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function PrintPage({ params, searchParams }: PageProps<"/print/[kind]">) {
  return (
    <Suspense fallback={<p className={styles.empty}>جارٍ تجهيز التقرير…</p>}>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}
