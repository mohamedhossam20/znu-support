import jsQR from "jsqr";
import { qrText } from "../../src/lib/qr-code";
import { device, expect, test } from "./fixtures";
import { service } from "./seed";

// UI-02: a printed QR label is one landscape A4 sheet per place, with the logo inside the code.

test("labels print one landscape A4 page per place, long names included", async ({ browser, state }) => {
  const db = service();
  const { data: first } = await db.from("locations").select("floor_id, floors(building_id)").eq("id", state.locationId).single();
  const buildingId = (first!.floors as unknown as { building_id: string }).building_id;
  const longName = `معمل أبحاث الحاسبات والذكاء الاصطناعي المتقدمة بالدور الأرضي ${state.tag}`;
  const { data: second } = await db.from("locations").insert({ floor_id: first!.floor_id, name: longName, type: "lab" }).select("id").single();
  await db.from("qr_codes").insert({ location_id: second!.id, code: `ZNU-QR-E${state.tag.toUpperCase()}-102` });

  const { page, context } = await device(browser, "admin");
  await page.goto(`/labels?building=${buildingId}`);
  const sheets = page.getByRole("article");
  await expect(sheets).toHaveCount(2);
  for (const name of [state.locationName, longName]) {
    const sheet = sheets.filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(sheet.locator("svg image")).toHaveAttribute("href", "/logo.png");
    // Nothing is cut off: the text and the code fit inside the frame.
    const frame = sheet.locator("> div");
    expect(await frame.evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth])).toEqual([0, 0]);
  }

  // QR-01: what is printed, logo included, is read by the system's scanner, and holds no link.
  const code = sheets.filter({ hasText: state.locationName }).locator("svg");
  const shot = (await code.screenshot()).toString("base64");
  const image = await page.evaluate(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data] };
  }, shot);
  expect(jsQR(Uint8ClampedArray.from(image.data), image.width, image.height)?.data).toBe(qrText(state.qrToken));

  const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(2);
  const [, width, height] = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/)!.map(Number);
  expect(Math.round((width / 72) * 25.4)).toBe(297); // mm
  expect(Math.round((height / 72) * 25.4)).toBe(210);

  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await context.close();
  await db.from("locations").update({ is_active: false }).eq("id", second!.id);
  await db.from("qr_codes").update({ is_active: false }).eq("location_id", second!.id);
});
