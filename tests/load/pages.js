// k6 light load test (TESTING_PLAN §1). Run with tests/load/run.sh.
// About 100 signed-in users at once, each opening the main pages of their role.
// Pass: 95% of page loads under 1 s, and almost no errors.
import http from "k6/http";
import { check, sleep } from "k6";

const BASE = __ENV.BASE_URL || "http://host.docker.internal:3100";
// Seconds a person spends on a page before the next one. Default 1–3 s is a stress pace
// (~50 page loads/s for 100 users); THINK_MIN=5 THINK_MAX=15 is closer to real use.
const THINK_MIN = Number(__ENV.THINK_MIN || 1);
const THINK_MAX = Number(__ENV.THINK_MAX || 3);
const sessions = JSON.parse(open("/work/.state/sessions.json"));

// A university load: mostly reporters, then technicians, few engineers and admins.
const MIX = [
  ...Array(60).fill("reporter"),
  ...Array(25).fill("technician"),
  ...Array(10).fill("engineer"),
  ...Array(5).fill("admin"),
];
const PAGES = {
  reporter: ["/home", "/track", "/new-ticket", "/notifications"],
  technician: ["/technician", "/technician/history", "/notifications"],
  engineer: ["/engineer", "/engineer/distribution", "/engineer/performance"],
  admin: ["/admin", "/admin/tickets", "/admin/audit"],
};

export const options = {
  scenarios: {
    users: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 100 },
        { duration: "2m", target: 100 },
        { duration: "15s", target: 0 },
      ],
    },
  },
  thresholds: {
    "http_req_duration{kind:page}": ["p(95)<1000"],
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
  },
};

export default function visitPages() {
  const persona = MIX[(__VU - 1) % MIX.length];
  const s = sessions[persona];
  const paths = [...PAGES[persona]];
  if (s.ticket && persona === "reporter") paths.push(`/track?number=${s.ticket}`);
  for (const path of paths) {
    const res = http.get(`${BASE}${path}`, {
      headers: { cookie: s.cookie, "x-real-ip": `10.9.${__VU % 250}.${__ITER % 250}` },
      redirects: 0,
      tags: { kind: "page", name: path.split("?")[0] },
    });
    check(res, { "page 200": (r) => r.status === 200 });
    sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN)); // a person reading the page
  }
}
