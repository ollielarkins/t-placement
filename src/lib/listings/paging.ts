// Long lists are shown a page at a time. The page number lives in the address (?page=2),
// so it works without JavaScript and can be bookmarked.

export const PAGE_SIZE = 25;

export type Paging = {
  // The page being shown, counting from 1.
  page: number;
  // How many pages there are (at least 1, so "page 1 of 1" still reads properly).
  pages: number;
  // The first and last rows to fetch, counting from 0, as Supabase's .range() wants them.
  from: number;
  to: number;
  total: number;
};

// Works out which rows to show. A page number that is missing, not a number or past the
// end is moved to the nearest real page rather than treated as an error.
export function pageOf(param: string | string[] | undefined, total: number, size: number = PAGE_SIZE): Paging {
  const pages = Math.max(1, Math.ceil(total / size));
  const asked = typeof param === "string" && /^\d{1,6}$/.test(param) ? Number(param) : 1;
  const page = Math.min(Math.max(asked, 1), pages);
  const from = (page - 1) * size;
  return { page, pages, from, to: from + size - 1, total };
}
