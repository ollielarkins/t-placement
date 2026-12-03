import { describe, expect, it } from "vitest";
import { isSessionCookie, isSignedOutSession } from "@/lib/supabase/cookies";

describe("the session cookie", () => {
  it("is recognised whole or in numbered parts", () => {
    expect(isSessionCookie("tp-session")).toBe(true);
    expect(isSessionCookie("tp-session.0")).toBe(true);
    expect(isSessionCookie("tp-session.1")).toBe(true);
  });

  it("is not confused with other cookies", () => {
    expect(isSessionCookie("tp-signed-out")).toBe(false);
    expect(isSessionCookie("tp-sessions")).toBe(false);
    expect(isSessionCookie("other")).toBe(false);
  });
});

describe("a session that was signed out", () => {
  const session = "5f0c1d2e-0000-4000-8000-000000000001";

  it("is refused when its id is the one noted at sign-out", () => {
    expect(isSignedOutSession({ session_id: session }, session)).toBe(true);
  });

  it("does not affect a different (newer) session", () => {
    expect(isSignedOutSession({ session_id: "5f0c1d2e-0000-4000-8000-000000000002" }, session)).toBe(false);
  });

  it("is not triggered when nothing was noted, or the token has no session id", () => {
    expect(isSignedOutSession({ session_id: session }, undefined)).toBe(false);
    expect(isSignedOutSession({}, session)).toBe(false);
    expect(isSignedOutSession({ session_id: "" }, "")).toBe(false);
    expect(isSignedOutSession(null, undefined)).toBe(false);
    expect(isSignedOutSession({ session_id: 42 }, "42")).toBe(false);
  });
});
