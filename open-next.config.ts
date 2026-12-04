import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Builds the Next.js app into a Cloudflare Worker (npm run cf:build).
// Nothing is cached between requests: every page is per-user and rendered on demand.
export default defineCloudflareConfig();
