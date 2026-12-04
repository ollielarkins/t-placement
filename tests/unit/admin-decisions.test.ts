import { describe, expect, it } from "vitest";
import { canDecide, DECISION_STATUS, decisionsFor, listingsWarning, statusFrom } from "@/lib/admin/decisions";
import { insuranceCheckSchema, reasonSchema, verifyConfirmSchema } from "@/lib/admin/forms";
import { checkDocumentHref, concernsHref, employerHref, queueHref } from "@/lib/admin/links";
import { pageCount, pageNumber, pageRange, showingText } from "@/lib/admin/paging";

const firstError = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.success ? null : (result.error?.issues[0]?.message ?? null);

describe("what can be decided about an employer", () => {
  it("offers verify or reject while it is waiting", () => {
    expect(decisionsFor("pending")).toEqual(["verify", "reject"]);
  });

  it("offers only suspend once it is verified", () => {
    expect(decisionsFor("verified")).toEqual(["suspend"]);
    expect(canDecide("verified", "reject")).toBe(false);
    expect(canDecide("verified", "verify")).toBe(false);
  });

  it("offers verify after a rejection or a suspension, and nothing else", () => {
    expect(decisionsFor("rejected")).toEqual(["verify"]);
    expect(decisionsFor("suspended")).toEqual(["verify"]);
    expect(canDecide("suspended", "suspend")).toBe(false);
    expect(canDecide("rejected", "reject")).toBe(false);
  });

  it("names the status each decision leads to", () => {
    expect(DECISION_STATUS).toEqual({ verify: "verified", reject: "rejected", suspend: "suspended" });
  });

  it("only takes a real status from a form or an address", () => {
    expect(statusFrom("pending")).toBe("pending");
    expect(statusFrom("suspended")).toBe("suspended");
    for (const value of ["", "Pending", "deleted", "verified ", null, undefined, 3, ["verified"]]) {
      expect(statusFrom(value)).toBeNull();
    }
  });
});

describe("the warning about live listings", () => {
  it("counts them in plain words", () => {
    expect(listingsWarning(0)).toBe("It has no live listings at the moment.");
    expect(listingsWarning(1)).toBe("Its 1 live listing will be paused, so students will no longer see it.");
    expect(listingsWarning(3)).toBe("Its 3 live listings will be paused, so students will no longer see them.");
  });
});

describe("the reason for rejecting or suspending", () => {
  it("is needed", () => {
    expect(firstError(reasonSchema.safeParse({ reason: "" }))).toBe("Give a reason");
    expect(firstError(reasonSchema.safeParse({}))).toBe("Give a reason");
    expect(firstError(reasonSchema.safeParse({ reason: "\u200b\ufeff" }))).toBe("Give a reason");
  });

  it("can be up to 1,000 characters, counting a line break as one", () => {
    expect(reasonSchema.parse({ reason: "a".repeat(1000) }).reason).toHaveLength(1000);
    expect(firstError(reasonSchema.safeParse({ reason: "a".repeat(1001) }))).toBe("Give a shorter reason, 1,000 characters or fewer");
    const withBreaks = `${"a".repeat(499)}\r\n${"b".repeat(500)}`;
    expect(reasonSchema.parse({ reason: withBreaks }).reason).toBe(`${"a".repeat(499)}\n${"b".repeat(500)}`);
  });
});

describe("the tick box on the verify form", () => {
  it("has to be ticked", () => {
    expect(verifyConfirmSchema.safeParse({ confirm: "on" }).success).toBe(true);
    for (const answers of [{}, { confirm: "" }, { confirm: "off" }, { confirm: "yes" }]) {
      expect(firstError(verifyConfirmSchema.safeParse(answers))).toBe("Tick the box to confirm you have checked this employer");
    }
  });
});

describe("the date an admin gives when checking insurance", () => {
  const schema = insuranceCheckSchema("2026-12-03");

  it("is needed", () => {
    expect(firstError(schema.safeParse({ expires_on: "" }))).toBe("Enter the date the insurance runs out, like 31/12/2027");
    expect(firstError(schema.safeParse({}))).toBe("Enter the date the insurance runs out, like 31/12/2027");
  });

  it("can be today, the last day the insurance counts, but not earlier", () => {
    expect(schema.parse({ expires_on: "2026-12-03" })).toEqual({ expires_on: "2026-12-03" });
    expect(schema.parse({ expires_on: "31/12/2027" })).toEqual({ expires_on: "2027-12-31" });
    expect(firstError(schema.safeParse({ expires_on: "2026-12-02" }))).toBe(
      "This date has passed. Insurance that has run out cannot be marked as checked.",
    );
  });
});

describe("pages of a long list", () => {
  it("reads the page number from the address, falling back to the first page", () => {
    expect(pageNumber("3")).toBe(3);
    expect(pageNumber("1")).toBe(1);
    for (const value of [undefined, "", "0", "-2", "2.5", "two", "1e3", "9999999", ["2", "3"], " 2"]) {
      expect(pageNumber(value)).toBe(1);
    }
  });

  it("works out which rows a page holds", () => {
    expect(pageRange(1, 25)).toEqual({ from: 0, to: 24 });
    expect(pageRange(3, 25)).toEqual({ from: 50, to: 74 });
  });

  it("counts the pages", () => {
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(25, 25)).toBe(1);
    expect(pageCount(26, 25)).toBe(2);
  });

  it("says what is on the page", () => {
    expect(showingText(1, 25, 0, "employer", "employers")).toBe("No employers");
    expect(showingText(1, 25, 1, "employer", "employers")).toBe("1 employer");
    expect(showingText(1, 25, 25, "employer", "employers")).toBe("25 employers");
    expect(showingText(1, 25, 61, "employer", "employers")).toBe("Showing 1 to 25 of 61 employers");
    expect(showingText(3, 25, 61, "employer", "employers")).toBe("Showing 51 to 61 of 61 employers");
    expect(showingText(4, 25, 61, "concern", "concerns")).toBe("There is no page 4. There are 61 concerns.");
  });
});

describe("the addresses of the admin pages", () => {
  const id = "0b0f6a3e-8b5e-4c1c-9d3a-2f6a1b7c9e10";

  it("keeps the first tab and the first page at the plain address", () => {
    expect(queueHref()).toBe("/admin");
    expect(queueHref("pending", 1)).toBe("/admin");
    expect(queueHref("verified")).toBe("/admin?status=verified");
    expect(queueHref("pending", 2)).toBe("/admin?page=2");
    expect(queueHref("rejected", 3)).toBe("/admin?status=rejected&page=3");
    expect(concernsHref()).toBe("/admin/concerns");
    expect(concernsHref(2)).toBe("/admin/concerns?page=2");
  });

  it("builds an employer's addresses from its id", () => {
    expect(employerHref(id)).toBe(`/admin/employers/${id}`);
    expect(employerHref(id, "employer-verified")).toBe(`/admin/employers/${id}?notice=employer-verified`);
    expect(checkDocumentHref(id, id)).toBe(`/admin/employers/${id}/documents/${id}/check`);
  });
});
