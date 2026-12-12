/** Error codes raised by the database (public.raise_app_error) and their Arabic messages. */
const MESSAGES: Record<string, string> = {
  not_authorized: "ليس لديك صلاحية لتنفيذ هذه العملية.",
  maintenance: "النظام في وضع الصيانة حاليًا. يمكنك المتابعة والقراءة فقط.",
  not_found: "العنصر غير موجود.",
  last_admin: "لا يمكن تنفيذ العملية: يجب أن يبقى مشرف عام واحد نشط على الأقل.",
  cannot_change_self: "لا يمكنك تعطيل حسابك بنفسك.",
  invalid_org_unit: "الكلية أو الإدارة المختارة غير متاحة.",
  invalid_name: "الاسم يجب أن يكون بين 3 و120 حرفًا.",
  email_taken: "البريد الإلكتروني مستخدم في حساب آخر.",
};

export const GENERIC_ERROR = "حدث خطأ غير متوقع. حاول مرة أخرى.";

export function errorMessage(error: unknown): string {
  const raw =
    typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  return MESSAGES[raw] ?? GENERIC_ERROR;
}

export type ActionState = {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  /** What the user typed, sent back on a validation error so the form keeps it (React resets forms after an action). */
  values?: Record<string, string>;
};
