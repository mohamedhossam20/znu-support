/** Error codes raised by the database (public.raise_app_error) and their Arabic messages. */
const MESSAGES: Record<string, string> = {
  not_authorized: "ليس لديك صلاحية لتنفيذ هذه العملية.",
  maintenance: "النظام في وضع الصيانة حاليًا. يمكنك المتابعة والقراءة فقط.",
  not_found: "العنصر غير موجود.",
  invalid_input: "البيانات المدخلة غير صحيحة.",
  category_exists: "يوجد نوع عطل بنفس الاسم.",
  version_exists: "رقم الإصدار هذا مسجل من قبل.",
  invalid_import: "الملف فارغ أو فيه صفوف أكثر من الحد المسموح.",
  import_closed: "تم تأكيد هذا الاستيراد أو إلغاؤه من قبل.",
  mandatory_notification: "هذا الإشعار إجباري ولا يمكن إيقافه.",
  invalid_subscription: "تعذر تفعيل إشعارات المتصفح على هذا الجهاز.",
  last_admin: "لا يمكن تنفيذ العملية: يجب أن يبقى مشرف عام واحد نشط على الأقل.",
  cannot_change_self: "لا يمكنك تعطيل حسابك بنفسك.",
  invalid_org_unit: "الكلية أو الإدارة المختارة غير متاحة.",
  invalid_name: "الاسم يجب أن يكون بين 3 و120 حرفًا.",
  email_taken: "البريد الإلكتروني مستخدم في حساب آخر.",
  own_password: "غيّر كلمة مرورك من صفحة «حسابي».",
  own_account: "لا يمكنك حذف حسابك بنفسك.",
  account_deleted: "هذا الحساب محذوف.",
  has_open_work: "على هذا الحساب بلاغات مفتوحة. انقلها لشخص آخر أولًا، ثم احذف الحساب.",
  building_has_open_tickets: "في هذا المبنى بلاغات مفتوحة. أغلقها أو ألغِها أولًا، ثم احذف المبنى.",
  building_deleted: "لا يمكن إعادة فتح البلاغ: المبنى الخاص به اتحذف من النظام.",
  account_disabled: "الحساب معطّل. فعّله أولًا.",
  username_taken: "اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر.",
  closed: "إنشاء الحسابات متوقف حاليًا. تواصل مع الدعم الفني.",
  rate_limited: "تم إنشاء حسابات كثيرة من هذا الجهاز مؤخرًا. حاول مرة أخرى بعد ساعة.",
  invalid_items: "أدخل اسم موقع واحد على الأقل (200 موقع بحد أقصى في المرة).",
  invalid_code: "كود الموقع يقبل حروفًا إنجليزية كبيرة وأرقامًا وشرطة (-) فقط.",
  code_taken: "كود الموقع مستخدم بالفعل في هذا المبنى.",
  invalid_floor: "لا يمكن نقل الموقع لمبنى آخر، لأن كود المبنى مطبوع على ملصق الـ QR. أنشئ موقعًا جديدًا في المبنى الآخر.",
  invalid_workstation_user: "مستخدم محطة العمل يُحدد لمحطات العمل فقط، ويجب أن يكون حسابه نشطًا.",
  invalid_reporter: "اختر صاحب البلاغ من حسابات مقدمي البلاغ النشطة.",
  invalid_location: "الموقع المختار غير متاح. اختر موقعًا آخر.",
  invalid_categories: "اختر نوع عطل واحد على الأقل من القائمة.",
  invalid_description: "الوصف 2000 حرف بحد أقصى.",
  invalid_message: "اكتب التوضيح (1000 حرف بحد أقصى).",
  invalid_reason: "اكتب السبب (3 أحرف على الأقل).",
  ticket_locked: "لا يمكن تنفيذ العملية: بدأ العمل على البلاغ أو تم إغلاقه أو إلغاؤه.",
  invalid_transition: "لا يمكن تخطي مراحل البلاغ.",
  invalid_technician: "اختر فنيًا نشطًا غير الفني الحالي.",
  transfer_pending: "يوجد طلب نقل معلّق لهذا البلاغ بالفعل.",
  ticket_escalated: "البلاغ مُصعّد للمهندسين، ولا يُعاد توزيعه بين الفنيين.",
  reopen_conflict: "لا يمكن إعادة فتح البلاغ: يوجد بلاغ مفتوح أحدث لنفس العطل في نفس الموقع.",
  period_overlap: "الفترة تتداخل مع فترة استثنائية أخرى.",
  invalid_period: "تأكد من الاسم والتواريخ والأوقات (النهاية بعد البداية).",
  invalid_note: "اكتب الملاحظة (2000 حرف بحد أقصى).",
  escalation_not_allowed: "التصعيد متاح بعد «بدأ العمل» فقط.",
  invalid_escalation: "اكتب سبب التصعيد والخطوات التي جربتها والنتيجة.",
  escalation_taken: "قَبِل مهندس آخر هذا التصعيد بالفعل.",
  invalid_engineer: "اختر مهندسًا نشطًا غير المهندس الحالي.",
  helper_exists: "يوجد مهندس مساعد أو طلب مساعدة معلّق بالفعل. الحد الأقصى مهندسان.",
  helper_not_allowed: "طلب المساعدة متاح بعد أن تبدأ العمل.",
  restore_closed: "تم تنفيذ هذه الاستعادة أو إلغاؤها من قبل. ارفع الملف مرة أخرى.",
  restore_running: "توجد عملية استعادة جارية الآن. انتظر حتى تنتهي.",
  backup_incompatible: "النسخة من إصدار مختلف لقاعدة البيانات، ولا يمكن استعادتها على هذا الإصدار.",
  backup_invalid: "ملف النسخة الاحتياطية غير صالح.",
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
