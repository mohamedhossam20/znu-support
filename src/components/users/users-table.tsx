"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ROLE_LABELS, type AppRole } from "@/lib/roles";
import type { ActionState } from "@/lib/errors";
import {
  createUserAction,
  sendUserLinkAction,
  setActiveAction,
  unlockAction,
  updateUserAction,
  type CreateUserState,
} from "@/lib/users/actions";
import { Alert, Badge, Button, Field, SelectField, buttonClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { Icon } from "@/components/icons";

export type UserRow = {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phone: string;
  role: AppRole;
  orgUnitId: string;
  orgUnitName: string;
  department: string;
  isActive: boolean;
  locked: boolean;
  verified: boolean;
  isSelf: boolean;
};
export type OrgUnitOption = { id: string; name: string; active: boolean };

function Modal({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink-950/70 backdrop-blur-sm" />
        <Dialog.Content
          dir="rtl"
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[560px] max-h-[90dvh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-lg border border-outline bg-surface-container p-lg"
        >
          <div className="flex items-center justify-between mb-md">
            <Dialog.Title className="font-display text-headline-sm">{title}</Dialog.Title>
            <Dialog.Close aria-label="إغلاق" className="inline-flex w-9 h-9 items-center justify-center rounded-xs text-on-surface-variant">
              <Icon name="close" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ProfileFields({
  roles,
  orgUnits,
  user,
  errors,
  values,
  canChangeRole,
}: {
  roles: AppRole[];
  orgUnits: OrgUnitOption[];
  user?: UserRow;
  errors?: Record<string, string>;
  values?: Record<string, string>;
  canChangeRole: boolean;
}) {
  const [role, setRole] = useState<AppRole>(user?.role ?? roles[0]);
  // After a failed submit, show what was typed; otherwise the saved values.
  const v = (key: string, saved?: string) => values?.[key] ?? saved ?? "";
  return (
    <>
      <Field label="الاسم الكامل" name="fullName" defaultValue={v("fullName", user?.fullName)} required error={errors?.fullName} />
      {!user && (
        <Field
          label="البريد الإلكتروني"
          name="email"
          type="email"
          ltr
          defaultValue={v("email")}
          required
          error={errors?.email}
          hint="سيصله رابط تأكيد صالح لمدة 24 ساعة قبل أول دخول."
        />
      )}
      <Field label="رقم الهاتف (اختياري)" name="phone" type="tel" ltr defaultValue={v("phone", user?.phone)} error={errors?.phone} />
      {canChangeRole ? (
        <SelectField label="الدور" name="role" value={role} onChange={(e) => setRole(e.target.value as AppRole)} error={errors?.role}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </SelectField>
      ) : (
        <input type="hidden" name="role" value={role} />
      )}
      <SelectField
        label={role === "reporter" ? "الكلية أو الإدارة" : "الكلية أو الإدارة (اختياري)"}
        name="orgUnitId"
        defaultValue={v("orgUnitId", user?.orgUnitId)}
        error={errors?.orgUnitId}
      >
        <option value="">— اختر —</option>
        {orgUnits
          .filter((u) => u.active || u.id === user?.orgUnitId)
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
      </SelectField>
      <Field label="القسم (اختياري)" name="department" defaultValue={v("department", user?.department)} error={errors?.department} />
    </>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-sm rounded-sm border border-outline bg-surface-high px-sm py-xs">
      <div className="min-w-0">
        <p className="text-label-md text-on-surface-variant">{label}</p>
        <p dir="ltr" className="text-left font-mono text-body-md break-all">
          {value}
        </p>
      </div>
      <Button
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        }}
      >
        <Icon name="copy" size={16} />
        {copied ? "تم النسخ" : "نسخ"}
      </Button>
    </div>
  );
}

export function CreateUserButton({ roles, orgUnits }: { roles: AppRole[]; orgUnits: OrgUnitOption[] }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, action] = useActionState<CreateUserState, FormData>(createUserAction, {});
  const creds = state.credentials;

  const close = (o: boolean) => {
    setOpen(o);
    if (!o) setFormKey((k) => k + 1); // fresh form next time; credentials are gone for good
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>إضافة مستخدم</Button>
      <Modal open={open} onOpenChange={close} title={creds && state.ok ? "بيانات الدخول" : "إضافة مستخدم"}>
        <CreateUserBody key={formKey} state={state} action={action} roles={roles} orgUnits={orgUnits} onDone={() => close(false)} />
      </Modal>
    </>
  );
}

function CreateUserBody({
  state,
  action,
  roles,
  orgUnits,
  onDone,
}: {
  state: CreateUserState;
  action: (formData: FormData) => void;
  roles: AppRole[];
  orgUnits: OrgUnitOption[];
  onDone: () => void;
}) {
  // A new body (key change) starts at the form, even though the action state still holds the last result.
  const [shownState] = useState(state);
  const showCreds = state.ok && state.credentials && state !== shownState;

  if (showCreds && state.credentials) {
    const c = state.credentials;
    return (
      <div className="flex flex-col gap-md">
        <Alert tone="warning">كلمة المرور تظهر هذه المرة فقط، ولا يمكن استرجاعها بعد إغلاق النافذة. انسخها وسلّمها للمستخدم.</Alert>
        <CopyRow label="اسم المستخدم" value={c.username} />
        <CopyRow label="كلمة المرور المؤقتة" value={c.password} />
        {c.emailSent ? (
          <Alert tone="info">
            أُرسل رابط تأكيد إلى <span dir="ltr">{c.email}</span>. المستخدم لن يستطيع الدخول قبل تأكيد بريده.
          </Alert>
        ) : (
          <Alert tone="error">تعذّر إرسال رابط التأكيد. أعد إرساله من قائمة المستخدمين.</Alert>
        )}
        <Button onClick={onDone}>تم، إغلاق</Button>
      </div>
    );
  }

  const current = state === shownState ? {} : state;
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {current.message && <Alert tone="error">{current.message}</Alert>}
      <ProfileFields roles={roles} orgUnits={orgUnits} errors={current.fieldErrors} values={current.values} canChangeRole />
      <p className="text-label-md text-on-surface-variant">اسم المستخدم وكلمة المرور يُولَّدان تلقائيًا.</p>
      <SubmitButton>إنشاء الحساب</SubmitButton>
    </form>
  );
}

function EditUser({ user, roles, orgUnits, canChangeRole }: { user: UserRow; roles: AppRole[]; orgUnits: OrgUnitOption[]; canChangeRole: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateUserAction, {});
  return (
    <form action={action} className="flex flex-col gap-md" noValidate>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="id" value={user.id} />
      <div className="text-label-lg text-on-surface-variant">
        اسم المستخدم: <span dir="ltr">{user.username}</span> · البريد: <span dir="ltr">{user.email}</span>
      </div>
      <ProfileFields roles={roles} orgUnits={orgUnits} user={user} errors={state.fieldErrors} values={state.values} canChangeRole={canChangeRole} />
      <SubmitButton>حفظ</SubmitButton>
    </form>
  );
}

function StatusBadges({ user }: { user: UserRow }) {
  return (
    <div className="flex flex-wrap gap-xxs">
      {user.isActive ? <Badge tone="success">نشط</Badge> : <Badge tone="error">معطّل</Badge>}
      {user.locked && <Badge tone="warning">مقفل مؤقتًا</Badge>}
      {!user.verified && <Badge tone="neutral">بانتظار تأكيد البريد</Badge>}
    </div>
  );
}

type Pending = { title: string; body: string; confirm: string; danger?: boolean; run: () => Promise<ActionState> };

export function UsersTable({
  rows,
  roles,
  orgUnits,
  canUnlock,
}: {
  rows: UserRow[];
  roles: AppRole[];
  orgUnits: OrgUnitOption[];
  canUnlock: boolean;
}) {
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [confirming, setConfirming] = useState<Pending | null>(null);
  const [result, setResult] = useState<ActionState | null>(null);
  const [isPending, startTransition] = useTransition();
  const canChangeRole = roles.length === 4; // only the Super Admin manages every role

  const ask = (p: Pending) => {
    setResult(null);
    setConfirming(p);
  };

  if (rows.length === 0) {
    return <p className="py-xl text-center text-body-md text-on-surface-variant">لا توجد حسابات مطابقة.</p>;
  }

  return (
    <>
      {result?.message && (
        <div className="mb-md">
          <Alert tone={result.ok ? "success" : "error"}>{result.message}</Alert>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-outline">
        {rows.map((u) => (
          <li key={u.id} className="flex flex-col gap-sm py-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-label-lg text-on-surface">{u.fullName}</p>
              <p className="text-label-md text-on-surface-variant">
                <span dir="ltr">{u.username}</span> · {ROLE_LABELS[u.role]}
                {u.orgUnitName && ` · ${u.orgUnitName}`}
              </p>
              <div className="mt-xxs">
                <StatusBadges user={u} />
              </div>
            </div>
            <div className="flex flex-wrap gap-xs">
              <Button variant="secondary" onClick={() => setEditing(u)}>
                تعديل
              </Button>
              {!u.verified && u.isActive && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    ask({
                      title: "إعادة إرسال رابط التحقق",
                      body: `سيُرسل رابط جديد إلى ${u.email}، والرابط القديم يتوقف.`,
                      confirm: "إرسال",
                      run: () => sendUserLinkAction(u.id, "verify_email"),
                    })
                  }
                >
                  رابط التحقق
                </Button>
              )}
              {u.verified && u.isActive && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    ask({
                      title: "إرسال رابط تعيين كلمة المرور",
                      body: `سيُرسل رابط صالح لمدة 15 دقيقة إلى ${u.email}. لن تظهر لك كلمة المرور.`,
                      confirm: "إرسال الرابط",
                      run: () => sendUserLinkAction(u.id, "reset_password"),
                    })
                  }
                >
                  إعادة تعيين كلمة المرور
                </Button>
              )}
              {canUnlock && u.locked && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    ask({ title: "فك القفل", body: `فك قفل حساب ${u.fullName} الآن؟`, confirm: "فك القفل", run: () => unlockAction(u.id) })
                  }
                >
                  <Icon name="lock" size={16} />
                  فك القفل
                </Button>
              )}
              {!u.isSelf &&
                (u.isActive ? (
                  <Button
                    variant="danger"
                    onClick={() =>
                      ask({
                        title: "تعطيل الحساب",
                        body: `تعطيل حساب ${u.fullName}؟ لن يستطيع الدخول، ولن تُحذف بلاغاته أو سجلاته.`,
                        confirm: "تعطيل",
                        danger: true,
                        run: () => setActiveAction(u.id, false),
                      })
                    }
                  >
                    تعطيل
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      ask({ title: "تفعيل الحساب", body: `تفعيل حساب ${u.fullName}؟`, confirm: "تفعيل", run: () => setActiveAction(u.id, true) })
                    }
                  >
                    تفعيل
                  </Button>
                ))}
            </div>
          </li>
        ))}
      </ul>

      <Modal open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} title="تعديل الحساب">
        {editing && <EditUser key={editing.id} user={editing} roles={roles} orgUnits={orgUnits} canChangeRole={canChangeRole} />}
      </Modal>

      <Modal open={confirming !== null} onOpenChange={(o) => !o && setConfirming(null)} title={confirming?.title ?? ""}>
        {confirming && (
          <div className="flex flex-col gap-md">
            <p className="text-body-md">{confirming.body}</p>
            <div className="flex gap-sm">
              <button
                type="button"
                disabled={isPending}
                className={buttonClass(confirming.danger ? "danger" : "primary")}
                onClick={() =>
                  startTransition(async () => {
                    const r = await confirming.run();
                    setResult(r);
                    setConfirming(null);
                  })
                }
              >
                {isPending ? "جارٍ التنفيذ…" : confirming.confirm}
              </button>
              <Button variant="secondary" onClick={() => setConfirming(null)}>
                إلغاء
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
