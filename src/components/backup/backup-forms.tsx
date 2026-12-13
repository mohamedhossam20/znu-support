"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelRestoreAction, confirmRestoreAction, createBackupAction, deleteBackupAction } from "@/lib/backup/actions";
import type { ActionState } from "@/lib/errors";
import { Alert, Button, Field } from "@/components/ui";
import { Modal } from "@/components/modal";
import { Icon } from "@/components/icons";

export function CreateBackupButton() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionState>();
  return (
    <div className="flex flex-col items-end gap-xs">
      <Button disabled={pending} onClick={() => start(async () => setResult(await createBackupAction()))}>
        <Icon name="backup" />
        {pending ? "جارٍ إنشاء النسخة…" : "إنشاء نسخة احتياطية"}
      </Button>
      {result?.message && <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>}
    </div>
  );
}

export function DeleteBackupButton({ id, fileName }: { id: string; fileName: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionState>();
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        حذف
      </Button>
      <Modal open={open} onOpenChange={setOpen} title="حذف نسخة احتياطية">
        <div className="flex flex-col gap-md">
          <p className="text-body-md">
            سيتم حذف الملف <span dir="ltr">{fileName}</span> من السيرفر نهائيًا، ولا يمكن استرجاعه. احرص أن تكون معك نسخة أحدث.
          </p>
          {result?.message && <Alert tone="error">{result.message}</Alert>}
          <div className="flex justify-end gap-xs">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteBackupAction(id);
                  if (r.ok) setOpen(false);
                  else setResult(r);
                })
              }
            >
              {pending ? "جارٍ الحذف…" : "حذف نهائي"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Step 1: upload. The file is checked on the server; nothing is restored yet. */
export function RestoreUpload() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/backup/upload", {
        method: "POST",
        headers: { "Content-Type": "application/zip", "X-File-Name": encodeURIComponent(file.name) },
        body: file,
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) setError(body.error ?? "تعذر رفع الملف.");
      else router.push(`/admin/settings/backup?restore=${body.id}`);
    } catch {
      setError("تعذر رفع الملف. تأكد من الاتصال وحاول مرة أخرى.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-sm">
      <label className="rounded-md border-2 border-dashed border-outline bg-surface-container-high/50 p-lg flex flex-col items-center text-center gap-sm cursor-pointer">
        <Icon name="upload" />
        <span className="font-display text-label-lg">ارفع ملف النسخة الاحتياطية (‎.zip) للفحص</span>
        <span className="text-label-md text-on-surface-variant">لن تبدأ الاستعادة عند الرفع: يتم فحص السلامة والتوافق أولًا.</span>
        <span className="inline-flex items-center h-10 px-md rounded-sm border border-outline bg-surface-container text-label-md text-primary">
          {busy ? "جارٍ الرفع والفحص…" : "اختيار وفحص ملف ‎.zip"}
        </span>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </label>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** Steps 6–8: explicit confirmation (typed word), then the restore. */
export function RestoreConfirm({ id, canRestore }: { id: string; canRestore: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionState>();
  const [word, setWord] = useState("");

  return (
    <div className="flex flex-col gap-sm">
      {result?.message && !open && <Alert tone="error">{result.message}</Alert>}
      <div className="flex flex-wrap gap-xs">
        {canRestore && (
          <Button variant="danger" onClick={() => setOpen(true)}>
            بدء عملية الاستعادة
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await cancelRestoreAction(id);
              if (r.ok) router.push("/admin/settings/backup");
              else setResult(r);
            })
          }
        >
          إلغاء
        </Button>
      </div>
      <Modal open={open} onOpenChange={(o) => !pending && setOpen(o)} title="تحذير: استبدال البيانات الحالية">
        <div className="flex flex-col gap-md">
          <p className="text-body-md">
            ستحل بيانات النسخة محل <strong>كل</strong> البيانات الحالية: البلاغات، والأماكن، والمستخدمين وكلمات مرورهم. أي شيء أُضيف
            أو تغيّر بعد تاريخ النسخة سيضيع، ولا يمكن التراجع. سجل التدقيق وحده يُحفظ كما هو.
          </p>
          <ul className="list-disc pr-md text-body-md flex flex-col gap-xxs">
            <li>سيعمل وضع الصيانة تلقائيًا، ويبقى يعمل بعد الاستعادة حتى تراجع البيانات وتوقفه.</li>
            <li>سيخرج كل المستخدمين، وأنت منهم. كل واحد يدخل بكلمة المرور التي كانت له وقت النسخة.</li>
            <li>الحسابات التي أُنشئت بعد النسخة لن تعود.</li>
          </ul>
          <Field
            label="اكتب كلمة «استعادة» للتأكيد"
            name="confirm"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            error={result?.fieldErrors?.confirm}
            autoComplete="off"
          />
          {result?.message && <Alert tone="error">{result.message}</Alert>}
          <div className="flex justify-end gap-xs border-t border-outline pt-sm">
            <Button variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              disabled={pending || word.trim() !== "استعادة"}
              onClick={() => start(async () => setResult(await confirmRestoreAction(id, word)))}
            >
              {pending ? "جارٍ الاستعادة… لا تغلق الصفحة" : "تأكيد الاستعادة"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
