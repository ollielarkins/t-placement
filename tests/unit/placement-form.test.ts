import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { REPORT_CATEGORIES } from "@/lib/labels";
import { everyRow, untilEmpty } from "@/lib/placements/every-row";
import {
  CONCERN_CATEGORIES,
  CONCERN_MAX,
  concernChoices,
  concernSchema,
  CONFIRM_AT_ONCE,
  endEarlySchema,
  HOURS_FIELD,
  parseShownHours,
  pauseSchema,
  QUERY_NOTE_MAX,
  queryHoursSchema,
  REASON_MAX,
  REPORTS_AT_ONCE,
  SAME_REPORT_MINUTES,
  sameHours,
  shownHoursField,
} from "@/lib/placements/form";

// The first problem a schema finds with these answers, or null when it finds none.
function problem(schema: z.ZodType, answers: Record<string, string>): string | null {
  const result = schema.safeParse(answers);
  return result.success ? null : (result.error.issues[0]?.message ?? "");
}

describe("the reason for pausing a placement or ending it early", () => {
  it("is needed", () => {
    expect(problem(pauseSchema, {})).toBe("Say why you are pausing the placement");
    expect(problem(pauseSchema, { reason: "" })).toBe("Say why you are pausing the placement");
    expect(problem(endEarlySchema, {})).toBe("Say why the placement is ending");
    expect(problem(endEarlySchema, { reason: "" })).toBe("Say why the placement is ending");
  });

  it("is needed when what was written shows as nothing", () => {
    const invisible = "\u200b\u00a0\u3164";
    expect(problem(pauseSchema, { reason: invisible })).toBe("Say why you are pausing the placement");
    expect(problem(endEarlySchema, { reason: invisible })).toBe("Say why the placement is ending");
    expect(problem(queryHoursSchema, { note: invisible })).toBe("Say what needs checking");
    expect(problem(concernSchema, { category: "conduct", body: invisible })).toBe("Say what happened");
  });

  it("can be up to 1,000 characters, counting a line break as one", () => {
    expect(REASON_MAX).toBe(1000);
    expect(problem(pauseSchema, { reason: "x".repeat(1000) })).toBeNull();
    expect(problem(pauseSchema, { reason: "x".repeat(1001) })).toBe("Write a shorter reason, 1,000 characters or fewer");
    expect(problem(endEarlySchema, { reason: `${"x".repeat(499)}\r\n${"y".repeat(500)}` })).toBeNull();
    expect(problem(endEarlySchema, { reason: "x".repeat(1001) })).toBe("Write a shorter reason, 1,000 characters or fewer");
  });

  it("is stored with plain line breaks", () => {
    expect(pauseSchema.parse({ reason: "The workshop is closed.\r\nBack on Monday." })).toEqual({
      reason: "The workshop is closed.\nBack on Monday.",
    });
  });

  it("counts an emoji as one character, as the database does", () => {
    expect(problem(pauseSchema, { reason: "🙂".repeat(1000) })).toBeNull();
    expect(problem(pauseSchema, { reason: "🙂".repeat(1001) })).toBe("Write a shorter reason, 1,000 characters or fewer");
  });
});

describe("the note asking a student to check a day's hours", () => {
  it("is needed and fits in 1,000 characters", () => {
    expect(QUERY_NOTE_MAX).toBe(1000);
    expect(problem(queryHoursSchema, {})).toBe("Say what needs checking");
    expect(problem(queryHoursSchema, { note: "" })).toBe("Say what needs checking");
    expect(problem(queryHoursSchema, { note: "Was this a half day?" })).toBeNull();
    expect(problem(queryHoursSchema, { note: "x".repeat(1001) })).toBe("Write a shorter note, 1,000 characters or fewer");
  });
});

