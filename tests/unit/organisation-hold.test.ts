import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isOnHold, ON_HOLD_DETAILS, ON_HOLD_LISTINGS, ON_HOLD_NAME } from "@/lib/organisations/hold";

const VERIFIED_ONCE = "2026-11-02T09:30:00+00:00";

describe("an organisation on hold", () => {
  it("is never a verified one", () => {
    for (const type of ["employer", "college", "dfe"] as const) {
      expect(isOnHold({ type, status: "verified", verified_at: VERIFIED_ONCE })).toBe(false);
    }
  });

  it("is a suspended employer", () => {
    expect(isOnHold({ type: "employer", status: "suspended", verified_at: VERIFIED_ONCE })).toBe(true);
    expect(isOnHold({ type: "employer", status: "suspended", verified_at: null })).toBe(true);
  });

  it("is an employer that was verified once and is now rejected or waiting", () => {
    expect(isOnHold({ type: "employer", status: "rejected", verified_at: VERIFIED_ONCE })).toBe(true);
    expect(isOnHold({ type: "employer", status: "pending", verified_at: VERIFIED_ONCE })).toBe(true);
  });

  it("is not an employer that has never been verified", () => {
    expect(isOnHold({ type: "employer", status: "pending", verified_at: null })).toBe(false);
    expect(isOnHold({ type: "employer", status: "rejected", verified_at: null })).toBe(false);
  });

  it("is a college or the DfE in any status but verified", () => {
    for (const type of ["college", "dfe"] as const) {
      for (const status of ["pending", "rejected", "suspended"] as const) {
        expect(isOnHold({ type, status, verified_at: null }), `${type} ${status}`).toBe(true);
      }
    }
  });
});

describe("what the pages say while on hold", () => {
  // The pages say it first, and the database refuses in the same words if a form gets there.
  const sql = readFileSync(
    fileURLToPath(new URL("../../supabase/migrations/20261204102100_nothing_new_from_an_organisation_on_hold.sql", import.meta.url)),
    "utf8",
  );

  it("is what the database says", () => {
    for (const words of [ON_HOLD_DETAILS, ON_HOLD_LISTINGS, ON_HOLD_NAME]) {
      expect(sql, words).toContain(words.replaceAll("'", "''"));
    }
  });
});
