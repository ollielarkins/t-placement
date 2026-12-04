// The Content-Security-Policy for our own pages. src/proxy.ts sends it with every page,
// with a new one-time code (nonce) each time, so that only our own scripts and styles run.
// Uploaded files get a different one: see DOWNLOAD_CONTENT_SECURITY_POLICY.

type Site = {
  // The development server needs two things the built site must never allow.
  development: boolean;
  // Whether the site's own address is https.
  https: boolean;
};

export function contentSecurityPolicy(nonce: string, site: Site): string {
  return [
    "default-src 'self'",
    // 'unsafe-eval' is only for the development server's live reload.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${site.development ? " 'unsafe-eval'" : ""}`,
    site.development ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only a site served over https asks the browser to upgrade plain-http requests. On a
    // plain-http address (a build run on localhost, the browser tests) it is no help and it
    // does harm: the browser leaves requests to localhost alone but upgrades the address a
    // background request is redirected to, which then fails. Every move between pages that
    // ends in a redirect, to sign-in for one, would fall back to a full page load there and
    // nowhere else, so the tests would never follow the path the live site takes.
    ...(site.https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
