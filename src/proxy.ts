import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DOWNLOAD_CONTENT_SECURITY_POLICY, MAX_FORM_POST_BYTES } from "@/lib/documents/files";
import { siteOrigin, supabaseKey, supabaseUrl } from "@/lib/env";
import { isSessionCookie, isSignedOutSession, sessionCookieOptions, SIGNED_OUT_COOKIE } from "@/lib/supabase/cookies";

// Runs before every page, form post and API call. It does four things:
//
// 1. Refuses form posts that do not come from our own pages.
// 2. Keeps the session fresh on page loads, so the page that renders next can trust it.
// 3. Sends signed-out people to the sign-in page for the private parts of the site
//    (a first, quick check: every page and action checks again for itself).
// 4. Adds the security headers, including a Content-Security-Policy with a one-time code
//    (nonce) so that only our own scripts and styles run.

// Paths that need a signed-in person.
const PRIVATE_PREFIXES = [
  "/employer",
  "/admin",
  "/account",
  "/welcome",
  "/get-started",
  "/invite",
  "/notifications",
  "/files",
  "/coming-soon",
];

// Pages that only make sense when signed out.
const SIGNED_OUT_ONLY = ["/sign-in", "/sign-up", "/forgot-password"];

const READ_METHODS = new Set(["GET", "HEAD"]);

const STATIC_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
};

function matches(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    // 'unsafe-eval' is only for the development server's live reload.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    dev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

// Uploaded documents are downloaded from /files/<id> (src/app/files/[id]/route.ts).
const DOWNLOAD_PATH = /^\/files\/[^/]+$/;

type PendingCookie = { name: string; value: string; options: CookieOptions };

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  // An uploaded file is untrusted, so a download gets a policy that allows nothing at all
  // instead of the one for our own pages. It has to be chosen here: a header set by the
  // proxy is kept, and the same header set later by the route is dropped.
  const csp = DOWNLOAD_PATH.test(pathname) ? DOWNLOAD_CONTENT_SECURITY_POLICY : contentSecurityPolicy(nonce);
  const pendingCookies: PendingCookie[] = [];
  const extraHeaders: Record<string, string> = {};

  const finish = (response: NextResponse) => {
    for (const [key, value] of Object.entries(STATIC_HEADERS)) response.headers.set(key, value);
    for (const [key, value] of Object.entries(extraHeaders)) response.headers.set(key, value);
    response.headers.set("Content-Security-Policy", csp);
    for (const cookie of pendingCookies) response.cookies.set(cookie.name, cookie.value, cookie.options);
    return response;
  };

  const redirectTo = (path: string) => finish(NextResponse.redirect(new URL(path, request.url), 303));

  // 1. Form posts must come from our own pages. Browsers always send Origin on a POST, so a
  //    different origin means another website is trying to act as the signed-in person.
  if (!READ_METHODS.has(request.method) && request.method !== "OPTIONS") {
    const origin = request.headers.get("origin");
    const crossSite = request.headers.get("sec-fetch-site") === "cross-site";
    if (crossSite || (origin !== null && origin !== siteOrigin())) {
      return finish(new NextResponse("This request did not come from T-Placement.", { status: 403 }));
    }
  }

  //    A form post too big for a Server Action to read. Next.js would answer it with a bare
  //    "Internal Server Error", as if the site had broken. The only posts this big are file
  //    uploads, so send the person back to the page they were on with ?problem=too-big,
  //    and the page says the file was too big. Nothing of the body is read. The address is
  //    built from the one that was asked for, so it can only ever be on this site.
  if (request.method === "POST" && Number(request.headers.get("content-length")) > MAX_FORM_POST_BYTES) {
    const samePage = request.nextUrl.clone();
    samePage.search = "?problem=too-big";
    return finish(NextResponse.redirect(samePage, 303));
  }

  // The page that renders next reads these request headers. Next.js takes the nonce from
  // the Content-Security-Policy request header and puts it on every script it emits.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  // 2. Refresh the session, on page loads only.
  //
  //    Form posts and the /auth pages change the session themselves (sign in, sign out,
  //    email links). If the proxy also wrote the session cookie on those requests the
  //    browser could keep the wrong one, so here it stays out of the way.
  let signedIn = false;
  const refreshHere = READ_METHODS.has(request.method) && !matches(pathname, ["/auth"]);
  if (refreshHere) {
    let cookiesChanged = false;
    const supabase = createServerClient(supabaseUrl(), supabaseKey(), {
      cookieOptions: sessionCookieOptions(),
      cookies: {
        encode: "tokens-only",
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value, options } of cookiesToSet) {
            if (value === "") request.cookies.delete(name);
            else request.cookies.set(name, value);
            pendingCookies.push({ name, value, options });
          }
          cookiesChanged = true;
          // The library asks for responses that set the session cookie not to be cached.
          Object.assign(extraHeaders, headers);
        },
      },
    });
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);

    // A session that was signed out can have its cookie put back by a page that was still
    // loading at that moment. Refuse it and remove the cookie again
    // (see src/lib/supabase/cookies.ts).
    if (signedIn && isSignedOutSession(data?.claims, request.cookies.get(SIGNED_OUT_COOKIE)?.value)) {
      signedIn = false;
      for (const { name } of request.cookies.getAll().filter((cookie) => isSessionCookie(cookie.name))) {
        request.cookies.delete(name);
        pendingCookies.push({ name, value: "", options: { ...sessionCookieOptions(), maxAge: 0 } });
      }
      cookiesChanged = true;
    }
    if (cookiesChanged) requestHeaders.set("cookie", request.cookies.toString());
  }

  // 3. A first, quick check on who may see what.
  if (refreshHere && !signedIn && matches(pathname, PRIVATE_PREFIXES)) {
    return redirectTo(`/sign-in?next=${encodeURIComponent(pathname + search)}`);
  }
  if (refreshHere && signedIn && matches(pathname, SIGNED_OUT_ONLY)) {
    return redirectTo("/");
  }

  return finish(NextResponse.next({ request: { headers: requestHeaders } }));
}

export const config = {
  matcher: [
    // Everything except static files. Form posts and in-app navigation go to page paths,
    // so they all pass through here.
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)",
  ],
};
