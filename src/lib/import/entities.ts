import { z } from "zod";
import { BUILDING_TYPE_LABELS, LOCATION_TYPE_LABELS, type BuildingType, type LocationType } from "@/lib/locations/types";
import { ROLE_LABELS, type AppRole } from "@/lib/roles";

export const IMPORT_ENTITIES = ["places", "users", "org_units"] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];
export const isImportEntity = (v: unknown): v is ImportEntity =>
  typeof v === "string" && (IMPORT_ENTITIES as readonly string[]).includes(v);

/** Who may import what (§16.1). The database checks the same. */
export const IMPORT_ROLES: Record<ImportEntity, AppRole[]> = {
  places: ["super_admin", "engineer"],
  users: ["super_admin"],
  org_units: ["super_admin"],
};

export type ImportColumn = { key: string; header: string; required: boolean; hint: string };

type Normalized = { data: Record<string, string | number | null>; error: string | null };

export type ImportEntityDef = {
  label: string;
  fileName: string;
  maxRows: number;
  columns: ImportColumn[];
  normalize: (raw: Record<string, string>) => Normalized;
  /** Columns shown in the preview table, by key. */
  preview: string[];
};

// --- value maps: Arabic as written in the template, English keys accepted too ---
const reverse = <K extends string>(labels: Record<K, string>, extra: Record<string, K> = {}) => {
  const map = new Map<string, K>();
  for (const [k, v] of Object.entries(labels) as [K, string][]) {
    map.set(k.toLowerCase(), k);
    map.set(norm(v), k);
  }
  for (const [k, v] of Object.entries(extra)) map.set(norm(k), v);
  return (s: string) => map.get(norm(s));
};
/** Arabic-insensitive comparison: alef forms, taa marbuta, yaa, tatweel, extra spaces. */
function norm(s: string): string {
  return s
    .normalize("NFC")
    .replace(/[ـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const roleOf = reverse<AppRole>(ROLE_LABELS, { مبلغ: "reporter", "مقدم بلاغ": "reporter", فني: "technician", مهندس: "engineer", مشرف: "super_admin" });
const buildingTypeOf = reverse<BuildingType>(BUILDING_TYPE_LABELS);
const locationTypeOf = reverse<LocationType>(LOCATION_TYPE_LABELS, {
  قاعة: "lecture_hall",
  "قاعة محاضرات": "lecture_hall",
  "محطة عمل": "workstation",
  كمبيوتر: "workstation",
  جهاز: "workstation",
});
const orgTypeOf = reverse<"college" | "administration">({ college: "كلية", administration: "إدارة" });

const first = (e: z.ZodError) => e.issues[0]?.message ?? "بيانات غير صحيحة.";
const optional = (s: string) => s || null;

// ---------------------------------------------------------------------------
const placesSchema = z.object({
  building_code: z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/, "كود المبنى حروف إنجليزية كبيرة وأرقام (2–10)، ويبدأ بحرف."),
  building_name: z.string().min(2, "اسم المبنى مطلوب (حرفان على الأقل).").max(200, "اسم المبنى طويل جدًا."),
  floor: z.string().min(1, "الدور مطلوب.").max(100, "اسم الدور طويل جدًا."),
  name: z.string().min(1, "اسم الموقع مطلوب.").max(200, "اسم الموقع طويل جدًا."),
  number: z.string().regex(/^([A-Z0-9][A-Z0-9-]{0,15})?$/, "رقم الموقع حروف إنجليزية وأرقام وشرطة فقط (16 بحد أقصى)."),
  org_unit: z.string().max(200, "اسم الكلية أو الإدارة طويل جدًا."),
});

const places: ImportEntityDef = {
  label: "المباني والأدوار والمواقع",
  fileName: "قالب-الأماكن.xlsx",
  maxRows: 1000,
  columns: [
    { key: "building_code", header: "كود المبنى", required: true, hint: "حروف إنجليزية كبيرة وأرقام، مثل ENG. يُطبع على الملصقات ولا يتغير." },
    { key: "building_name", header: "اسم المبنى", required: true, hint: "مثل: مبنى كلية الهندسة." },
    { key: "building_type", header: "نوع المبنى", required: false, hint: "تعليمي أو إداري. مطلوب في أول صف لمبنى جديد." },
    { key: "org_unit", header: "الكلية أو الإدارة", required: false, hint: "اختياري، للمبنى الجديد. بنفس الاسم المسجل في النظام." },
    { key: "floor", header: "الدور", required: true, hint: "مثل: الأرضي، الأول." },
    { key: "level", header: "رقم الدور", required: false, hint: "رقم للترتيب: 0 للأرضي، 1 للأول، -1 للبدروم." },
    { key: "name", header: "اسم الموقع", required: true, hint: "مثل: قاعة 204، مكتب شؤون الطلاب." },
    { key: "type", header: "نوع الموقع", required: true, hint: "قاعة محاضرات، مدرج، معمل، غرفة، مكتب، محطة عمل." },
    { key: "number", header: "رقم الموقع", required: false, hint: "اكتبه لو المكان مرقّم (مثل 204). فارغ = رقم تلقائي." },
  ],
  preview: ["building_code", "building_name", "floor", "name", "type", "number"],
  normalize(raw) {
    const v = {
      building_code: raw.building_code.toUpperCase(),
      building_name: raw.building_name,
      floor: raw.floor,
      name: raw.name,
      number: raw.number.toUpperCase().replace(/\.0+$/, ""),
      org_unit: raw.org_unit,
    };
    const parsed = placesSchema.safeParse(v);
    const buildingType = raw.building_type ? buildingTypeOf(raw.building_type) : null;
    const type = locationTypeOf(raw.type);
    const level = raw.level === "" ? 0 : Number(raw.level);
    const error = !parsed.success
      ? first(parsed.error)
      : raw.building_type && !buildingType
        ? "نوع المبنى: اكتب «تعليمي» أو «إداري»."
        : !type
          ? "نوع الموقع غير معروف. اكتب: قاعة محاضرات، مدرج، معمل، غرفة، مكتب، أو محطة عمل."
          : !Number.isInteger(level) || level < -10 || level > 200
            ? "رقم الدور رقم صحيح من -10 إلى 200."
            : null;
    return {
      data: {
        building_code: v.building_code,
        building_name: v.building_name,
        building_type: buildingType ?? null,
        org_unit: optional(v.org_unit),
        floor: v.floor,
        level: Number.isInteger(level) ? level : 0,
        name: v.name,
        type: type ?? null,
        number: optional(v.number),
      },
      error,
    };
  },
};

// ---------------------------------------------------------------------------
const usersSchema = z.object({
  full_name: z.string().min(3, "الاسم 3 أحرف على الأقل.").max(120, "الاسم طويل جدًا."),
  email: z.email("البريد الإلكتروني غير صحيح.").max(254, "البريد الإلكتروني طويل جدًا."),
  phone: z.string().regex(/^(\+?[0-9]{7,15})?$/, "رقم الهاتف أرقام فقط (7–15 رقمًا)."),
  org_unit: z.string().max(200, "اسم الكلية أو الإدارة طويل جدًا."),
  department: z.string().max(200, "القسم طويل جدًا."),
});

/** Excel drops the leading zero of a phone typed as a number: 1012345678 -> 01012345678. */
export function fixPhone(raw: string): string {
  const digits = raw.replace(/[\s-]/g, "");
  return /^1[0125][0-9]{8}$/.test(digits) ? `0${digits}` : digits;
}

const users: ImportEntityDef = {
  label: "الحسابات",
  fileName: "قالب-الحسابات.xlsx",
  maxRows: 300,
  columns: [
    { key: "full_name", header: "الاسم الكامل", required: true, hint: "اسم الدخول يُنشأ منه تلقائيًا." },
    { key: "email", header: "البريد الإلكتروني", required: true, hint: "يصله رابط تأكيد البريد واختيار كلمة سر." },
    { key: "phone", header: "الهاتف", required: false, hint: "اختياري. اجعل العمود «نص» في Excel حتى لا يضيع الصفر الأول." },
    { key: "role", header: "الدور", required: true, hint: "مقدم البلاغ، الفني، المهندس، أو المشرف العام." },
    { key: "org_unit", header: "الكلية أو الإدارة", required: false, hint: "إلزامية لمقدم البلاغ. بنفس الاسم المسجل في النظام." },
    { key: "department", header: "القسم", required: false, hint: "اختياري." },
  ],
  preview: ["full_name", "email", "role", "org_unit"],
  normalize(raw) {
    const v = {
      full_name: raw.full_name,
      email: raw.email.toLowerCase(),
      phone: fixPhone(raw.phone),
      org_unit: raw.org_unit,
      department: raw.department,
    };
    const parsed = usersSchema.safeParse(v);
    const role = roleOf(raw.role);
    const error = !parsed.success
      ? first(parsed.error)
      : !role
        ? "الدور غير معروف. اكتب: مقدم البلاغ، الفني، المهندس، أو المشرف العام."
        : role === "reporter" && !v.org_unit
          ? "الكلية أو الإدارة إلزامية لمقدم البلاغ."
          : null;
    return {
      data: {
        full_name: v.full_name,
        email: v.email,
        phone: optional(v.phone),
        role: role ?? null,
        org_unit: optional(v.org_unit),
        department: optional(v.department),
      },
      error,
    };
  },
};

// ---------------------------------------------------------------------------
const org_units: ImportEntityDef = {
  label: "الكليات والإدارات",
  fileName: "قالب-الكليات-والإدارات.xlsx",
  maxRows: 1000,
  columns: [
    { key: "name", header: "الاسم", required: true, hint: "مثل: كلية الهندسة، الإدارة العامة لشؤون الطلاب." },
    { key: "type", header: "النوع", required: true, hint: "كلية أو إدارة." },
  ],
  preview: ["name", "type"],
  normalize(raw) {
    const type = orgTypeOf(raw.type);
    const error =
      raw.name.length < 2 || raw.name.length > 200 ? "الاسم بين 2 و200 حرف." : !type ? "النوع: اكتب «كلية» أو «إدارة»." : null;
    return { data: { name: raw.name, type: type ?? null }, error };
  },
};

export const IMPORT_DEFS: Record<ImportEntity, ImportEntityDef> = { places, users, org_units };

/** Arabic labels for coded values in the preview. */
export const VALUE_LABELS: Record<string, Record<string, string>> = {
  type: { ...LOCATION_TYPE_LABELS, college: "كلية", administration: "إدارة" },
  building_type: BUILDING_TYPE_LABELS,
  role: ROLE_LABELS,
};

export type ParsedRow = { row: number; data: Normalized["data"]; error: string | null };

/**
 * Turns sheet rows (row 0 = header) into normalized rows. Columns are found by their header,
 * in any order; empty rows are skipped. Throws a message for problems with the whole file.
 */
export function parseRows(def: ImportEntityDef, sheet: string[][]): ParsedRow[] {
  const header = (sheet[0] ?? []).map((h) => norm(h.replace(/\*/g, "")));
  const index: Record<string, number> = {};
  for (const c of def.columns) index[c.key] = header.indexOf(norm(c.header));
  const missing = def.columns.filter((c) => c.required && index[c.key] < 0).map((c) => `«${c.header}»`);
  if (missing.length) throw new Error(`أعمدة ناقصة في الملف: ${missing.join("، ")}. استخدم القالب.`);

  const rows: ParsedRow[] = [];
  sheet.slice(1).forEach((cells, i) => {
    if (!cells.some((c) => c)) return;
    const raw = Object.fromEntries(def.columns.map((c) => [c.key, index[c.key] >= 0 ? (cells[index[c.key]] ?? "") : ""]));
    const n = def.normalize(raw);
    rows.push({ row: i + 2, data: n.data, error: n.error });
  });
  if (rows.length === 0) throw new Error("الملف لا يحتوي على بيانات تحت صف العناوين.");
  if (rows.length > def.maxRows) throw new Error(`الحد الأقصى ${def.maxRows} صف في الملف الواحد. قسّم الملف.`);
  return rows;
}
