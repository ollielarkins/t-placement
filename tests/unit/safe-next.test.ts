import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

describe("where to go after signing in", () => {
  it.each(["/employer", "/employer/listings?status=live", "/account#password", "/"])("accepts our own path %j", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example/",
    "//evil.example/steal",
    "/\\evil.example",
    "\\\\evil.example",
    "employer",
    "javascript:alert(1)",
    "/employer\nSet-Cookie: x=1",
    "/employer\u0000",
    "",
  ])("refuses %j", (path) => {
    expect(safeNextPath(path)).toBeNull();
  });

  it("refuses anything that is not text, and absurdly long paths", () => {
    expect(safeNextPath(undefined)).toBeNull();
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(["/employer"])).toBeNull();
    expect(safeNextPath(`/${"a".repeat(600)}`)).toBeNull();
  });
});
