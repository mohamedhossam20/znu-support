import { randomBytes } from "node:crypto";
import { expect, mailLink, open, signIn, submitLogin, test } from "./fixtures";
import { service } from "./seed";

// USR-01: the Super Admin added an engineer with a mistyped email, and corrects it.

const created: string[] = [];

test.afterAll(async () => {
  const db = service();
  if (created.length) await db.from("profiles").update({ is_active: false }).in("id", created);
  for (const id of created) await db.auth.admin.updateUserById(id, { ban_duration: "876000h" });
});

test("USR-01: a corrected email gets a new link, and the link sent to the wrong one stops", async ({ browser, page, state }) => {
  const tag = randomBytes(4).toString("hex");
  const fullName = `مهندس تصحيح ${tag}`;
  const wrong = `e2e.wrong.${tag}@test.local`;
  const right = `e2e.right.${tag}@test.local`;

  await signIn(page, "admin");
  await open(page, "/admin/users");
  await page.getByRole("button", { name: "إضافة مستخدم" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("الاسم الكامل").fill(fullName);
  await dialog.getByLabel("البريد الإلكتروني").fill(wrong);
  await dialog.getByLabel("الدور").selectOption("engineer");
  await dialog.getByRole("button", { name: "إنشاء الحساب" }).click();
  await expect(dialog.getByText("كلمة المرور المؤقتة")).toBeVisible();
  const [username, password] = await dialog.locator("p.font-mono").allInnerTexts();
  await dialog.getByRole("button", { name: "تم، إغلاق" }).click();

  const { data: profile } = await service().from("profiles").select("id").eq("email", wrong).single();
  created.push(profile!.id);
  const wrongLink = await mailLink(wrong, "/verify-email");

  // At once, inside the 60 seconds that hold back a second link.
  await open(page, `/admin/users?q=${username}`);
  const row = page.getByRole("listitem").filter({ hasText: fullName });
  await row.getByRole("button", { name: "تصحيح الإيميل" }).click();
  await expect(dialog.getByText(wrong)).toBeVisible();
  const email = dialog.getByLabel("البريد الصحيح");
  const save = dialog.getByRole("button", { name: "تصحيح وإرسال الرابط" });
  await email.fill(state.users.engineer.email);
  await save.click();
  await expect(dialog.getByText("البريد الإلكتروني مستخدم في حساب آخر.")).toBeVisible();
  await email.fill(right);
  await save.click();
  await expect(dialog.getByText(/تم تصحيح البريد، وأُرسل رابط تحقق جديد/)).toBeVisible();

  const { data: auth } = await service().auth.admin.getUserById(profile!.id);
  expect(auth.user?.email).toBe(right);
  expect(auth.user?.email_confirmed_at).toBeFalsy();

  const context = await browser.newContext();
  const engineer = await context.newPage();
  await open(engineer, wrongLink);
  await engineer.getByRole("button", { name: "تأكيد البريد الإلكتروني" }).click();
  await expect(engineer.getByText(/الرابط غير صالح أو انتهت صلاحيته/)).toBeVisible();

  await open(engineer, await mailLink(right, "/verify-email"));
  await engineer.getByRole("button", { name: "تأكيد البريد الإلكتروني" }).click();
  await expect(engineer.getByText(/تم تأكيد بريدك الإلكتروني/)).toBeVisible();
  await open(engineer, "/login");
  await submitLogin(engineer, username, password);
  await expect(engineer).toHaveURL(/\/engineer/);
  await context.close();

  // Verified now: only its owner can change it.
  await open(page, `/admin/users?q=${username}`);
  await expect(row.getByRole("button", { name: "تعديل" })).toBeVisible();
  await expect(row.getByRole("button", { name: "تصحيح الإيميل" })).toHaveCount(0);
});
