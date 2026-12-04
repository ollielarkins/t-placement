import { APPLICATION_STATUSES, type ApplicationStatus } from "./filters";

// Asking for rows by a list of ids, and counting and ordering what comes back. Nothing here
// reads the database, so all of it is unit-tested.

// As many ids as go into one question. They travel in the address of the request, and an
// address has a length limit: a hundred ids come to under four thousand characters.
export const IDS_AT_ONCE = 100;

// The items in groups of at most `size`, in the order given.
export function groupsOf<Item>(items: readonly Item[], size: number = IDS_AT_ONCE): Item[][] {
  const step = Math.max(1, Math.floor(size));
  const groups: Item[][] = [];
  for (let start = 0; start < items.length; start += step) groups.push(items.slice(start, start + step));
  return groups;
}

// A moment as the database writes it ("2026-12-04T01:09:48.375207+00:00"), as two numbers
// that sort the way the database sorts: whole milliseconds, then the microseconds left over.
// JavaScript's own dates stop at the millisecond, and two rows can be closer than that.
export function instantOf(moment: string): readonly [milliseconds: number, microseconds: number] {
  const milliseconds = Date.parse(moment);
  const fraction = /\.(\d+)/.exec(moment)?.[1] ?? "";
  const microseconds = Number(fraction.padEnd(6, "0").slice(3, 6));
  return [Number.isNaN(milliseconds) ? 0 : milliseconds, microseconds];
}

type Dated = { id: string; created_at: string };

// Newest first, and rows made at the same moment in id order.
export function newestFirst(a: Dated, b: Dated): number {
  const [aMs, aMicro] = instantOf(a.created_at);
  const [bMs, bMicro] = instantOf(b.created_at);
  return bMs - aMs || bMicro - aMicro || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// One page of the rows, newest first: rows `from` to `to`, counting from nought. The rows
// can be given in any order, and are left as they were.
export function newestPage<Row extends Dated>(rows: readonly Row[], from: number, to: number): Row[] {
  return [...rows].sort(newestFirst).slice(Math.max(0, from), to + 1);
}

// How many of the rows are in each status.
export function countByStatus(rows: readonly { status: ApplicationStatus }[]): Record<ApplicationStatus, number> {
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((status) => [status, 0])) as Record<ApplicationStatus, number>;
  for (const row of rows) {
    // A status this code has not heard of is not counted under any tab.
    if (Object.hasOwn(counts, row.status)) counts[row.status] += 1;
  }
  return counts;
}

// A count asked for alongside a row comes back as [{ count: 3 }]. This adds several up.
export function totalOf(counts: readonly ({ count: number }[] | null | undefined)[]): number {
  return counts.reduce((total, counted) => total + (counted?.[0]?.count ?? 0), 0);
}
