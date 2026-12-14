/**
 * Creates the first Super Admin (decision Q1). Credentials come only from
 * environment variables, never from the code (the repository is public).
 *
 *   npm run seed:admin
 *
 * Safe to re-run: it stops if the username or email already exists.
 */
import { createClient } from "@supabase/supabase-js";

function env(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}. Set it in .env.local (see .env.example).`);
    process.exit(1);
  }
  return v;
}

const url = process.env.SUPABASE_URL || env("NEXT_PUBLIC_SUPABASE_URL");
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
const fullName = env("SEED_ADMIN_NAME").trim();
const username = env("SEED_ADMIN_USERNAME").trim().toLowerCase();
const email = env("SEED_ADMIN_EMAIL").trim().toLowerCase();
const password = env("SEED_ADMIN_PASSWORD");

const policy = [/.{8,}/, /[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/];
if (!policy.every((r) => r.test(password))) {
  console.error("SEED_ADMIN_PASSWORD must have 8+ characters with upper, lower, number and symbol.");
  process.exit(1);
}
if (!/^[a-z][a-z0-9.]{1,40}$/.test(username)) {
  console.error("SEED_ADMIN_USERNAME: lowercase latin letters, digits and dots, starting with a letter.");
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: clash } = await admin.from("profiles").select("id").or(`username.eq.${username},email.eq.${email}`).limit(1);
if (clash && clash.length > 0) {
  console.log("An account with this username or email already exists. Nothing to do.");
  process.exit(0);
}

const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (error || !created.user) {
  console.error("Could not create the Auth user:", error?.message);
  process.exit(1);
}

const { error: profileError } = await admin.from("profiles").insert({
  id: created.user.id,
  full_name: fullName,
  username,
  email,
  role: "super_admin",
  email_verified_at: new Date().toISOString(),
});
if (profileError) {
  await admin.auth.admin.deleteUser(created.user.id);
  console.error("Could not create the profile:", profileError.message);
  process.exit(1);
}

await admin.from("audit_logs").insert({ action: "seed_admin_created", entity_type: "profile", entity_id: created.user.id });
console.log(`Super Admin "${username}" created. Remove SEED_ADMIN_PASSWORD from .env.local now.`);
