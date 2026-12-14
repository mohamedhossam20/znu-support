// Push worker (ARCHITECTURE §8): reads push_outbox and sends Web Push (VAPID) to every browser
// the user subscribed. In-app notifications never depend on it. Run: npm run push-worker
// Needs SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL in development), SUPABASE_SERVICE_ROLE_KEY,
// VAPID_PUBLIC_KEY (or NEXT_PUBLIC_VAPID_PUBLIC_KEY), VAPID_PRIVATE_KEY and VAPID_SUBJECT
// (mailto: or https: contact of the operator).
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

const env = (...names) => {
  for (const name of names) if (process.env[name]) return process.env[name];
  throw new Error(`Missing environment variable ${names[0]}`);
};

webpush.setVapidDetails(env("VAPID_SUBJECT"), env("VAPID_PUBLIC_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"), env("VAPID_PRIVATE_KEY"));
const db = createClient(env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const MAX_ATTEMPTS = 5;
const INTERVAL_MS = Number(process.env.PUSH_INTERVAL_MS || 5000);
const once = process.argv.includes("--once");

export async function sendBatch() {
  const { data: jobs, error } = await db
    .from("push_outbox")
    .select("id, attempts, notification:notifications (id, user_id, title, body, link)")
    .is("sent_at", null)
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(50);
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const job of jobs ?? []) {
    const n = job.notification;
    if (!n) continue;
    const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", n.user_id);
    const payload = JSON.stringify({ id: n.id, title: n.title, body: n.body ?? "", url: n.link ?? "/notifications" });
    let failure = null;
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
      } catch (e) {
        // 404/410: the browser dropped the subscription; remove it (ARCHITECTURE §8).
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
        else failure = String(e?.statusCode ?? "") + " " + String(e?.body ?? e?.message ?? e).slice(0, 300);
      }
    }
    if (failure) {
      await db.from("push_outbox").update({ attempts: job.attempts + 1, last_error: failure.trim() }).eq("id", job.id);
    } else {
      await db.from("push_outbox").update({ sent_at: new Date().toISOString(), attempts: job.attempts + 1 }).eq("id", job.id);
      sent++;
    }
  }
  return { jobs: jobs?.length ?? 0, sent };
}

async function loop() {
  for (;;) {
    try {
      const r = await sendBatch();
      if (r.jobs) console.log(`push: ${r.sent}/${r.jobs} sent`);
    } catch (e) {
      console.error("push worker:", e.message);
    }
    if (once) return;
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

loop();
