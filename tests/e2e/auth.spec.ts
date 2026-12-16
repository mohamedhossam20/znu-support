import { device, expect, login, open, submitLogin, test } from "./fixtures";
import { service } from "./seed";

// TESTING_PLAN §3.1 (A1–A8) in a real browser, against the real Auth server. USR-02 removed the email links (A7, A8).

const INVALID = "اسم المستخدم أو كلمة المرور غير صحيحة.";

test.describe("sign-in (A1, A4, A5, A6)", () => {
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
});

test.describe("passwords and sessions (A2, A3, USR-02)", () => {
  test("A2 + A3 + USR-02: the admin makes a new password; the old one and the other sessions end", async ({ browser, page, state }) => {
    test.slow(); // four signed-in browsers
    const u = state.users.password;
    const a = await device(browser, "password");
    const b = await device(browser, "password");
    await expect(a.page).toHaveURL(/\/home$/);
    await expect(b.page).toHaveURL(/\/home$/);

    const admin = await device(browser, "admin");
    await open(admin.page, "/admin/settings/contact");
    await admin.page.getByLabel("اسم المشرف").fill("مشرف الاختبار الآلي");
    await admin.page.getByLabel("رقم الهاتف").fill("010 1234 5678");
    await admin.page.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(admin.page.getByText("تم حفظ رقم التواصل.")).toBeVisible();

    // What the user sees: whom to contact, and no email form.
    await open(page, "/login");
    await page.getByRole("link", { name: "نسيت كلمة المرور؟" }).click();
    await expect(page.getByText("مشرف الاختبار الآلي")).toBeVisible();
    await expect(page.getByRole("link", { name: "01012345678" })).toHaveAttribute("href", "tel:01012345678");
    await expect(page.getByRole("textbox")).toHaveCount(0);

    await open(admin.page, `/admin/users?q=${u.username}`);
    const row = admin.page.getByRole("listitem").filter({ hasText: u.username });
    await row.getByRole("button", { name: "كلمة مرور جديدة" }).click();
    const dialog = admin.page.getByRole("dialog");
    await dialog.getByRole("button", { name: "إنشاء كلمة مرور" }).click();
    await expect(dialog.getByText("كلمة المرور تظهر هذه المرة فقط")).toBeVisible();
    const [username, fresh] = await dialog.locator("p.font-mono").allInnerTexts();
    expect(username).toBe(u.username);
    await admin.context.close();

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

  test("USR-02: an account the admin creates signs in at once, with no email step", async ({ browser, page, state }) => {
    const fullName = `فني بدون تأكيد ${state.tag}`;
    const admin = await device(browser, "admin");
    await open(admin.page, "/admin/users");
    await admin.page.getByRole("button", { name: "إضافة مستخدم" }).click();
    const dialog = admin.page.getByRole("dialog");
    await dialog.getByLabel("الاسم الكامل").fill(fullName);
    await dialog.getByLabel("البريد الإلكتروني").fill(`e2e.direct.${state.tag}@example.test`);
    await dialog.getByLabel("الدور").selectOption("technician");
    await dialog.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(dialog.getByText("كلمة المرور المؤقتة")).toBeVisible();
    const [username, password] = await dialog.locator("p.font-mono").allInnerTexts();
    await admin.context.close();

    await open(page, "/login");
    await submitLogin(page, username, password);
    await expect(page).toHaveURL(/\/technician/);

    // Can never sign in again after the run, like the seeded accounts.
    const { data } = await service().from("profiles").update({ is_active: false }).eq("username", username).select("id").single();
    await service().auth.admin.updateUserById(data!.id, { ban_duration: "876000h" });
  });

  test("USR-03: the admin deletes an account: out at once, gone from the lists, and its email is free again", async ({ browser, page, state }) => {
    test.slow();
    const fullName = `فني للحذف ${state.tag}`;
    const email = `e2e.delete.${state.tag}@example.test`;
    const admin = await device(browser, "admin");
    const dialog = admin.page.getByRole("dialog");
    const create = async () => {
      await open(admin.page, "/admin/users");
      await admin.page.getByRole("button", { name: "إضافة مستخدم" }).click();
      await dialog.getByLabel("الاسم الكامل").fill(fullName);
      await dialog.getByLabel("البريد الإلكتروني").fill(email);
      await dialog.getByLabel("الدور").selectOption("technician");
      await dialog.getByRole("button", { name: "إنشاء الحساب" }).click();
      await expect(dialog.getByText("كلمة المرور المؤقتة")).toBeVisible();
      return dialog.locator("p.font-mono").allInnerTexts();
    };
    const remove = async (username: string) => {
      await open(admin.page, `/admin/users?q=${username}`);
      await admin.page.getByRole("listitem").filter({ hasText: username }).getByRole("button", { name: "حذف", exact: true }).click();
      await expect(dialog.getByText("لا يمكن استرجاع الحساب", { exact: false })).toBeVisible();
      await dialog.getByRole("button", { name: "حذف نهائي" }).click();
      await expect(admin.page.getByText("تم حذف الحساب نهائيًا.")).toBeVisible();
      await expect(admin.page.getByText("لا توجد حسابات مطابقة.")).toBeVisible();
    };

    const [username, password] = await create();
    await open(page, "/login");
    await submitLogin(page, username, password);
    await expect(page).toHaveURL(/\/technician/);

    await remove(username);
    await page.goto("/technician/history");
    await expect(page).toHaveURL(/\/session-ended/);
    await page.getByRole("button", { name: "تسجيل الدخول" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.waitForLoadState("networkidle");
    await submitLogin(page, username, password);
    await expect(page.getByText(INVALID)).toBeVisible();
    await open(admin.page, `/search?q=${encodeURIComponent(fullName)}`);
    await expect(admin.page.getByText(username)).toHaveCount(0);

    const [again] = await create();
    await remove(again);

    // The engineer and the admin's own row have no such button.
    await open(admin.page, `/admin/users?q=${state.users.admin.username}`);
    await expect(admin.page.getByRole("button", { name: "تعديل" })).toBeVisible();
    await expect(admin.page.getByRole("button", { name: "حذف", exact: true })).toHaveCount(0);
    await admin.context.close();
    const engineer = await device(browser, "engineer");
    await open(engineer.page, `/engineer/users?q=${state.users.technician.username}`);
    await expect(engineer.page.getByRole("button", { name: "تعطيل" })).toBeVisible();
    await expect(engineer.page.getByRole("button", { name: "حذف", exact: true })).toHaveCount(0);
    await engineer.context.close();
  });
});
