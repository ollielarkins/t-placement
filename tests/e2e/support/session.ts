import type { BrowserContext } from "@playwright/test";

// The session cookie holds the access token, the refresh token and when the access token
// runs out. Tests cannot wait an hour for it to run out, so this marks it as already
// expired. The next request then has to refresh it, exactly as it would after an hour.
export async function expireAccessToken(context: BrowserContext): Promise<{ refreshToken: string }> {
  const cookie = (await context.cookies()).find((candidate) => candidate.name === "tp-session");
  if (!cookie) throw new Error("There is no session cookie to expire");
  const session = JSON.parse(Buffer.from(cookie.value.replace(/^base64-/, ""), "base64url").toString("utf8"));
  session.expires_at = Math.floor(Date.now() / 1000) - 60;
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  await context.addCookies([{ ...cookie, value }]);
  return { refreshToken: session.refresh_token };
}

export async function currentRefreshToken(context: BrowserContext): Promise<string | null> {
  const cookie = (await context.cookies()).find((candidate) => candidate.name === "tp-session");
  if (!cookie) return null;
  return JSON.parse(Buffer.from(cookie.value.replace(/^base64-/, ""), "base64url").toString("utf8")).refresh_token;
}