describe("a report of a concern", () => {
  it("offers every kind of concern except a problem with a listing", () => {
    expect(CONCERN_CATEGORIES).toEqual(["safeguarding", "conduct", "health_and_safety", "other"]);
    expect(concernChoices).toEqual([
      ["safeguarding", REPORT_CATEGORIES.safeguarding],
      ["conduct", REPORT_CATEGORIES.conduct],
      ["health_and_safety", REPORT_CATEGORIES.health_and_safety],
      ["other", REPORT_CATEGORIES.other],
    ]);
  });

  it("needs a kind to be chosen: none is chosen for the person", () => {
    expect(problem(concernSchema, { body: "Something happened." })).toBe("Choose what kind of concern it is");
    expect(problem(concernSchema, { category: "", body: "Something happened." })).toBe("Choose what kind of concern it is");
  });

  it("refuses a kind that is not offered here", () => {
    expect(problem(concernSchema, { category: "listing", body: "Something happened." })).toBe("Choose what kind of concern it is");
    expect(problem(concernSchema, { category: "toString", body: "Something happened." })).toBe("Choose what kind of concern it is");
    expect(problem(concernSchema, { category: "Safeguarding", body: "Something happened." })).toBe("Choose what kind of concern it is");
  });

  it("needs to say what happened", () => {
    expect(problem(concernSchema, { category: "conduct" })).toBe("Say what happened");
    expect(problem(concernSchema, { category: "conduct", body: "" })).toBe("Say what happened");
  });

  it("reports both problems when nothing is filled in", () => {
    const result = concernSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => [issue.path[0], issue.message])).toEqual([
      ["category", "Choose what kind of concern it is"],
      ["body", "Say what happened"],
    ]);
  });

  it("takes up to 5,000 characters, as the database does", () => {
    expect(CONCERN_MAX).toBe(5000);
    expect(problem(concernSchema, { category: "other", body: "x".repeat(5000) })).toBeNull();
    expect(problem(concernSchema, { category: "other", body: `${"x".repeat(2499)}\r\n${"y".repeat(2500)}` })).toBeNull();
    expect(problem(concernSchema, { category: "other", body: "x".repeat(5001) })).toBe(
      "Write a shorter report, 5,000 characters or fewer",
    );
  });

  it("keeps the words exactly, with plain line breaks", () => {
    expect(concernSchema.parse({ category: "safeguarding", body: "First line.\r\n\r\nSecond <b>line</b> & more." })).toEqual({
      category: "safeguarding",
      body: "First line.\n\nSecond <b>line</b> & more.",
    });
  });

  it("only ever holds back a flood or a second press of the button", () => {
    expect(SAME_REPORT_MINUTES).toBe(10);
    // Far more than anyone would write by hand in ten minutes.
    expect(REPORTS_AT_ONCE).toBeGreaterThanOrEqual(20);
  });
});

describe("the hours a form says the page showed", () => {
  const first = "11111111-2222-4333-8444-555555555555";
  const second = "99999999-2222-4333-8444-555555555555";

  it("travel as the id and the hours of each day", () => {
    expect(HOURS_FIELD).toBe("entry");
    expect(shownHoursField({ id: first, hours: 7 })).toBe(`${first}:7`);
    expect(shownHoursField({ id: first, hours: 7.5 })).toBe(`${first}:7.5`);
    expect(shownHoursField({ id: first, hours: 6.25 })).toBe(`${first}:6.25`);
  });

  it("are read back as they were written", () => {
    expect(parseShownHours([`${first}:7`, `${second}:6.25`])).toEqual([
      { id: first, hours: 7 },
      { id: second, hours: 6.25 },
    ]);
    const all = [7, 7.5, 6.25, 12, 0.25].map((hours) => ({ id: first, hours }));
    for (const entry of all) expect(parseShownHours([shownHoursField(entry)])).toEqual([entry]);
  });

  it("count a day once however often it is sent", () => {
    expect(parseShownHours([`${first}:7`, `${first.toUpperCase()}:7`])).toEqual([{ id: first, hours: 7 }]);
  });

  it("are refused when anything about them is not as the page wrote it", () => {
    expect(parseShownHours([])).toBeNull();
    expect(parseShownHours([first])).toBeNull();
    expect(parseShownHours([`${first}:`])).toBeNull();
    expect(parseShownHours([`${first}:seven`])).toBeNull();
    expect(parseShownHours([`${first}:-7`])).toBeNull();
    expect(parseShownHours([`${first}:7.555`])).toBeNull();
    expect(parseShownHours([`${first}:700`])).toBeNull();
    expect(parseShownHours([`${first}:7:extra`])).toBeNull();
    expect(parseShownHours(["not-an-id:7"])).toBeNull();
    expect(parseShownHours(["1 or 1=1:7"])).toBeNull();
    expect(parseShownHours([`${first}:7`, 7])).toBeNull();
    expect(parseShownHours([`${first}:7`, null])).toBeNull();
  });

  it("are refused when there are more than the page ever lists at once", () => {
    const ids = Array.from({ length: CONFIRM_AT_ONCE + 1 }, (_, index) => `${String(index).padStart(8, "0")}-2222-4333-8444-555555555555`);
    expect(parseShownHours(ids.slice(0, CONFIRM_AT_ONCE).map((id) => `${id}:7`))).toHaveLength(CONFIRM_AT_ONCE);
    expect(parseShownHours(ids.map((id) => `${id}:7`))).toBeNull();
  });

  it("are compared with the stored hours to the hundredth", () => {
    expect(sameHours(7, 7)).toBe(true);
    expect(sameHours(7.5, 7.5)).toBe(true);
    expect(sameHours(0.1 + 0.2, 0.3)).toBe(true);
    expect(sameHours(7, 7.01)).toBe(false);
    expect(sameHours(7, 12)).toBe(false);
  });
});

