import { device, expect, open, test } from "./fixtures";
import { service } from "./seed";

test("LOC-01: the admin deletes a building, once it has no open tickets; the old ticket stays", async ({ browser, state }) => {
  test.slow();
  const db = service();
  const code = `D${state.tag.toUpperCase()}`;
  const name = `مبنى للحذف ${state.tag}`;
  const room = `قاعة للحذف ${state.tag}`;
  const { data: building } = await db.from("buildings").insert({ code, name, type: "educational" }).select("id").single();
  const { data: floor } = await db.from("floors").insert({ building_id: building!.id, name: "الأرضي" }).select("id").single();
  const { data: place } = await db.from("locations").insert({ floor_id: floor!.id, name: room, type: "room" }).select("id").single();
  await db.from("qr_codes").insert({ location_id: place!.id, code: `ZNU-QR-${code}-001` });

  const reporter = await device(browser, "reporter2");
  await open(reporter.page, `/new-ticket?location=${place!.id}`);
  await reporter.page.locator('input[name="categoryIds"]').first().check();
  await reporter.page.getByRole("button", { name: "إرسال البلاغ" }).click();
  const shown = reporter.page.getByText(/ZNU-\d{4}-\d{6}/).first();
  await expect(shown).toBeVisible();
  const number = (await shown.textContent())!.match(/ZNU-\d{4}-\d{6}/)![0];

  const engineer = await device(browser, "engineer");
  await open(engineer.page, `/engineer/locations?building=${building!.id}`);
  await expect(engineer.page.getByRole("button", { name: "تعديل المبنى" })).toBeVisible();
  await expect(engineer.page.getByRole("button", { name: "حذف المبنى" })).toHaveCount(0);
  await engineer.context.close();

  const { page, context } = await device(browser, "admin");
  const dialog = page.getByRole("dialog");
  await open(page, `/admin/locations?building=${building!.id}`);
  await page.getByRole("button", { name: "حذف المبنى" }).click();
  await expect(dialog.getByText(name, { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "حذف نهائي" }).click();
  await expect(dialog.getByText("في هذا المبنى بلاغات مفتوحة", { exact: false })).toBeVisible();

  const cancelled = await db.from("tickets")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: "اختبار آلي" }).eq("ticket_number", number);
  expect(cancelled.error).toBeNull();
  await dialog.getByRole("button", { name: "حذف نهائي" }).click();
  await expect(page.getByText("تم حذف المبنى نهائيًا.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(name)).toHaveCount(0);

  await open(page, `/search?q=${encodeURIComponent(room)}`);
  await expect(page.locator(`a[href*="${building!.id}"]`)).toHaveCount(0);
  await open(page, `/admin/tickets/${number}`);
  await expect(page.getByText(name, { exact: false }).first()).toBeVisible();
  await context.close();

  await open(reporter.page, `/track?number=${number}`);
  await expect(reporter.page.getByText(name, { exact: false }).first()).toBeVisible();
  await open(reporter.page, "/new-ticket");
  await expect(reporter.page.getByRole("option", { name })).toHaveCount(0);
  await reporter.context.close();
});
