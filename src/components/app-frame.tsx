import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/(auth)/actions";
import { Logo } from "@/components/logo";
import { NavLink } from "@/components/nav-link";
import { SiteFooter } from "@/components/site-footer";

export type NavItem = { href: Route; label: string; exact?: boolean };

type AppFrameProps = {
  nav?: NavItem[];
  // Shown beside "Sign out", so people on shared computers can see whose account it is.
  email: string;
  // How many notifications are unread. Leave out to hide the link (pages before sign-up is finished).
  unread?: number;
  // A line under the header for something the whole section needs to know.
  banner?: ReactNode;
  children: ReactNode;
};

// The frame around every signed-in page: navy header with the menu, the page, the footer.
export function AppFrame({ nav = [], email, unread, banner, children }: AppFrameProps) {
  return (
    <>
      <header className="bg-navy text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
          <Link href="/" className="rounded-sm">
            <Logo onDark />
          </Link>
          {nav.length > 0 ? (
            <nav aria-label="Main" className="flex flex-wrap gap-x-5 gap-y-2">
              {nav.map((item) => (
                <NavLink key={item.href} {...item} />
              ))}
            </nav>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {unread === undefined ? null : (
              <Link href="/notifications" className="rounded-sm font-semibold text-slate-200 hover:text-white">
                Notifications
                {unread > 0 ? (
                  <>
                    {" "}
                    <span className="rounded-full bg-teal px-2 py-0.5 text-xs font-bold text-navy">
                      {unread > 99 ? "99+" : unread}
                      <span className="sr-only"> unread</span>
                    </span>
                  </>
                ) : null}
              </Link>
            )}
            <Link href="/account" className="rounded-sm text-slate-200 underline underline-offset-4 hover:text-white">
              {email}
            </Link>
            <form action={signOut}>
              <button type="submit" className="rounded-md border border-slate-400 px-3 py-1.5 font-semibold hover:bg-navy-soft">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      {banner ? <div className="border-b border-line bg-white">{banner}</div> : null}
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
