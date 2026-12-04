// Long lists are shown a page at a time, with the page number in the address (?page=2).

// The page asked for in the address. Anything that is not a whole number from 1 up is page 1.
export function pageNumber(value: string | string[] | undefined): number {
  if (typeof value !== "string" || !/^\d{1,6}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

// The rows of a page, counted from 0 as the database counts them: page 2 of 25 is 25 to 49.
export function pageRange(page: number, perPage: number): { from: number; to: number } {
  const from = (page - 1) * perPage;
  return { from, to: from + perPage - 1 };
}

export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / perPage));
}

// "Showing 26 to 50 of 61 employers", or how many there are when they fit on one page.
export function showingText(page: number, perPage: number, total: number, one: string, many: string): string {
  if (total === 0) return `No ${many}`;
  if (total <= perPage && page === 1) return total === 1 ? `1 ${one}` : `${total} ${many}`;
  const { from } = pageRange(page, perPage);
  if (from >= total) return `There is no page ${page}. There are ${total} ${total === 1 ? one : many}.`;
  return `Showing ${from + 1} to ${Math.min(total, from + perPage)} of ${total} ${many}`;
}
