import { device, expect, expectNoHorizontalScroll, test } from "./fixtures";
import type { Persona } from "./seed";

// TESTING_PLAN U1–U4: Arabic RTL, both themes, phone (375) and tablet (768) widths, error pages.

const PHONE = { width: 375, height: 812 };
const TABLET = { width: 768, height: 1024 };

const PAGES: Record<"reporter" | "technician" | "engineer" | "admin", string[]> = {
  reporter: ["/home", "/new-ticket", "/track", "/notifications", "/account"],
  technician: ["/technician", "/technician/history", "/search", "/notifications", "/account"],
  engineer: ["/engineer", "/engineer/distribution", "/engineer/performance", "/engineer/locations", "/engineer/users"],
  admin: ["/admin", "/admin/tickets", "/admin/users", "/admin/locations", "/admin/audit", "/admin/performance", "/admin/settings/backup"],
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

test("U1: the theme choice is saved in the account and follows to another device", async ({ browser }) => {
  const first = await device(browser, "technician");
  const html = first.page.locator("html");
  const startDark = ((await html.getAttribute("class")) ?? "").includes("dark");
  const toggle = first.page.getByRole("button", { name: startDark ? "التبديل للوضع الفاتح" : "التبديل للوضع الداكن" });
  await toggle.click();
  await expect(first.page.getByRole("button", { name: startDark ? "التبديل للوضع الداكن" : "التبديل للوضع الفاتح" })).toBeVisible();
  await first.page.waitForLoadState("networkidle");
  await first.page.waitForTimeout(500);
  await first.context.close();

  const second = await device(browser, "technician");
  await second.page.waitForURL(/\/technician$/);
  if (startDark) await expect(second.page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
  else await expect(second.page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
  await second.page.reload();
  if (startDark) await expect(second.page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/);
  else await expect(second.page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/);
  // Back to how it was.
  await second.page.getByRole("button", { name: /التبديل للوضع/ }).click();
  await second.page.waitForTimeout(500);
  await second.context.close();
});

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
