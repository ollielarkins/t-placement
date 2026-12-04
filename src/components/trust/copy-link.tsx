"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { buttonClass } from "@/components/ui/button";

// Nothing to listen to: the answer only differs between the server and the browser.
const never = () => () => {};

type CopyLinkProps = {
  link: string;
  // Who or what the link is for, so two copy buttons on one page can be told apart by
  // someone using a screen reader: "Copy link for robin@example.test".
  describedAs: string;
};

// A link to pass on to someone, shown as text that is selected whole with one press, and a
// button that copies it. Copying needs the browser's help, so the button only appears once
// the page's scripts have arrived: with JavaScript off there is the text and no dead button.
export function CopyLink({ link, describedAs }: CopyLinkProps) {
  const scriptsHaveArrived = useSyncExternalStore(never, () => true, () => false);
  const [result, setResult] = useState<"copied" | "failed" | null>(null);

  // The confirmation goes away after a few seconds so that a second press is confirmed afresh.
  useEffect(() => {
    if (result === null) return;
    const timer = setTimeout(() => setResult(null), 4000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setResult("copied");
    } catch {
      // Some browsers refuse (an old one, or a page that is not shown over https).
      setResult("failed");
    }
  }

  return (
    <div className="space-y-2">
      <p className="select-all rounded-md border border-line bg-offwhite px-3 py-2 font-mono text-xs break-all text-charcoal">
        {link}
      </p>
      {scriptsHaveArrived ? (
        <p className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={copy} className={buttonClass("secondary")}>
            Copy link<span className="sr-only"> for {describedAs}</span>
          </button>
          <span role="status" className="text-sm font-semibold text-navy">
            {result === "copied" ? "Copied" : result === "failed" ? "Could not copy. Select the link and copy it yourself." : ""}
          </span>
        </p>
      ) : null}
    </div>
  );
}
