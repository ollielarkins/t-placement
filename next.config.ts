import type { NextConfig } from "next";

// Headers that are the same on every response. src/proxy.ts sets these too (and the
// Content-Security-Policy, which carries a per-request nonce), because on Cloudflare the
// headers below are not added to redirects the proxy sends or to static files.
// Static files on Cloudflare get theirs from public/_headers.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Links and redirects are checked against the real routes when the app is type-checked.
  typedRoutes: true,
  experimental: {
    // forbidden() and unauthorized() from next/navigation, with app/forbidden.tsx.
    authInterrupts: true,
    // Document uploads go through Server Actions. The limits are on the whole request body,
    // so they sit a little above the 10 MB file limit that the upload code enforces.
    serverActions: { bodySizeLimit: "11mb" },
    proxyClientMaxBodySize: "12mb",
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
