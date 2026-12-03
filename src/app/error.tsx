"use client";

import { Button } from "@/components/ui/button";

// Shown when a page fails. The details stay in the server log; the person sees a reference
// they can quote to us.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const reference =
    typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;
  return (
    <main id="main" className="mx-auto w-full max-w-xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-4">This is a fault on our side. Nothing you entered has been lost if you go back.</p>
      {reference ? <p className="mt-2 text-sm text-muted">Reference: {reference}</p> : null}
      <p className="mt-6">
        <Button onClick={() => retry()}>Try again</Button>
      </p>
    </main>
  );
}
