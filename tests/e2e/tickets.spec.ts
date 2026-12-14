import type { Page } from "@playwright/test";
import { device, expect, open, signIn, submitLogin, test } from "./fixtures";

// One ticket through its whole life, by every role (TESTING_PLAN T14, E8, N4, M7).
test.describe.configure({ mode: "serial" });

let number = "";

/** One step of the work. Only closing asks to confirm (DESIGN.md §9). */
async function step(page: Page, label: string, confirm?: string) {
  const button = page.getByRole("button", { name: label, exact: true });
  await button.click();
  if (confirm) await page.getByRole("button", { name: confirm, exact: true }).click();
  await expect(button).toHaveCount(0);
}

test("T14: a QR link asks a signed-out visitor to sign in, then opens the form at that place", async ({ page, state }) => {
  await open(page, `/r/${state.qrToken}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.waitForLoadState("networkidle");
  await submitLogin(page, state.users.reporter.username, state.users.reporter.password);
  await expect(page).toHaveURL(new RegExp(`/new-ticket\\?location=${state.locationId}`));
  await expect(page.locator('[name="locationId"]')).toHaveValue(state.locationId);
  await expect(page.getByText("تم التعرف على الموقع تلقائيًا من كود الـ QR.")).toBeVisible();

  await page.locator('input[name="categoryIds"]').first().check();
  await page.getByLabel("اكتب أي تفاصيل تساعد الفني").fill(`بلاغ من الاختبار الآلي ${state.tag}`);
  await page.getByRole("button", { name: "إرسال البلاغ" }).click();
  const shown = page.getByText(/ZNU-\d{4}-\d{6}/).first();
  await expect(shown).toBeVisible();
  number = (await shown.textContent())!.match(/ZNU-\d{4}-\d{6}/)![0];
});

test("T14: a wrong QR code gives one general message", async ({ page }) => {
  await signIn(page, "reporter");
  await page.goto("/r/this-token-does-not-exist-123");
  await expect(page.getByRole("heading", { name: "الكود غير صالح" })).toBeVisible();
});

test("the admin assigns the ticket to the technician", async ({ page, state }) => {
  await signIn(page, "admin");
  await open(page, `/admin/tickets/${number}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const reassign = page.getByRole("button", { name: "إعادة التوزيع", exact: true });
  const alreadyOurs = await page.getByText(state.users.technician.fullName).first().isVisible();
  if (alreadyOurs) {
    // Round robin already gave it to our technician (working hours).
  } else if (await reassign.isVisible()) {
    // Assigned automatically to someone else during working hours: move it to our technician.
    await reassign.click();
    await page.getByLabel("الفني").selectOption(state.users.technician.id);
    await page.getByLabel("سبب إعادة التوزيع").fill("اختبار آلي");
    await page.getByRole("dialog").getByRole("button", { name: "إعادة التوزيع" }).click();
  } else if (await page.getByRole("button", { name: "إسناد لفني", exact: true }).isVisible()) {
    await page.getByRole("button", { name: "إسناد لفني", exact: true }).click();
    await page.getByLabel("الفني").selectOption(state.users.technician.id);
    await page.getByRole("dialog").getByRole("button", { name: "إسناد", exact: true }).click();
  }
  await expect(page.getByText(state.users.technician.fullName).first()).toBeVisible();
});

test("the technician works, leaves an internal note and escalates", async ({ page, state }) => {
  await signIn(page, "technician");
  await open(page, `/technician/tickets/${number}`);
  await step(page, "قبول البلاغ");
  await step(page, "في الطريق");
  await step(page, "بدء العمل");
  await expect(page.getByRole("button", { name: "تم الحل وإغلاق البلاغ" })).toBeVisible();

  await page.getByLabel("ملاحظة داخلية").fill(`ملاحظة داخلية سرية ${state.tag}`);
  await page.getByRole("button", { name: "إضافة الملاحظة" }).click();
  await expect(page.getByText(`ملاحظة داخلية سرية ${state.tag}`).first()).toBeVisible();

  await page.getByRole("button", { name: "تصعيد للمهندسين" }).click();
  await page.getByLabel("سبب التصعيد").fill(`سبب تصعيد سري ${state.tag}`);
  await page.getByLabel("الخطوات التي جربتها").fill("أعدت تشغيل الجهاز");
  await page.getByLabel("النتيجة").fill("لم ينجح");
  await page.getByRole("button", { name: "تأكيد التصعيد" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("E8 + N4: the reporter sees 'work started', and no escalation or internal note", async ({ page, state }) => {
  await signIn(page, "reporter");
  await open(page, `/track?number=${number}`);
  await expect(page.getByText("بدأ العمل").first()).toBeVisible();
  const body = await page.locator("main").innerText();
  expect(body).not.toContain(`ملاحظة داخلية سرية ${state.tag}`);
  expect(body).not.toContain(`سبب تصعيد سري ${state.tag}`);
  expect(body).not.toMatch(/تصعيد|المهندس/);
});

test("M7: another reporter cannot open the ticket, by number or by team pages", async ({ browser }) => {
  const { page, context } = await device(browser, "reporter2");
  await open(page, `/track?number=${number}`);
  await expect(page.getByText("البلاغ غير موجود. تأكد من الرقم وحاول مرة أخرى.")).toBeVisible();
  await open(page, `/technician/tickets/${number}`);
  await expect(page).toHaveURL(/\/403/);
  await context.close();
});

test("the engineer accepts the escalation and closes the ticket", async ({ page }) => {
  await signIn(page, "engineer");
  await open(page, `/engineer/tickets/${number}`);
  await page.getByRole("button", { name: "قبول التصعيد" }).click();
  await step(page, "في الطريق");
  await step(page, "بدء العمل");
  await step(page, "تم الحل وإغلاق البلاغ", "نعم، أغلق البلاغ");
  await expect(page.getByText("تم الحل وأُغلق").first()).toBeVisible();
});

test("the reporter sees the ticket closed", async ({ page }) => {
  await signIn(page, "reporter");
  await open(page, `/track?number=${number}`);
  await expect(page.getByText("تم حل المشكلة وإغلاق البلاغ").first()).toBeVisible();
});
