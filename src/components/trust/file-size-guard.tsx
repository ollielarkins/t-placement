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
    const form = marker.current?.closest("form");
    const input = form?.querySelector<HTMLInputElement>('input[type="file"]');
    if (!form || !input) return;

    // Takes a file that is too big out of the box, so it cannot be sent by mistake, and
    // says why. Returns whether it had to.
    const check = () => {
      const file = input.files?.[0];
      const over = file !== undefined && file.size > maxBytes;
      if (over) input.value = "";
      setTooBig(over);
      return over;
    };
    // A file can be chosen before this script has arrived, so the form is checked again
    // as it is sent. Stopping the event here also stops the Server Action from running.
    const checkBeforeSending = (event: Event) => {
      if (check()) event.preventDefault();
    };

    input.addEventListener("change", check);
    form.addEventListener("submit", checkBeforeSending);
    return () => {
      input.removeEventListener("change", check);
      form.removeEventListener("submit", checkBeforeSending);
    };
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
