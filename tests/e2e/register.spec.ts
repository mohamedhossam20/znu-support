import { randomBytes } from "node:crypto";
import { expect, mailLink, open, signIn, submitLogin, test } from "./fixtures";
import { newPassword, service } from "./seed";

// Self sign-up for reporters (REG-01..03): register, verify the email, sign in; the Super Admin
// can close the page.

test.describe.serial("self sign-up (REG-01..03)", () => {
  const created: string[] = [];

  test.afterAll(async () => {
    // Same as the run's own accounts: they can never sign in again.
    const db = service();
    if (created.length) await db.from("profiles").update({ is_active: false }).in("id", created);
    for (const id of created) await db.auth.admin.updateUserById(id, { ban_duration: "876000h" });
    await db.from("system_settings").update({ value: true }).eq("key", "self_signup_open");
  });

  test("a new reporter registers, must verify the email, then signs in", async ({ page, state }) => {
    const tag = randomBytes(4).toString("hex");
    const username = `e2e.reg${tag}`;
    const email = `e2e.reg.${tag}@test.local`;
    const password = newPassword();

    // The site's address opens the sign-up page (REG-04); login keeps a link to it.
    await open(page, "/");
    await expect(page).toHaveURL(/\/register$/);
    await open(page, "/login");
    await page.getByRole("link", { name: "إنشاء حساب مقدم بلاغ" }).click();
    await expect(page).toHaveURL(/\/register$/);
    await page.waitForLoadState("networkidle");

    await page.getByLabel("الاسم الكامل").fill("مبلغ التسجيل الذاتي");
    await page.getByLabel("البريد الإلكتروني").fill(email);
    await page.getByLabel("اسم المستخدم").fill(username);
    await page.getByLabel("رقم الموبايل").fill("+20 100 123 4567");
    await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
    await page.getByLabel("تأكيد كلمة المرور").fill(password);

    // The college is required (CON-11).
    const since = new Date(Date.now() - 1000);
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByText("اختر الكلية أو الإدارة من القائمة")).toBeVisible();
    await page.getByLabel("الكلية أو الإدارة").selectOption(state.orgUnitId);
    await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
    await page.getByLabel("تأكيد كلمة المرور").fill(password);
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByText("تم إنشاء حسابك.")).toBeVisible();

    const { data: profile } = await service()
      .from("profiles")
      .select("id, role, phone, org_unit_id")
      .eq("username", username)
      .single();
    expect(profile).toMatchObject({ role: "reporter", phone: "01001234567", org_unit_id: state.orgUnitId });
    created.push(profile!.id);

    // Not before the email is verified (CON-01).
    await open(page, "/login");
    await submitLogin(page, username, password);
    await expect(page.getByText(/يجب تأكيد بريدك الإلكتروني قبل أول دخول/)).toBeVisible();

    await open(page, await mailLink(email, "/verify-email", since));
    await page.getByRole("button", { name: "تأكيد البريد الإلكتروني" }).click();
    await expect(page.getByText(/تم تأكيد بريدك الإلكتروني/)).toBeVisible();

    await open(page, "/login");
    await submitLogin(page, username, password);
    await expect(page).toHaveURL(/\/home$/);

    // The same username or email cannot be taken twice.
    await page.context().clearCookies();
    await open(page, "/register");
    await page.getByLabel("الاسم الكامل").fill("مبلغ آخر");
    await page.getByLabel("البريد الإلكتروني").fill(`other.${email}`);
    await page.getByLabel("اسم المستخدم").fill(username);
    await page.getByLabel("رقم الموبايل").fill("01101234567");
    await page.getByLabel("الكلية أو الإدارة").selectOption(state.orgUnitId);
    await page.getByLabel("كلمة المرور", { exact: true }).fill(password);
    await page.getByLabel("تأكيد كلمة المرور").fill(password);
    await page.getByRole("button", { name: "إنشاء الحساب" }).click();
    await expect(page.getByText("اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر.")).toBeVisible();
  });

  test("the Super Admin closes and reopens the page", async ({ browser, page }) => {
    await signIn(page, "admin");
    await open(page, "/admin/settings/signup");
    await page.getByRole("button", { name: "قفل صفحة التسجيل" }).click();
    await expect(page.getByText("تم قفل صفحة التسجيل.")).toBeVisible();

    const visitor = await browser.newContext();
    const other = await visitor.newPage();
    await open(other, "/");
    await expect(other).toHaveURL(/\/login$/);
    await open(other, "/register");
    await expect(other).toHaveURL(/\/login$/);

    await open(page, "/admin/settings/signup");
    await page.getByRole("button", { name: "فتح صفحة التسجيل" }).click();
    await expect(page.getByText("تم فتح صفحة التسجيل.")).toBeVisible();
    await open(other, "/");
    await expect(other).toHaveURL(/\/register$/);
    await expect(other.getByRole("button", { name: "إنشاء الحساب" })).toBeVisible();
    await visitor.close();
  });
});
