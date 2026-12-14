// Prepares the light load test (TESTING_PLAN §1: ~100 users, key pages under 1 s).
// Signs in the E2E test accounts (tests/e2e/.state/run.json, made by `npx playwright test`'s
// setup or by `node tests/load/prepare.mts --seed`) and writes their session cookies, exactly as
// the app sets them, to tests/load/.state/sessions.json (git-ignored). Local stack only.
import { mkdirSync, writeFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { AUTH_COOKIE } from "../../src/lib/supabase/config.ts";
import { cleanup, run, seed } from "../e2e/seed.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? "")) throw new Error("local stack only");

if (process.argv.includes("--cleanup")) {
  await cleanup();
  console.log("test accounts disabled");
  process.exit(0);
}

const state = process.argv.includes("--seed") ? await seed() : run();

const sessions: Record<string, { cookie: string; ticket: string | null }> = {};
for (const persona of ["reporter", "technician", "engineer", "admin"] as const) {
  const jar = new Map<string, string>();
  const client = createServerClient(url, anon, {
    cookieOptions: { name: AUTH_COOKIE },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const u = state.users[persona];
  const { error } = await client.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw new Error(`${persona}: ${error.message}`);
  const { data } = await client.from("tickets").select("ticket_number").limit(1).maybeSingle<{ ticket_number: string }>();
  sessions[persona] = { cookie: [...jar].map(([n, v]) => `${n}=${v}`).join("; "), ticket: data?.ticket_number ?? null };
}

const dir = new URL(".state/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("sessions.json", dir), JSON.stringify(sessions), { mode: 0o600 });
console.log(`sessions ready for: ${Object.keys(sessions).join(", ")}`);
