"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

// A link in the main menu. It marks itself as the current page for sighted users and for
// screen readers. `exact` is for links like "Dashboard" whose address is the start of
// every other address in the section.
export function NavLink({ href, label, exact = false }: { href: Route; label: string; exact?: boolean }) {
  const pathname = usePathname();
  const current = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`rounded-sm px-1 py-1 text-sm font-semibold ${
        current ? "text-white underline decoration-teal decoration-2 underline-offset-8" : "text-slate-200 hover:text-white"
      }`}
    >
      {label}
    </Link>
  );
}
