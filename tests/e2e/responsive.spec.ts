import { device, expect, expectNoHorizontalScroll, test } from "./fixtures";
import { service, type Persona } from "./seed";

// TESTING_PLAN U1–U4: Arabic RTL, dark theme, phone (375) and tablet (768) widths, error pages.

const PHONE = { width: 375, height: 812 };
const TABLET = { width: 768, height: 1024 };

const PAGES: Record<"reporter" | "technician" | "engineer" | "admin", string[]> = {
  reporter: ["/home", "/scan", "/new-ticket", "/track", "/notifications", "/account"],
  technician: ["/technician", "/technician/history", "/search", "/notifications", "/account"],
  engineer: ["/engineer", "/engineer/distribution", "/engineer/performance", "/engineer/locations", "/engineer/users"],
  admin: ["/admin", "/admin/tickets", "/admin/users", "/search", "/admin/locations", "/admin/audit", "/admin/performance", "/admin/settings/backup"],
};

for (const [name, viewport] of [["phone 375", PHONE], ["tablet 768", TABLET]] as const) {
  for (const [persona, paths] of Object.entries(PAGES) as [Persona, string[]][]) {
    test(`U2: ${persona} pages fit a ${name} screen, in Arabic RTL`, async ({ browser }) => {
      const { page, context } = await device(browser, persona, viewport);
      for (const path of paths) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        await expect(page.locator("html")).toHaveAttribute("lang", "ar");
        await expect(page.getByRole("heading").first(), path).toBeVisible();
        await expectNoHorizontalScroll(page, path);
      }
      if (viewport === PHONE) {
        // The menu opens from the button on small screens.
        await page.getByRole("button", { name: "فتح القائمة" }).click();
        await expect(page.getByRole("navigation", { name: "القائمة الرئيسية" }).last()).toBeVisible();
      }
      await context.close();
    });
  }
}

test("U3: restore and import on a phone say 'from a computer only'", async ({ browser }) => {
  const { page, context } = await device(browser, "admin", PHONE);
  await page.goto("/admin/settings/backup");
  await expect(page.getByText("استعادة النسخة متاحة من الكمبيوتر فقط.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /رفع|اختيار ملف/ })).toBeHidden();
  await page.goto("/admin/import");
  await expect(page.getByText("استيراد Excel متاح من الكمبيوتر فقط.", { exact: false })).toBeVisible();
  await context.close();
});

test("U1: dark only, even for an account and a device that had chosen light (UI-01)", async ({ browser, state }) => {
  await service().from("user_preferences").update({ theme: "light" }).eq("user_id", state.users.technician.id);
  const { page, context } = await device(browser, "technician");
  await context.addCookies([{ name: "znu-theme", value: "light", url: page.url() }]);
  await page.emulateMedia({ colorScheme: "light" });
  for (const path of ["/technician", "/account"]) {
    await page.goto(path);
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(14, 17, 15)");
    await expect(page.getByRole("button", { name: /التبديل للوضع/ })).toHaveCount(0);
  }
  await context.close();
});

test("the search page says what it is for, with a full-width field, and finds people", async ({ browser, state }) => {
  const { page, context } = await device(browser, "admin");
  await page.goto("/search");
  await expect(page.getByText("مكان واحد للوصول إلى أي شيء مسجّل في النظام", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText(["البلاغات", "المستخدمون", "الأماكن", "أنواع الأعطال"]);
  const field = page.getByLabel("كلمة البحث");
  expect((await field.boundingBox())!.width).toBeGreaterThan(400); // it once collapsed to 32px
  await field.fill(state.users.technician.username);
  await field.press("Enter");
  await expect(page.getByRole("link", { name: state.users.technician.fullName })).toBeVisible();
  await page.goto("/search?q=zzqqxx");
  await expect(page.getByText("لا توجد نتائج لـ «zzqqxx»")).toBeVisible();
  await context.close();
});

for (const [name, viewport] of [["desktop", { width: 1366, height: 640 }], ["phone", { width: 375, height: 600 }]] as const) {
  test(`the side menu scrolls on its own, apart from the page (${name})`, async ({ browser }) => {
    const { page, context } = await device(browser, "admin");
    await page.setViewportSize(viewport);
    await page.goto("/admin/audit");
    if (name === "phone") await page.getByRole("button", { name: "فتح القائمة" }).click();
    const nav = page.getByRole("navigation", { name: "القائمة الرئيسية" });
    const logout = page.getByRole("button", { name: "تسجيل الخروج" });
    await expect(logout).toBeInViewport();
    await nav.hover();
    await page.mouse.wheel(0, 3000);
    await expect(nav.getByRole("link", { name: "الإشعارات" })).toBeInViewport();
    await expect(logout).toBeInViewport();
    // At the end of the menu, the wheel still does not move the page.
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    if (name === "desktop") {
      // And the other way round: the page scrolls, the menu stays where it was.
      const before = await nav.evaluate((e) => e.scrollTop);
      expect(before).toBeGreaterThan(0);
      await page.getByRole("main").hover();
      await page.mouse.wheel(0, 400);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      expect(await nav.evaluate((e) => e.scrollTop)).toBe(before);
      // A page low in the list opens with its item in view.
      await page.goto("/admin/settings/backup");
      await expect(nav.getByRole("link", { name: "النسخ الاحتياطي" })).toBeInViewport();
    }
    await context.close();
  });
}

test("U4: unknown page shows 404, wrong role shows 403, signed-out session shows login", async ({ browser, page }) => {
  const { page: reporter, context } = await device(browser, "reporter");
  const res = await reporter.goto("/no-such-page-here");
  expect(res?.status()).toBe(404);
  await expect(reporter.getByRole("heading").first()).toBeVisible();
  await reporter.goto("/admin");
  await expect(reporter).toHaveURL(/\/403/);
  await context.close();

  await page.goto("/session-ended");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});
