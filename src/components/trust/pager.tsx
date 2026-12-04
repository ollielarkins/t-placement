import type { Route } from "next";
import Link from "next/link";
import { pageCount, showingText } from "@/lib/admin/paging";

type PagerProps = {
  page: number;
  perPage: number;
  total: number;
  // What is being counted, for "Showing 1 to 25 of 60 employers".
  one: string;
  many: string;
  // The address of another page of the same list.
  hrefFor: (page: number) => Route;
};

const linkClass = "font-semibold text-teal-dark underline underline-offset-4 hover:text-navy";

// Says which part of a long list is on the page, with links to the pages either side.
// The page number is in the address, so it works without JavaScript.
export function Pager({ page, perPage, total, one, many, hrefFor }: PagerProps) {
  const pages = pageCount(total, perPage);
  return (
    <nav aria-label="Pages" className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
      <p className="text-muted">{showingText(page, perPage, total, one, many)}</p>
      {pages > 1 ? (
        <p className="flex gap-6">
          {page > 1 ? (
            <Link href={hrefFor(Math.min(page - 1, pages))} className={linkClass}>
              Previous page
            </Link>
          ) : null}
          {page < pages ? (
            <Link href={hrefFor(page + 1)} className={linkClass}>
              Next page
            </Link>
          ) : null}
        </p>
      ) : null}
    </nav>
  );
}
