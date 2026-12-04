import { describe, expect, it } from "vitest";
import { countByStatus, groupsOf, IDS_AT_ONCE, instantOf, newestFirst, newestPage, totalOf } from "@/lib/applications/merge";

describe("asking for rows a group of ids at a time", () => {
  it("keeps the ids in order, in groups no bigger than asked", () => {
    expect(groupsOf(["a", "b", "c", "d", "e"], 2)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("makes one group when everything fits, and none when there is nothing", () => {
    expect(groupsOf(["a", "b"], 2)).toEqual([["a", "b"]]);
    expect(groupsOf([], 2)).toEqual([]);
  });

  it("puts a hundred ids in a question unless told otherwise", () => {
    const ids = Array.from({ length: 2 * IDS_AT_ONCE + 1 }, (_, index) => `id-${index}`);
    expect(groupsOf(ids).map((group) => group.length)).toEqual([100, 100, 1]);
    // A hundred ids, with the commas between them, are well inside what an address can hold.
    expect(Array.from({ length: IDS_AT_ONCE }, () => "3f0c2b1e-8a4d-4c7b-9e2a-5d6f7a8b9c0d").join(",").length).toBeLessThan(4000);
  });

  it("never goes round for ever on a size that makes no sense", () => {
    expect(groupsOf(["a", "b"], 0)).toEqual([["a"], ["b"]]);
    expect(groupsOf(["a", "b"], -3)).toEqual([["a"], ["b"]]);
  });
});

describe("a moment as the database writes it", () => {
  it("is read to the microsecond", () => {
    expect(instantOf("2026-12-04T01:09:48.375207+00:00")).toEqual([Date.UTC(2026, 11, 4, 1, 9, 48, 375), 207]);
  });

  it("is read the same with the noughts at the end left off, or with no fraction at all", () => {
    expect(instantOf("2026-12-04T01:09:48.3752+00:00")).toEqual([Date.UTC(2026, 11, 4, 1, 9, 48, 375), 200]);
    expect(instantOf("2026-12-04T01:09:48.5+00:00")).toEqual([Date.UTC(2026, 11, 4, 1, 9, 48, 500), 0]);
    expect(instantOf("2026-12-04T01:09:48+00:00")).toEqual([Date.UTC(2026, 11, 4, 1, 9, 48, 0), 0]);
  });

  it("gives the very start of time for something that is not a moment", () => {
    expect(instantOf("not a date")).toEqual([0, 0]);
  });
});

describe("one page of the newest rows", () => {
  const row = (id: string, second: number, fraction = "000000") => ({
    id,
    created_at: `2026-12-03T10:00:${String(second).padStart(2, "0")}.${fraction}+00:00`,
  });
  const ids = (rows: { id: string }[]) => rows.map((each) => each.id);

  it("orders rows newest first, to the microsecond, then by id", () => {
    const rows = [row("c", 5), row("a", 9), row("b", 5), row("e", 5, "000002"), row("d", 5, "000001")];
    expect(ids([...rows].sort(newestFirst))).toEqual(["a", "e", "d", "b", "c"]);
  });

  it("cuts each page out of the rows, whatever order they were read in", () => {
    // As read: in id order, group of listings by group of listings.
    const rows = [row("a1", 50), row("a2", 30), row("a3", 10), row("b1", 40), row("b2", 20)];
    expect(ids(newestPage(rows, 0, 1))).toEqual(["a1", "b1"]);
    expect(ids(newestPage(rows, 2, 3))).toEqual(["a2", "b2"]);
    expect(ids(newestPage(rows, 4, 5))).toEqual(["a3"]);
    expect(ids(newestPage(rows, 6, 7))).toEqual([]);
  });

  it("leaves the rows it was given as they were", () => {
    const rows = [row("a", 10), row("b", 30)];
    newestPage(rows, 0, 24);
    expect(ids(rows)).toEqual(["a", "b"]);
  });

  it("has nothing to show when there are no rows", () => {
    expect(newestPage([], 0, 24)).toEqual([]);
  });

  it("shows every row once across the pages", () => {
    // Rows made at the same moments, three at a time, as bulk actions would leave them.
    const rows = [0, 1, 2].flatMap((list) => Array.from({ length: 7 }, (_, index) => row(`${list}-${index}`, 59 - index)));
    const pages = [0, 5, 10, 15, 20].flatMap((from) => ids(newestPage(rows, from, from + 4)));
    expect(pages).toHaveLength(21);
    expect(new Set(pages).size).toBe(21);
    expect(pages.slice(0, 3)).toEqual(["0-0", "1-0", "2-0"]);
  });
});

describe("counting applications by status", () => {
  const withStatus = (...statuses: Parameters<typeof countByStatus>[0][number]["status"][]) => statuses.map((status) => ({ status }));

  it("counts every status, with nought for the ones nobody is in", () => {
    expect(countByStatus(withStatus("applied", "offered", "applied", "withdrawn", "applied"))).toEqual({
      applied: 3,
      shortlisted: 0,
      offered: 1,
      accepted: 0,
      rejected: 0,
      withdrawn: 1,
    });
  });

  it("gives noughts when there are no applications", () => {
    expect(countByStatus([])).toEqual({ applied: 0, shortlisted: 0, offered: 0, accepted: 0, rejected: 0, withdrawn: 0 });
  });

  it("adds up to the number of applications", () => {
    const rows = withStatus("applied", "shortlisted", "offered", "accepted", "rejected", "withdrawn", "rejected");
    expect(Object.values(countByStatus(rows)).reduce((sum, count) => sum + count, 0)).toBe(rows.length);
  });

  it("leaves out a status it has not heard of, without upsetting the rest", () => {
    // The database could gain a status before this code knows of it.
    const rows = [...withStatus("applied"), { status: "on_hold" } as unknown as { status: "applied" }];
    expect(countByStatus(rows)).toEqual({ applied: 1, shortlisted: 0, offered: 0, accepted: 0, rejected: 0, withdrawn: 0 });
  });
});

describe("adding up counts the database made listing by listing", () => {
  it("adds the counts up", () => {
    expect(totalOf([[{ count: 2 }], [{ count: 3 }], [{ count: 0 }]])).toBe(5);
  });

  it("is nought for an organisation with no listings", () => {
    expect(totalOf([])).toBe(0);
  });

  it("counts a missing count as nought", () => {
    expect(totalOf([[{ count: 4 }], null, undefined, []])).toBe(4);
  });
});
