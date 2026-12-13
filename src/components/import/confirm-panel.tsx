"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelImportAction, confirmImportAction, type ConfirmResult, type Credential } from "@/lib/import/actions";
import { buildXlsx } from "@/lib/export/xlsx";
import { Alert, Button } from "@/components/ui";

function downloadCredentials(list: Credential[]) {
  const file = buildXlsx({
    sheetName: "بيانات الدخول",
    header: ["رقم الصف", "الاسم", "اسم المستخدم", "البريد الإلكتروني", "كلمة المرور المؤقتة", "رابط البريد"],
    rows: list.map((c) => [c.row, c.fullName, c.username, c.email, c.password, c.emailSent ? "أُرسل" : "لم يُرسل"]),
  });
  const url = URL.createObjectURL(new Blob([file.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `بيانات-الدخول-${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Steps 9–13: explicit confirmation, then the summary. */
export function ConfirmPanel({ batchId, accepted, isUsers }: { batchId: string; accepted: number; isUsers: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ConfirmResult>();
  const [confirming, setConfirming] = useState(false);

  if (result?.summary) {
    const s = result.summary;
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="success">
          تم الاستيراد: أُضيف {s.inserted}، وتم تجاهل {s.ignored} مكرر، ورُفض {s.rejected}.
        </Alert>
        {result.credentials && result.credentials.length > 0 && (
          <Alert tone="warning">
            تم تنزيل ملف بيانات الدخول ({result.credentials.length} حساب). <strong>هذا الملف لن يظهر مرة أخرى ولا يُحفظ في النظام</strong>،
            احفظه في مكان آمن وسلّم كل مستخدم بياناته فقط. وصل لكل مستخدم كمان رابط على بريده لاختيار كلمة سر بنفسه.
            {result.credentials.some((c) => !c.emailSent) && " بعض الرسائل لم تُرسل، ويمكن إعادة إرسالها من شاشة المستخدمين."}
          </Alert>
        )}
        <div className="flex flex-wrap gap-xs">
          {result.credentials && result.credentials.length > 0 && (
            <Button variant="secondary" onClick={() => downloadCredentials(result.credentials!)}>
              تنزيل ملف بيانات الدخول مرة أخرى
            </Button>
          )}
          <Button onClick={() => router.refresh()}>عرض نتيجة كل صف</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-md">
      {result?.message && <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>}
      {accepted === 0 ? (
        <Alert tone="info">لا توجد صفوف صالحة للإضافة في هذا الملف.</Alert>
      ) : confirming ? (
        <Alert tone="warning">
          سيتم إضافة {accepted} صف جديد. لن يتم تعديل أو حذف أي بيانات موجودة.
          {isUsers && " سيتم إنشاء الحسابات وإرسال رابط لكل بريد، وتنزيل ملف كلمات السر مرة واحدة فقط."}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-xs">
        {accepted > 0 &&
          (confirming ? (
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await confirmImportAction(batchId);
                  if (r.credentials?.length) downloadCredentials(r.credentials);
                  setResult(r);
                  setConfirming(false);
                })
              }
            >
              {pending ? "جارٍ الاستيراد… لا تغلق الصفحة" : `تأكيد إضافة ${accepted} صف`}
            </Button>
          ) : (
            <Button onClick={() => setConfirming(true)}>متابعة للتأكيد</Button>
          ))}
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await cancelImportAction(batchId);
              if (r.ok) router.refresh();
              else setResult(r);
            })
          }
        >
          إلغاء الاستيراد
        </Button>
      </div>
    </div>
  );
}