describe("reading every row from an API that gives a limited number at a time", () => {
  type Row = { id: string };
  const rowsCalled = (...ids: string[]): Row[] => ids.map((id) => ({ id }));

  // Stands in for the database: rows in id order, at most `limit` after the id given.
  function source(all: Row[], limit: number) {
    const asked: (string | null)[] = [];
    const readAfter = async (lastId: string | null) => {
      asked.push(lastId);
      const rest = all.filter((row) => lastId === null || row.id > lastId);
      return { rows: rest.slice(0, limit), count: lastId === null ? all.length : null };
    };
    return { asked, readAfter };
  }

  it("asks once when everything fits in one answer", async () => {
    const { asked, readAfter } = source(rowsCalled("a", "b", "c"), 10);
    expect(await everyRow(readAfter)).toEqual(rowsCalled("a", "b", "c"));
    expect(asked).toEqual([null]);
  });

  it("carries on from the last id until every row has arrived", async () => {
    const { asked, readAfter } = source(rowsCalled("a", "b", "c", "d", "e"), 2);
    expect(await everyRow(readAfter)).toEqual(rowsCalled("a", "b", "c", "d", "e"));
    expect(asked).toEqual([null, "b", "d"]);
  });

  it("gives nothing for nothing", async () => {
    const { asked, readAfter } = source([], 2);
    expect(await everyRow(readAfter)).toEqual([]);
    expect(asked).toEqual([null]);
  });

  it("never reads a row twice when one is added part-way through", async () => {
    const all = rowsCalled("b", "d", "f");
    let calls = 0;
    const rows = await everyRow<Row>(async (lastId) => {
      calls += 1;
      // After the first answer a row arrives that sorts before the ones already read.
      if (calls === 2) all.unshift({ id: "a" });
      const rest = all.filter((row) => lastId === null || row.id > lastId);
      return { rows: rest.slice(0, 2), count: lastId === null ? all.length : null };
    });
    expect(rows).toEqual(rowsCalled("b", "d", "f"));
  });

  it("stops when rows have gone since they were counted", async () => {
    let calls = 0;
    const rows = await everyRow<Row>(async (lastId) => {
      calls += 1;
      return lastId === null ? { rows: rowsCalled("a", "b"), count: 5 } : { rows: [], count: null };
    });
    expect(rows).toEqual(rowsCalled("a", "b"));
    expect(calls).toBe(2);
  });

  it("trusts the rows when the database gives no count", async () => {
    const rows = await everyRow<Row>(async () => ({ rows: rowsCalled("a"), count: null }));
    expect(rows).toEqual(rowsCalled("a"));
  });
});

describe("reading every row without asking how many there are", () => {
  type Row = { id: string };
  const rowsCalled = (...ids: string[]): Row[] => ids.map((id) => ({ id }));

  // Stands in for the database: rows in id order, at most `limit` after the id given.
  function source(all: Row[], limit: number) {
    const asked: (string | null)[] = [];
    const readAfter = async (lastId: string | null) => {
      asked.push(lastId);
      return all.filter((row) => lastId === null || row.id > lastId).slice(0, limit);
    };
    return { asked, readAfter };
  }

  it("asks once more after the last row, to be sure it was the last", async () => {
    const { asked, readAfter } = source(rowsCalled("a", "b", "c"), 10);
    expect(await untilEmpty(readAfter)).toEqual(rowsCalled("a", "b", "c"));
    expect(asked).toEqual([null, "c"]);
  });

  it("carries on from the last id until an answer comes back empty", async () => {
    const { asked, readAfter } = source(rowsCalled("a", "b", "c", "d", "e"), 2);
    expect(await untilEmpty(readAfter)).toEqual(rowsCalled("a", "b", "c", "d", "e"));
    expect(asked).toEqual([null, "b", "d", "e"]);
  });

  it("reads everything even when the API hands back fewer rows than it was asked for", async () => {
    // The API may be set to give no more than two rows, whatever the request says.
    const { readAfter } = source(rowsCalled("a", "b", "c", "d"), 2);
    expect(await untilEmpty(readAfter)).toHaveLength(4);
  });

  it("gives nothing for nothing, after one request", async () => {
    const { asked, readAfter } = source([], 2);
    expect(await untilEmpty(readAfter)).toEqual([]);
    expect(asked).toEqual([null]);
  });

  it("never reads a row twice when one is added part-way through", async () => {
    const all = rowsCalled("b", "d", "f");
    let calls = 0;
    const rows = await untilEmpty<Row>(async (lastId) => {
      calls += 1;
      // After the first answer a row arrives that sorts before the ones already read.
      if (calls === 2) all.unshift({ id: "a" });
      return all.filter((row) => lastId === null || row.id > lastId).slice(0, 2);
    });
    expect(rows).toEqual(rowsCalled("b", "d", "f"));
  });
});
