import { searchTerm } from "@/lib/search";
import { DAY, cairoDayEnd, cairoDayStart } from "@/lib/tickets/filters";

/** Arabic names of the audit log's actions (§17). Unknown ones are shown as stored. */
export const AUDIT_ACTIONS: Record<string, string> = {
  login: "تسجيل دخول",
  login_failed: "محاولة دخول فاشلة",
  logout: "تسجيل خروج",
  account_locked: "قفل حساب",
  account_unlocked: "فتح حساب",
  account_deleted: "حذف حساب",
  email_verified: "تأكيد البريد",
  password_changed: "تغيير كلمة المرور",
  password_reset: "إعادة تعيين كلمة المرور",
  password_reset_by_admin: "إنشاء كلمة مرور جديدة لحساب",
  password_reset_link_sent: "إرسال رابط إعادة تعيين كلمة المرور",
  verification_link_sent: "إرسال رابط تأكيد البريد",
  seed_admin_created: "إنشاء المشرف الأول",
  profile_created: "إنشاء حساب",
  profile_self_registered: "تسجيل حساب مقدم بلاغ ذاتيًا",
  profile_updated: "تعديل حساب",
  org_unit_created: "إضافة كلية أو إدارة",
  org_unit_updated: "تعديل كلية أو إدارة",
  building_created: "إضافة مبنى",
  building_updated: "تعديل مبنى",
  building_deleted: "حذف مبنى",
  floor_created: "إضافة دور",
  floor_updated: "تعديل دور",
  location_created: "إضافة موقع",
  location_updated: "تعديل موقع",
  ticket_created: "إنشاء بلاغ",
  ticket_status_changed: "تغيير حالة بلاغ",
  ticket_priority_changed: "تغيير أولوية بلاغ",
  ticket_description_updated: "تعديل وصف بلاغ",
  ticket_clarification_added: "إضافة توضيح",
  ticket_cancelled: "إلغاء بلاغ",
  ticket_reopened: "إعادة فتح بلاغ",
  ticket_assigned: "إسناد بلاغ",
  transfer_requested: "طلب نقل بلاغ",
  transfer_approved: "قبول طلب نقل",
  transfer_rejected: "رفض طلب نقل",
  ticket_escalated: "تصعيد بلاغ",
  escalation_claimed: "قبول تصعيد",
  escalation_alert: "تنبيه تصعيد متأخر",
  engineer_assigned: "إسناد مهندس",
  helper_requested: "طلب مهندس مساعد",
  helper_accepted: "قبول طلب مساعدة",
  helper_rejected: "رفض طلب مساعدة",
  helper_cancelled: "إلغاء طلب مساعدة",
  schedule_period_added: "إضافة فترة عمل",
  closure_added: "إضافة إجازة",
  period_deleted: "حذف فترة عمل",
  closure_deleted: "حذف إجازة",
  category_created: "إضافة نوع عطل",
  category_updated: "تعديل نوع عطل",
  maintenance_on: "تشغيل وضع الصيانة",
  maintenance_off: "إيقاف وضع الصيانة",
  self_signup_opened: "فتح التسجيل الذاتي",
  support_contact_changed: "تغيير رقم التواصل",
  self_signup_closed: "إيقاف التسجيل الذاتي",
  release_added: "تسجيل إصدار",
  export: "تصدير بيانات",
  import_confirmed: "استيراد من Excel",
  import_cancelled: "إلغاء استيراد",
  backup_created: "إنشاء نسخة احتياطية",
  backup_downloaded: "تنزيل نسخة احتياطية",
  backup_deleted: "حذف نسخة احتياطية",
  backup_restored: "استعادة نسخة احتياطية",
  backup_restore_failed: "فشل استعادة نسخة احتياطية",
};

export const auditActionLabel = (action: string) => AUDIT_ACTIONS[action] ?? action;

export type AuditFilters = { action: string; actor: string; entity: string; from: string; to: string };
type Params = Record<string, string | string[] | undefined>;

export function readAuditFilters(params: Params): AuditFilters {
  const str = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  return {
    action: /^[a-z_]{2,60}$/.test(str("action")) ? str("action") : "",
    actor: searchTerm(str("actor")),
    entity: /^[a-z_]{2,40}$/.test(str("entity")) ? str("entity") : "",
    from: DAY.test(str("from")) ? str("from") : "",
    to: DAY.test(str("to")) ? str("to") : "",
  };
}

/** The actor's name filter needs the profile joined with !inner. */
export const auditFilterJoins = (f: AuditFilters) => (f.actor ? ["who:profiles!audit_logs_actor_id_fkey!inner(full_name, username)"] : []);

type Filterable<Q> = {
  eq(column: string, value: string): Q;
  or(filters: string, options?: { referencedTable?: string }): Q;
  gte(column: string, value: string): Q;
  lt(column: string, value: string): Q;
};

export function applyAuditFilters<Q extends Filterable<Q>>(query: Q, f: AuditFilters): Q {
  let q = query;
  if (f.action) q = q.eq("action", f.action);
  if (f.entity) q = q.eq("entity_type", f.entity);
  if (f.actor) q = q.or(`full_name.ilike.%${f.actor}%,username.ilike.%${f.actor}%`, { referencedTable: "who" });
  if (f.from) q = q.gte("created_at", cairoDayStart(f.from));
  if (f.to) q = q.lt("created_at", cairoDayEnd(f.to));
  return q;
}
