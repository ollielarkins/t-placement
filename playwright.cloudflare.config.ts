import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The same browser tests, run against the Cloudflare Workers build instead of the Node.js
// one. This is the runtime the live site uses, and it can break when the Node.js build is
// fine. Run `npm run cf:build` first. SITE_URL in .dev.vars must match the address below
// (`npm run env:local` writes it).
const baseURL = "http://localhost:8787";

export default defineConfig({
  ...base,
  use: { ...base.use, baseURL },
  webServer: {
    command: "npx opennextjs-cloudflare preview --port 8787",
    url: `${baseURL}/sign-in`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
