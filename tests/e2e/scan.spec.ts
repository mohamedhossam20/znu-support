import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import { expect, open, signIn, submitLogin, test } from "./fixtures";
import { qrText } from "../../src/lib/qr-code";

// QR-01: the camera opens inside the system, and a place's code is useless anywhere else.
// The browser's made-up camera plays this film; each test first writes what the camera "sees".
const FILM = path.join(tmpdir(), "znu-e2e-camera.y4m");
const CAMERA = ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${FILM}`];
// CI's default browser is the small "headless shell", which has no camera support at all; the full
// Chromium, installed next to it, behaves like a real phone's browser. Elsewhere: playwright.config.ts.
test.use({ launchOptions: { args: CAMERA }, ...(process.env.CI ? { channel: "chromium" } : {}) });

const W = 640;
const H = 480;

function cameraSees(text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "H" });
  const dot = Math.floor(300 / modules.size);
  const left = Math.floor((W - dot * modules.size) / 2);
  const top = Math.floor((H - dot * modules.size) / 2);
  const light = Buffer.alloc(W * H, 225);
  for (let y = 0; y < modules.size * dot; y++) {
    for (let x = 0; x < modules.size * dot; x++) {
      if (modules.get(Math.floor(y / dot), Math.floor(x / dot))) light[(top + y) * W + left + x] = 40;
    }
  }
  const frame = Buffer.concat([Buffer.from("FRAME\n"), light, Buffer.alloc((W * H) / 2, 128)]);
  writeFileSync(FILM, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}

test("T14: scanning inside the system opens the form at that place, and lets go of the camera", async ({ page, context, state }) => {
  cameraSees(qrText(state.qrToken));
  await context.grantPermissions(["camera"]);

  await open(page, "/scan");
  await expect(page).toHaveURL(/\/login\?next=%2Fscan/);
  await submitLogin(page, state.users.reporter.username, state.users.reporter.password);

  await expect(page).toHaveURL(new RegExp(`/new-ticket\\?location=${state.locationId}`), { timeout: 20_000 });
  await expect(page.locator('[name="locationId"]')).toHaveValue(state.locationId);
  await expect(page.getByText("تم التعرف على الموقع تلقائيًا من كود الـ QR.")).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.srcObject).length)).toBe(0);
});

test("the scan button is on the reporter's home page and on the ticket form", async ({ page, context, state }) => {
  cameraSees(qrText(state.qrToken));
  await context.grantPermissions(["camera"]);
  await signIn(page, "reporter");

  await page.getByRole("link", { name: /الكود مش موجود/ }).click();
  await expect(page.locator('[name="locationId"]')).toHaveValue("");
  await page.getByRole("main").getByRole("link", { name: "امسح كود المكان" }).click();
  await expect(page.locator('[name="locationId"]:visible')).toHaveValue(state.locationId, { timeout: 20_000 });

  // Another place chosen by hand, then the same code again: the scan decides.
  await page.locator('[name="locationId"]:visible').selectOption("");
  await page.getByRole("main").getByRole("link", { name: "امسح كود المكان" }).click();
  await expect(page.locator('[name="locationId"]:visible')).toHaveValue(state.locationId, { timeout: 20_000 });

  await page.goto("/home");
  await page.getByRole("link", { name: /امسح كود المكان/ }).click();
  await expect(page).toHaveURL(new RegExp(`/new-ticket\\?location=${state.locationId}`), { timeout: 20_000 });
});

test("T14: a code that is not a place gives one general message, and the camera stays open", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  await signIn(page, "reporter");
  for (const wrong of ["https://example.test/menu", "ZNU:this-token-does-not-exist-1"]) {
    cameraSees(wrong);
    await page.goto("/scan");
    await expect(page.getByText("الكود ده مش تابع لمكان متاح في النظام", { exact: false })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("صورة الكاميرا")).toBeVisible();
    await expect(page).toHaveURL(/\/scan$/);
  }
});

test("without permission the page says how to allow the camera, then works once allowed", async ({ page, context, state }) => {
  cameraSees(qrText(state.qrToken));
  await signIn(page, "reporter");
  await page.goto("/scan");
  await expect(page.getByText("الكاميرا مقفولة للموقع ده", { exact: false })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "اختيار المكان يدويًا" })).toBeVisible();

  await context.grantPermissions(["camera"]);
  await page.getByRole("button", { name: "المحاولة مرة أخرى" }).click();
  await expect(page).toHaveURL(/\/new-ticket\?location=/, { timeout: 20_000 });
});

test("the old QR link opens nothing from outside the scanner", async ({ page, state }) => {
  await signIn(page, "reporter");
  await page.goto(`/r/${state.qrToken}`);
  await expect(page.getByRole("heading", { name: "الصفحة غير موجودة" })).toBeVisible();
});
