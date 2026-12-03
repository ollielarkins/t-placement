import type { CookieOptionsWithName } from "@supabase/ssr";
import { siteOrigin } from "@/lib/env";

// The session lives in one cookie that JavaScript in the page cannot read. There is no
// Supabase client in the browser, so nothing there needs it.
export function sessionCookieOptions(): CookieOptionsWithName {
  return {
    name: "tp-session",
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: siteOrigin().startsWith("https://"),
  };
}
