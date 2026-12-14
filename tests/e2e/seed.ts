import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Test accounts for one run. Never real people: example.test addresses, random passwords that
// live only in tests/e2e/.state (git-ignored) for the length of the run.

export const ROLES = ["admin", "engineer", "technician", "reporter", "reporter2", "disabled", "unverified", "locked", "password"] as const;
export type Persona = (typeof ROLES)[number];
export type Account = { id: string; username: string; email: string; password: string; fullName: string };
export type RunState = {
  tag: string;
  users: Record<Persona, Account>;
  orgUnitId: string;
  locationId: string;
  locationName: string;
  qrToken: string;
};

// From the project root (the folder with package.json), wherever the command is run from.
function projectRoot(dir = process.cwd()): string {
  if (existsSync(path.join(dir, "package.json"))) return dir;
  const up = path.dirname(dir);
  if (up === dir) throw new Error("project root not found");
  return projectRoot(up);
}
const STATE = path.join(projectRoot(), "tests", "e2e", ".state", "run.json");

export function service(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed for E2E");
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) throw new Error("E2E runs on the local stack only");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const ROLE_OF: Record<Persona, string> = {
  admin: "super_admin",
  engineer: "engineer",
  technician: "technician",
  reporter: "reporter",
  reporter2: "reporter",
  disabled: "reporter",
  unverified: "reporter",
  locked: "reporter",
  password: "reporter",
};
const NAME_OF: Record<Persona, string> = {
  admin: "مشرف الاختبار الآلي",
  engineer: "مهندس الاختبار الآلي",
  technician: "فني الاختبار الآلي",
  reporter: "مبلغ الاختبار الآلي",
  reporter2: "مبلغ ثان للاختبار",
  disabled: "حساب معطل للاختبار",
  unverified: "حساب غير مؤكد للاختبار",
  locked: "حساب القفل للاختبار",
  password: "حساب كلمة السر للاختبار",
};

export const newPassword = () => `E2e-${randomBytes(9).toString("base64url")}aA1!`;

async function must<T>(label: string, p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

export async function seed(): Promise<RunState> {
  const db = service();
  const tag = randomBytes(3).toString("hex");
  const org = (await must("org unit", db.from("org_units").insert({ name: `كلية الاختبار الآلي ${tag}`, type: "college" }).select("id").single())) as { id: string };

  const users = {} as Record<Persona, Account>;
  for (const p of ROLES) {
    const email = `e2e.${p}.${tag}@example.test`;
    const password = newPassword();
    const created = await db.auth.admin.createUser({ email, password, email_confirm: p !== "unverified" });
    if (created.error) throw new Error(`auth user ${p}: ${created.error.message}`);
    const id = created.data.user.id;
    const username = `e2e.${p}.${tag}`;
    await must(`profile ${p}`, db.from("profiles").insert({
      id, username, email, full_name: NAME_OF[p], role: ROLE_OF[p],
      org_unit_id: ROLE_OF[p] === "reporter" ? org.id : null,
      is_active: p !== "disabled",
      email_verified_at: p === "unverified" ? null : new Date().toISOString(),
    }));
    users[p] = { id, username, email, password, fullName: NAME_OF[p] };
  }

  const code = `E${tag.toUpperCase()}`;
  const building = (await must("building", db.from("buildings").insert({ code, name: `مبنى الاختبار الآلي ${tag}`, type: "educational" }).select("id").single())) as { id: string };
  const floor = (await must("floor", db.from("floors").insert({ building_id: building.id, name: "الأرضي" }).select("id").single())) as { id: string };
  const locationName = `قاعة الاختبار الآلي ${tag}`;
  const location = (await must("location", db.from("locations").insert({ floor_id: floor.id, name: locationName, type: "lecture_hall" }).select("id").single())) as { id: string };
  const qr = (await must("qr", db.from("qr_codes").insert({ location_id: location.id, code: `ZNU-QR-${code}-101` }).select("token").single())) as { token: string };

  await db.from("system_settings").update({ value: false }).eq("key", "maintenance_mode");

  const state: RunState = { tag, users, orgUnitId: org.id, locationId: location.id, locationName, qrToken: qr.token };
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
  return state;
}

export const run = (): RunState => JSON.parse(readFileSync(STATE, "utf8"));

/** After the run: test accounts can never sign in again; their tickets stay as history. */
export async function cleanup(): Promise<void> {
  const db = service();
  const state = run();
  const ids = Object.values(state.users).map((u) => u.id);
  await db.from("profiles").update({ is_active: false }).in("id", ids);
  for (const id of ids) await db.auth.admin.updateUserById(id, { ban_duration: "876000h" });
  await db.from("qr_codes").update({ is_active: false }).eq("location_id", state.locationId);
}
