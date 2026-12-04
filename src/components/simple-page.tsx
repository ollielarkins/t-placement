import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { SiteFooter } from "@/components/site-footer";

// A page with just the logo, one heading and a few lines: sign-in screens, messages and
// error pages.
export function SimplePage({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">
          <Link href="/" className="inline-block rounded-sm">
            <Logo />
          </Link>
        </div>
      </header>
      <main id="main" className={`mx-auto w-full flex-1 px-4 py-12 sm:px-6 ${wide ? "max-w-2xl" : "max-w-md"}`}>
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <div className="mt-6 text-base">{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}
