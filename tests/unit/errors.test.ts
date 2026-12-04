import { afterEach, describe, expect, it, vi } from "vitest";
import { authMessage, DataError, GENERIC_ERROR, rowOf, rowsOf, userMessage } from "@/lib/errors";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("wording a database error", () => {
  it("shows the message of a rule the database enforces on purpose", () => {
    expect(userMessage({ code: "P0001", message: "Give a reason." })).toBe("Give a reason.");
  });

  it("shows our own not-allowed messages", () => {
    expect(userMessage({ code: "42501", message: "Only an organisation admin can invite people." })).toBe(
      "Only an organisation admin can invite people.",
    );
  });

  it.each([
    "permission denied for table students",
    "permission denied for function admin_set_organisation_status",
    'new row violates row-level security policy for table "listings"',
  ])("hides Postgres's own wording: %s", (message) => {
    expect(userMessage({ code: "42501", message })).toBe("You do not have permission to do that.");
  });

  it("hides anything unexpected, and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(userMessage({ code: "23505", message: 'duplicate key value violates unique constraint "x"' })).toBe(GENERIC_ERROR);
    expect(userMessage({ code: "PGRST202", message: "Could not find the function" }, "Could not save.")).toBe("Could not save.");
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("falls back when there is no error to describe", () => {
    expect(userMessage(null)).toBe(GENERIC_ERROR);
    expect(userMessage(undefined, "Could not save.")).toBe("Could not save.");
  });

  it("does not show a rule error that has no message", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(userMessage({ code: "P0001", message: "  " })).toBe(GENERIC_ERROR);
  });
});

describe("unwrapping a read", () => {
  it("returns the rows", () => {
    expect(rowsOf({ data: [{ id: 1 }], error: null }, "listings")).toEqual([{ id: 1 }]);
  });

  it("treats no data as an empty list or as nothing", () => {
    expect(rowsOf({ data: null, error: null }, "listings")).toEqual([]);
    expect(rowOf({ data: null, error: null }, "listing")).toBeNull();
  });

  it("returns one row", () => {
    expect(rowOf({ data: { id: 1 }, error: null }, "listing")).toEqual({ id: 1 });
  });

  it("throws on a real error, naming what was being read", () => {
    const failed = { data: null, error: { code: "42P01", message: 'relation "nope" does not exist' } };
    expect(() => rowsOf(failed, "Reading listings")).toThrowError(DataError);
    expect(() => rowOf(failed, "Reading a listing")).toThrowError(/Reading a listing: 42P01/);
  });
});

describe("wording a sign-in error", () => {
  it("does not say whether the address or the password was wrong", () => {
    const wrong = authMessage({ code: "invalid_credentials" });
    expect(wrong).toBe("The email address or password is not right.");
    expect(authMessage({ code: "email_not_confirmed" })).toBe(wrong);
  });

  it.each([
    ["over_email_send_rate_limit", "Too many tries. Wait a minute, then try again."],
    ["over_request_rate_limit", "Too many tries. Wait a minute, then try again."],
    ["weak_password", "Choose a longer password: at least 10 characters."],
    ["same_password", "Choose a password you have not used here before."],
    ["current_password_invalid", "Your current password is not right."],
    ["otp_expired", "This link has expired or has already been used."],
  ])("%s", (code, message) => {
    expect(authMessage({ code })).toBe(message);
  });

  it("hides anything unexpected, and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(authMessage({ code: "unexpected_failure", status: 500 })).toBe(GENERIC_ERROR);
    expect(authMessage({}, "Could not sign you in.")).toBe("Could not sign you in.");
    expect(log).toHaveBeenCalledTimes(2);
  });
});
