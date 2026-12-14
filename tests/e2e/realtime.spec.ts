import { device, expect, test } from "./fixtures";
import { service } from "./seed";

// A new notification reaches an open page at once over Realtime, without a reload (§13.1).
// The browser holds no session of its own: it gets the user's token from the server.
test("a new notification shows on the bell of an open page, without reloading", async ({ browser, state }) => {
  const { page, context } = await device(browser, "technician");
  await page.waitForURL(/\/technician$/);
  await page.waitForLoadState("networkidle");
  const bell = page.getByRole("button", { name: /^الإشعارات/ });
  const before = await bell.getAttribute("aria-label");
  const count = Number(before?.match(/(\d+) غير مقروء/)?.[1] ?? 0);
  // Give Realtime a moment to join the channel.
  await page.waitForTimeout(2000);

  const { error } = await service().from("notifications").insert({
    user_id: state.users.technician.id,
    type_code: "tech_ticket_updates",
    title: `إشعار فوري من الاختبار ${state.tag}`,
    link: "/technician",
  });
  expect(error).toBeNull();

  await expect(bell).toHaveAttribute("aria-label", `الإشعارات، ${count + 1} غير مقروء`);
  await bell.click();
  await expect(page.getByText(`إشعار فوري من الاختبار ${state.tag}`).first()).toBeVisible();
  await context.close();
});
