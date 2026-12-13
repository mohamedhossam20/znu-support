/**
 * Restore drill (TEC-04, TESTING_PLAN M6): proves, through the real Auth server, that accounts and
 * passwords come back from a backup file.
 *
 *   npm run drill:backup        (local stack; also runs in CI)
 *
 * 1. Creates a drill admin and a drill user with password A, and signs in with A.
 * 2. Takes a backup through the real file format (encrypted ZIP) and opens it again.
 * 3. Changes the user's password to B and creates a late account.
 * 4. Restores the file (begin, claim, stage, apply), exactly as the screen does.
 * 5. Checks: A signs in, B does not, the late account does not exist.
 *
 * WARNING: a restore replaces the whole database and signs everyone out. Never run it on
 * production; it is meant for the local stack and the CI database.
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { buildBackup, chunkRows, readBackup, type DatabaseDump } from "../src/lib/backup/format.ts";

function env(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}.`);
    process.exit(1);
  }
  return v;
}

const url = env("NEXT_PUBLIC_SUPABASE_URL");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  console.error("The drill replaces the whole database: it runs on the local stack only.");
  process.exit(1);
}
const anonKey = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const key = env("BACKUP_ENCRYPTION_KEY");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), opts);

let failures = 0;
function check(label: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
}
async function must<T>(label: string, p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}
async function canSignIn(email: string, password: string): Promise<boolean> {
  const c = createClient(url, anonKey, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (!error) await c.auth.signOut({ scope: "local" });
  return !error && Boolean(data.session);
}

const tag = randomBytes(4).toString("hex");
const pwA = `Drill-A-${randomBytes(9).toString("base64url")}aA1!`;
const pwB = `Drill-B-${randomBytes(9).toString("base64url")}aA1!`;
const adminEmail = `drill.admin.${tag}@example.test`;
const userEmail = `drill.user.${tag}@example.test`;
const lateEmail = `drill.late.${tag}@example.test`;

async function newAccount(email: string, password: string, role: string, name: string): Promise<string> {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw new Error(`create auth user: ${created.error.message}`);
  const id = created.data.user.id;
  await must("create profile", admin.from("profiles").insert({ id, full_name: name, username: `drill.${role === "super_admin" ? "a" : "t"}${randomBytes(2).toString("hex")}.${tag}`, email, role }));
  return id;
}

const actor = await newAccount(adminEmail, `Drill-Admin-${randomBytes(9).toString("base64url")}aA1!`, "super_admin", "مشرف تجربة الاستعادة");
const userId = await newAccount(userEmail, pwA, "technician", "فني تجربة الاستعادة");
check("before backup: the user signs in with password A", await canSignIn(userEmail, pwA));

// Backup, through the same file the screen saves (encrypted), then opened again.
const dump = (await must("backup_export", admin.rpc("backup_export", { p_actor: actor }))) as DatabaseDump;
const file = buildBackup(dump, { key, appVersion: "drill", createdBy: "drill" });
const { manifest, tables, checksum } = readBackup(file.bytes, key);
check("the backup file opens and passes its integrity checks", checksum === file.checksum);
console.log(`      ${tables.length} tables, ${(file.bytes.length / 1024).toFixed(0)} KB`);

// Changes after the backup.
const changed = await admin.auth.admin.updateUserById(userId, { password: pwB });
if (changed.error) throw new Error(`change password: ${changed.error.message}`);
await newAccount(lateEmail, `Drill-Late-${randomBytes(9).toString("base64url")}aA1!`, "technician", "حساب بعد النسخة");
check("after backup: the password is now B", (await canSignIn(userEmail, pwB)) && !(await canSignIn(userEmail, pwA)));

// Restore, step by step like the screen.
const restoreId = (await must("backup_restore_begin", admin.rpc("backup_restore_begin", {
  p_actor: actor, p_file_name: "drill.zip", p_checksum: checksum, p_size: file.bytes.length,
  p_manifest: { ...manifest, tables: tables.map((t) => ({ name: t.name, columns: t.columns })) },
}))) as string;
await must("backup_restore_claim", admin.rpc("backup_restore_claim", { p_actor: actor, p_id: restoreId }));
for (const t of tables) {
  const chunks = chunkRows(t.rows);
  for (let i = 0; i < chunks.length; i++) {
    await must(`stage ${t.name}`, admin.rpc("backup_stage", { p_actor: actor, p_id: restoreId, p_table: t.name, p_chunk: i, p_rows: chunks[i] }));
  }
}
const started = Date.now();
await must("backup_apply", admin.rpc("backup_apply", { p_actor: actor, p_id: restoreId }));
console.log(`      restore applied in ${Date.now() - started} ms`);

check("after restore: the user signs in with password A (TEC-04)", await canSignIn(userEmail, pwA));
check("after restore: password B no longer works", !(await canSignIn(userEmail, pwB)));
check("after restore: the account created after the backup is gone", !(await canSignIn(lateEmail, "anything")));
const { data: profile } = await admin.from("profiles").select("id").eq("id", userId).maybeSingle();
check("after restore: the user's profile is back", Boolean(profile));
const { data: maint } = await admin.from("system_settings").select("value").eq("key", "maintenance_mode").single();
check("after restore: maintenance mode is on", maint?.value === true);

// Leave the database as it was: maintenance off, drill accounts disabled.
await admin.from("system_settings").update({ value: false }).eq("key", "maintenance_mode");
await admin.from("system_settings").update({ value: "" }).eq("key", "maintenance_message");
await admin.from("profiles").update({ is_active: false }).in("id", [actor, userId]);
for (const id of [actor, userId]) await admin.auth.admin.updateUserById(id, { ban_duration: "876000h" });

console.log(failures ? `Result: FAIL (${failures})` : "Result: PASS");
process.exit(failures ? 1 : 0);
