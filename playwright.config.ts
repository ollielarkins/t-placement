import { defineConfig, devices } from "@playwright/test";

// Browser tests. They drive the built app (`npm run build` first) against the local
// Supabase stack (`npx supabase start`), reading the emails it sends from its mail catcher.
// SITE_URL in .env.local must match the address below (`npm run env:local` writes it).
// playwright.cloudflare.config.ts runs the same tests against the Cloudflare build.
// E2E_PORT moves the site to another port, for running two copies of the repo side by side
// (SITE_URL in that copy's .env.local must use the same port: `SITE_PORT=3001 npm run env:local`).
const port = Number(process.env.E2E_PORT ?? 3000);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 45_000,
  use: {
    baseURL,
    trace: process.env.CI ? "on-first-retry" : "off",
    locale: "en-GB",
    timezoneId: "Europe/London",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /\.nojs\.spec\.ts$/ },
    // The same site with JavaScript switched off: forms must still work.
    {
      name: "no-javascript",
      use: { ...devices["Desktop Chrome"], javaScriptEnabled: false },
      testMatch: /\.nojs\.spec\.ts$/,
    },
  ],
  webServer: {
    command: `npm run start -- --port ${port}`,
    url: `${baseURL}/sign-in`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
