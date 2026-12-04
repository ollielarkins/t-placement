import type { Route } from "next";
import Link from "next/link";

type CountTileProps = {
  href: Route;
  count: number;
  // What is counted, to be read straight after the number: "new applications".
  label: string;
  hint: string;
  // For numbers that are waiting for the reader: stands out when it is not nought.
  loud?: boolean;
};

// One number on the dashboard, leading to the list it counts. A nought is shown quietly,
// but it is still there and still a link, so the page keeps its shape from one day to the
// next. The number says it all in text: the colour only adds to it.
export function CountTile({ href, count, label, hint, loud = false }: CountTileProps) {
  const nought = count === 0;
  const box = loud && !nought ? "border-teal-dark bg-teal-tint" : "border-line bg-white";
  return (
    <li>
      <Link href={href} className={`group block h-full rounded-lg border p-5 hover:border-navy ${box}`}>
        <span className={`block text-3xl font-bold ${nought ? "text-muted" : "text-navy"}`}>{count}</span>
        <span
          className={`mt-1 block text-base font-semibold underline underline-offset-4 group-hover:text-navy ${
            nought ? "text-charcoal" : "text-teal-dark"
          }`}
        >
          {label}
        </span>
        <span className="mt-2 block text-sm text-muted">{hint}</span>
      </Link>
    </li>
  );
}
