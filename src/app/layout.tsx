import type { Metadata } from "next";
import { inter, interLatinExt } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "T-Placement", template: "%s | T-Placement" },
  description: "The national platform connecting T Level students with industry.",
  // Everything in the app so far sits behind sign-in, so none of it belongs in search results.
  robots: { index: false, follow: false },
};

// Every page is built for the person asking, at the moment they ask. Nothing is rendered
// ahead of time or shared between people. The Content-Security-Policy in src/proxy.ts
// depends on this too: its one-time code only reaches pages that are rendered per request.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} ${interLatinExt.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-offwhite font-sans text-charcoal">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:font-semibold focus:text-navy"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
