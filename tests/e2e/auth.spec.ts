import { device, expect, login, mailLink, open, submitLogin, test } from "./fixtures";
import { newPassword, service } from "./seed";

// TESTING_PLAN §3.1 (A1–A8) in a real browser, against the real Auth server and mail catcher.

const INVALID = "اسم المستخدم أو كلمة المرور غير صحيحة.";
const SENT_IF_EXISTS = /لو البريد مسجّل في النظام/;
const EXPIRED = /الرابط غير صالح أو انتهت صلاحيته/;

test.describe("sign-in (A1, A4, A5, A6, A7)", () => {
  for (const [persona, home] of [
    ["admin", "/admin"],
    ["engineer", "/engineer"],
    ["technician", "/technician"],
    ["reporter", "/home"],
  ] as const) {
    test(`A1: ${persona} lands on ${home}`, async ({ page }) => {
      await login(page, persona);
      await expect(page).toHaveURL(new RegExp(`${home}$`));
    });
  }

  test("A1: a signed-out visit to a protected page goes to login, then back", async ({ page, state }) => {
    await page.goto("/track");
    await expect(page).toHaveURL(/\/login\?next=%2Ftrack/);
    await page.waitForLoadState("networkidle");
    await submitLogin(page, state.users.reporter.username, state.users.reporter.password);
    await expect(page).toHaveURL(/\/track$/);
  });

  test("A4: a disabled account cannot sign in, with the same message as a wrong password", async ({ page }) => {
    await login(page, "disabled");
    await expect(page.getByText(INVALID)).toBeVisible();
    await login(page, "reporter", "wrong-password-1A!");
    await expect(page.getByText(INVALID)).toBeVisible();
  });

  test("A4: an account disabled while signed in is stopped at its next step", async ({ browser, state }) => {
    const { page, context } = await device(browser, "reporter2");
    await expect(page).toHaveURL(/\/home$/);
    const db = service();
    await db.from("profiles").update({ is_active: false }).eq("id", state.users.reporter2.id);
    try {
      await page.goto("/track");
      await expect(page).toHaveURL(/\/session-ended/);
    } finally {
      await db.from("profiles").update({ is_active: true }).eq("id", state.users.reporter2.id);
      await context.close();
    }
  });

  test("A5: the 5th wrong password locks the account for 15 minutes, even with the right one", async ({ page }) => {
    for (let i = 0; i < 5; i++) {
      await login(page, "locked", `Wrong-${i}-password-aA1!`);
      await expect(page.getByText(/غير صحيحة|إيقاف محاولات الدخول/)).toBeVisible();
    }
    await login(page, "locked");
    await expect(page.getByText(/تم إيقاف محاولات الدخول مؤقتًا/)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("A6: 30 failures from one address block that address, even for a correct account", async ({ page, state }) => {
    // Unknown usernames: no account gets locked, only the address is stopped.
    for (let i = 0; i < 30; i++) {
      await open(page, "/login");
      await submitLogin(page, `nobody.${state.tag}.${i}`, "Wrong-password-aA1!");
      await expect(page.getByText(/غير صحيحة|إيقاف/)).toBeVisible();
    }
    await login(page, "engineer");
    await expect(page.getByText(/تم إيقاف محاولات الدخول مؤقتًا/)).toBeVisible();
  });

  test("A7: an unconfirmed account cannot sign in; only the newest link confirms it", async ({ page, state }) => {
    const u = state.users.unverified;
    await login(page, "unverified");
    await expect(page.getByText(/يجب تأكيد بريدك الإلكتروني قبل أول دخول/)).toBeVisible();

    const since = new Date(Date.now() - 1000);
    await open(page, "/verify-email");
    await page.getByLabel(/البريد/).fill(u.email);
    await page.getByRole("button", { name: "إرسال رابط جديد" }).click();
    await expect(page.getByText(SENT_IF_EXISTS)).toBeVisible();
    const first = await mailLink(u.email, "/verify-email", since);

    // A second link within 60 seconds is held back on purpose (no mail flooding): move the first
    // link back in time instead of waiting.
    await service()
      .from("auth_tokens")
      .update({ created_at: new Date(Date.now() - 120_000).toISOString() })
      .eq("user_id", u.id)
      .eq("purpose", "verify_email");
    const since2 = new Date();
    await open(page, "/verify-email");
    await page.getByLabel(/البريد/).fill(u.email);
    await page.getByRole("button", { name: "إرسال رابط جديد" }).click();
    await expect(page.getByText(SENT_IF_EXISTS)).toBeVisible();
    const second = await mailLink(u.email, "/verify-email", since2);
    expect(second).not.toBe(first);

    await open(page, first);
    await page.getByRole("button", { name: "تأكيد البريد الإلكتروني" }).click();
    await expect(page.getByText(EXPIRED)).toBeVisible();

    await open(page, second);
    await page.getByRole("button", { name: "تأكيد البريد الإلكتروني" }).click();
    await expect(page.getByText(EXPIRED)).toHaveCount(0);
    await login(page, "unverified");
    await expect(page).toHaveURL(/\/home$/);
  });
});

test.describe("passwords and sessions (A2, A3, A8)", () => {
  test("A8: forgot password answers the same for an unknown email", async ({ page }) => {
    await open(page, "/forgot-password");
    await page.getByLabel(/البريد/).fill("nobody.at.all@example.test");
    await page.getByRole("button", { name: "إرسال الرابط" }).click();
    await expect(page.getByText(SENT_IF_EXISTS)).toBeVisible();
  });

  test("A2 + A3 + A8: two devices; a reset link works once and ends the other session", async ({ browser, page, state }) => {
    const u = state.users.password;
    const a = await device(browser, "password");
    const b = await device(browser, "password");
    await expect(a.page).toHaveURL(/\/home$/);
    await expect(b.page).toHaveURL(/\/home$/);

    const since = new Date(Date.now() - 1000);
    await open(page, "/forgot-password");
    await page.getByLabel(/البريد/).fill(u.email);
    await page.getByRole("button", { name: "إرسال الرابط" }).click();
    await expect(page.getByText(SENT_IF_EXISTS)).toBeVisible();
    const link = await mailLink(u.email, "/reset-password", since);

    const fresh = newPassword();
    await open(page, link);
    await page.getByLabel("كلمة المرور الجديدة").fill(fresh);
    await page.getByLabel("تأكيد كلمة المرور").fill(fresh);
    await page.getByRole("button", { name: "حفظ كلمة المرور" }).click();
    await expect(page).toHaveURL(/\/login\?reset=1/);

    await page.goto(link);
    await expect(page.getByText(EXPIRED)).toBeVisible();

    await login(page, "password");
    await expect(page.getByText(INVALID)).toBeVisible();
    await login(page, "password", fresh);
    await expect(page).toHaveURL(/\/home$/);

    // A3: both earlier sessions are over.
    for (const d of [a, b]) {
      await d.page.goto("/track");
      await expect(d.page).toHaveURL(/\/(login|session-ended)/);
      await d.context.close();
    }
    state.users.password.password = fresh;
  });
});
