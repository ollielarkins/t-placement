"use client";

import { useEffect, useRef, useState } from "react";

// Checks the size of a chosen file in the browser, before any of it is sent. Sending a
// file that is too big only to have it refused wastes minutes on a slow connection.
//
// Put it inside a form, after the file box. It needs the browser, so it does nothing when
// JavaScript is off: the server makes the same check and gives the same message.
export function FileSizeGuard({ maxBytes, message }: { maxBytes: number; message: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [tooBig, setTooBig] = useState(false);

  useEffect(() => {
    const input = marker.current?.closest("form")?.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) return;
    const check = () => {
      const file = input.files?.[0];
      const over = file !== undefined && file.size > maxBytes;
      // The choice is taken out of the box, so a file that is too big cannot be sent by mistake.
      if (over) input.value = "";
      setTooBig(over);
    };
    input.addEventListener("change", check);
    return () => input.removeEventListener("change", check);
  }, [maxBytes]);

  return (
    <>
      <span ref={marker} hidden />
      {tooBig ? (
        <p role="alert" className="rounded-md border-l-4 border-alert bg-alert-tint px-4 py-3 text-sm font-semibold text-alert">
          {message} Choose a smaller file.
        </p>
      ) : null}
    </>
  );
}
