export const ROLES = ["reporter", "technician", "engineer", "super_admin"] as const;
export type AppRole = (typeof ROLES)[number];

/** Arabic role names (OPN-10). */
export const ROLE_LABELS: Record<AppRole, string> = {
  reporter: "مقدم البلاغ",
  technician: "الفني",
  engineer: "المهندس",
  super_admin: "المشرف العام",
};

/** Where each role lands after login. */
export const ROLE_HOME: Record<AppRole, string> = {
  reporter: "/home",
  technician: "/technician",
  engineer: "/engineer",
  super_admin: "/admin",
};

/** First path segment each role may open (besides shared pages like /account). */
export const ROLE_AREA: Record<AppRole, string> = ROLE_HOME;

/** Roles the actor may create and manage (Planning §5.3). Mirrors public.can_manage_role. */
export function manageableRoles(actor: AppRole): AppRole[] {
  if (actor === "super_admin") return [...ROLES];
  if (actor === "engineer") return ["reporter", "technician"];
  return [];
}

export type NavItem = { href: string; label: string; icon: IconName };
export type IconName =
  | "home"
  | "users"
  | "building"
  | "qr"
  | "account"
  | "ticket"
  | "search"
  | "add"
  | "settings"
  | "history"
  | "schedule"
  | "bell"
  | "chart"
  | "audit"
  | "category"
  | "maintenance"
  | "version"
  | "backup"
  | "upload";

/**
 * Sidebar per role (DESIGN.md §7). Only screens that exist are listed;
 * later phases add their items here.
 */
export const NAV: Record<AppRole, NavItem[]> = {
  reporter: [
    { href: "/home", label: "الرئيسية", icon: "home" },
    { href: "/scan", label: "مسح كود المكان", icon: "qr" },
    { href: "/new-ticket", label: "إنشاء بلاغ", icon: "ticket" },
    { href: "/track", label: "متابعة بلاغ", icon: "search" },
    { href: "/notifications", label: "الإشعارات", icon: "bell" },
  ],
  technician: [
    { href: "/technician", label: "بلاغاتي الحالية", icon: "home" },
    { href: "/technician/history", label: "السجل", icon: "history" },
    { href: "/search", label: "البحث", icon: "search" },
    { href: "/notifications", label: "الإشعارات", icon: "bell" },
  ],
  engineer: [
    { href: "/engineer", label: "التصعيدات", icon: "home" },
    { href: "/engineer/distribution", label: "توزيع البلاغات", icon: "ticket" },
    { href: "/search", label: "البحث", icon: "search" },
    { href: "/engineer/users", label: "حسابات المبلّغين والفنيين", icon: "users" },
    { href: "/engineer/locations", label: "المباني والمواقع وQR", icon: "qr" },
    { href: "/engineer/import", label: "استيراد الأماكن من Excel", icon: "upload" },
    { href: "/engineer/performance", label: "أداء الفنيين", icon: "chart" },
    { href: "/notifications", label: "الإشعارات", icon: "bell" },
  ],
  super_admin: [
    { href: "/admin", label: "لوحة التحكم", icon: "home" },
    { href: "/admin/tickets", label: "إدارة التذاكر", icon: "ticket" },
    { href: "/search", label: "البحث", icon: "search" },
    { href: "/new-ticket", label: "إنشاء بلاغ نيابةً عن مستخدم", icon: "add" },
    { href: "/admin/users", label: "المستخدمون والصلاحيات", icon: "users" },
    { href: "/admin/locations", label: "المباني والمواقع وQR", icon: "qr" },
    { href: "/admin/org-units", label: "الكليات والإدارات", icon: "building" },
    { href: "/admin/import", label: "استيراد من Excel", icon: "upload" },
    { href: "/admin/performance", label: "أداء الفنيين", icon: "chart" },
    { href: "/admin/audit", label: "سجل التدقيق", icon: "audit" },
    { href: "/admin/settings/categories", label: "أنواع الأعطال", icon: "category" },
    { href: "/admin/settings/schedule", label: "مواعيد العمل", icon: "schedule" },
    { href: "/admin/settings/maintenance", label: "وضع الصيانة", icon: "maintenance" },
    { href: "/admin/settings/signup", label: "التسجيل الذاتي", icon: "users" },
    { href: "/admin/settings/contact", label: "رقم التواصل", icon: "account" },
    { href: "/admin/settings/versions", label: "الإصدارات", icon: "version" },
    { href: "/admin/settings/backup", label: "النسخ الاحتياطي", icon: "backup" },
    { href: "/notifications", label: "الإشعارات", icon: "bell" },
  ],
};

export function isRole(value: unknown): value is AppRole {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
