import type { CookieOptionsWithName } from "@supabase/ssr";
import { siteOrigin } from "@/lib/env";

export const SESSION_COOKIE = "tp-session";

// The session lives in one cookie that JavaScript in the page cannot read. There is no
// Supabase client in the browser, so nothing there needs it.
export function sessionCookieOptions(): CookieOptionsWithName {
  return {
    name: SESSION_COOKIE,
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: siteOrigin().startsWith("https://"),
  };
}

// True for the session cookie and its numbered parts (a long value is split across
// tp-session.0, tp-session.1 and so on).
export function isSessionCookie(name: string): boolean {
  return name === SESSION_COOKIE || name.startsWith(`${SESSION_COOKIE}.`);
}

// Remembering which session was signed out.
//
// Signing out removes the session cookie. But a page that was still loading when "Sign out"
// was pressed may have refreshed the session, and if its answer reaches the browser last it
// puts a working cookie back. The sign-in token inside stays valid for up to an hour, so
// the person would look signed out and not be. On a shared computer that matters.
//
// So signing out also notes the id of the session that ended. A session cookie with that id
// is refused and removed wherever sessions are read (src/proxy.ts and getSessionUser).
// A later sign-in is a new session with a new id, so it is not affected.
export const SIGNED_OUT_COOKIE = "tp-signed-out";

export function signedOutCookieOptions() {
  return {
    path: "/",
    sameSite: "lax" as const,
    httpOnly: true,
    secure: siteOrigin().startsWith("https://"),
    // Longer than any sign-in token lasts.
    maxAge: 60 * 60 * 24,
  };
}

export function isSignedOutSession(claims: { session_id?: unknown } | null | undefined, marker: string | undefined): boolean {
  return typeof claims?.session_id === "string" && claims.session_id !== "" && claims.session_id === marker;
}
