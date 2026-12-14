import { randomInt } from "node:crypto";
import { expect, test as base, type Browser, type Page } from "@playwright/test";
import { run, type Persona, type RunState } from "./seed";

// Each test signs in from its own made-up address (X-Real-IP, which nginx sets in production),
// so the per-IP limit (A6) of one test never blocks another.
const fakeIp = () => `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`;

export const test = base.extend<{ state: RunState }>({
  state: async ({}, provide) => provide(run()),
  extraHTTPHeaders: async ({}, provide) => provide({ "x-real-ip": fakeIp() }),
});
export { expect };

/**
 * Opens a page and waits until React has taken it over. Text typed before that is wiped when
 * the page hydrates, and the form would then send empty fields.
 */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** Fills the sign-in form on the current page and sends it. */
export async function submitLogin(page: Page, username: string, password: string) {
  const user = page.getByLabel("اسم المستخدم");
  const pass = page.getByLabel("كلمة المرور");
  await user.fill(username);
  await pass.fill(password);
  await expect(user).toHaveValue(username);
  await expect(pass).toHaveValue(password);
  await page.getByRole("button", { name: "دخول", exact: true }).click();
}

export async function login(page: Page, persona: Persona, password?: string) {
  const u = run().users[persona];
  await open(page, "/login");
  await submitLogin(page, u.username, password ?? u.password);
}

/** Signs in and waits until the app has moved past the login page. */
export async function signIn(page: Page, persona: Persona) {
  await login(page, persona);
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** A signed-in page in its own browser context (another "device"). */
export async function device(browser: Browser, persona: Persona, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, extraHTTPHeaders: { "x-real-ip": fakeIp() } });
  const page = await context.newPage();
  await signIn(page, persona);
  return { context, page };
}

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

/** The newest link to `path` sent to `email` (local mail catcher), waiting for it to arrive. */
export async function mailLink(email: string, path: string, after = new Date(0)): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=10`);
    const list = (await res.json()) as { messages: Array<{ ID: string; Created: string }> };
    for (const m of list.messages ?? []) {
      if (new Date(m.Created) < after) continue;
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as { Text: string; HTML: string };
      const found = `${msg.Text}\n${msg.HTML}`.match(new RegExp(`https?://[^\\s"'<>]+${path}\\?token=[^\\s"'<>&]+`));
      if (found) return found[0].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no ${path} link for ${email}`);
}

/** No sideways scrolling: the page fits its screen width (U2). */
export async function expectNoHorizontalScroll(page: Page, label = page.url()) {
  const { scroll, width } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: document.documentElement.clientWidth,
  }));
  expect(scroll, `${label} is ${scroll}px wide on a ${width}px screen`).toBeLessThanOrEqual(width + 1);
}
