import { defineConfig, devices } from "@playwright/test";

// E2E tests (TESTING_PLAN §1, §3): every role in a real browser, desktop, tablet and mobile.
// Locally they run against the dev server on :3000 and the local Supabase stack (.env.local);
// in CI against `next start`. Test accounts are created fresh for each run (global-setup).
try {
  process.loadEnvFile(".env.local");
} catch {
  // CI passes the variables directly.
}

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
// CI uses Playwright's own Chromium. On a Windows machine the tests use the Edge already installed
// (same engine), so no browser download is needed. E2E_CHANNEL overrides both.
const channel = process.env.E2E_CHANNEL || (process.platform === "win32" && !process.env.CI ? "msedge" : undefined);

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL,
    // The local server trial (deploy/) uses a self-signed certificate.
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === "1",
    locale: "ar-EG",
    timezoneId: "Africa/Cairo",
    channel,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } }, testIgnore: /responsive/ },
    { name: "responsive", use: { ...devices["Desktop Chrome"] }, testMatch: /responsive/ },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: process.env.CI ? "npm run start" : "npm run dev",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
