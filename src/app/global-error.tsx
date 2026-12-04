"use client";

// Replaces the whole page when the outer layout itself fails, so it carries its own
// <html> and <body> and cannot rely on the stylesheet.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-GB">
      <body>
        <main>
          <h1>Something went wrong</h1>
          <p>This is a fault on our side. Try again in a moment.</p>
          <button type="button" onClick={() => retry()}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
