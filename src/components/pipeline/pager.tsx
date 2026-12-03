import type { Route } from "next";
import Link from "next/link";
import type { Paging } from "@/lib/listings/paging";

const linkClass = "font-semibold text-teal-dark underline underline-offset-4 hover:text-navy";

// Under a long list: which rows are showing, and links to the pages either side. Each is a
// real link, so it works without JavaScript. Nothing is shown when the list fits on one page.
export function Pager({ paging, label, hrefFor }: { paging: Paging; label: string; hrefFor: (page: number) => Route }) {
  if (paging.pages <= 1) return null;
  const first = paging.from + 1;
  const last = Math.min(paging.to + 1, paging.total);
  return (
    <nav aria-label={label} className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
      <p className="text-muted">
        Showing {first} to {last} of {paging.total}
      </p>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {paging.page > 1 ? (
          <Link href={hrefFor(paging.page - 1)} rel="prev" className={linkClass}>
            Previous page
          </Link>
        ) : null}
        <span>
          Page {paging.page} of {paging.pages}
        </span>
        {paging.page < paging.pages ? (
          <Link href={hrefFor(paging.page + 1)} rel="next" className={linkClass}>
            Next page
          </Link>
        ) : null}
      </p>
    </nav>
  );
}
