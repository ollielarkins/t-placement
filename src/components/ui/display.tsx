import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

// Small building blocks for pages. All of them render on the server.

type Tone = "info" | "success" | "warning" | "error";

const noticeTones: Record<Tone, string> = {
  info: "border-teal-dark bg-teal-tint text-navy",
  success: "border-success bg-success-tint text-navy",
  warning: "border-warning bg-warning-tint text-navy",
  error: "border-alert bg-alert-tint text-navy",
};

// A message box. Errors and successes are announced by screen readers.
export function Notice({ tone = "info", title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : tone === "success" ? "status" : undefined}
      className={`rounded-md border-l-4 px-4 py-3 text-sm ${noticeTones[tone]}`}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className={title ? "mt-1" : undefined}>{children}</div> : null}
    </div>
  );
}

const badgeTones = {
  neutral: "bg-line text-charcoal",
  info: "bg-teal-tint text-navy",
  success: "bg-success-tint text-success",
  warning: "bg-warning-tint text-warning",
  error: "bg-alert-tint text-alert",
} as const;

export type BadgeTone = keyof typeof badgeTones;

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeTones[tone]}`}>
      {children}
    </span>
  );
}

// A status from the database, shown with the label and colour from src/lib/labels.ts:
//   <StatusBadge status={listing.status} labels={LISTING_STATUS} />
export function StatusBadge<Key extends string>({
  status,
  labels,
}: {
  status: Key;
  labels: Record<Key, { label: string; tone: BadgeTone }>;
}) {
  const entry = labels[status];
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-line bg-white p-6 ${className}`}>{children}</section>;
}

export function CardTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-lg font-semibold">{children}</h2>;
}

type PageHeaderProps<T extends string> = {
  title: string;
  lead?: ReactNode;
  // A link back to the page above this one.
  back?: { href: Route<T>; label: string };
  actions?: ReactNode;
};

export function PageHeader<T extends string>({ title, lead, back, actions }: PageHeaderProps<T>) {
  return (
    <header className="mb-8">
      {back ? (
        <p className="mb-3 text-sm">
          <Link href={back.href} className="text-teal-dark underline underline-offset-4 hover:text-navy">
            Back to {back.label}
          </Link>
        </p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          {lead ? <div className="mt-2 text-base text-muted">{lead}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
      </div>
    </header>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong bg-white px-6 py-10 text-center">
      <p className="text-base font-semibold text-navy">{title}</p>
      {children ? <div className="mt-2 text-sm text-muted">{children}</div> : null}
    </div>
  );
}

// Label and value pairs, for showing a record.
export function Details({ rows }: { rows: ReadonlyArray<readonly [label: string, value: ReactNode]> }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
          <dt className="font-semibold text-navy">{label}</dt>
          <dd className="text-charcoal sm:col-span-2">{value || <span className="text-muted">Not given</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Table({ caption, head, children }: { caption: string; head: string[]; children: ReactNode }) {
  return (
    // "relative" keeps text that is only for screen readers (sr-only) inside this box. On a
    // narrow screen the table scrolls sideways in here; without it, hidden text in a column
    // that is off to the right made the whole page scroll sideways too.
    <div className="relative overflow-x-auto rounded-lg border border-line bg-white">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line bg-offwhite text-navy">
          <tr>
            {head.map((heading) => (
              <th key={heading} scope="col" className="px-4 py-3 font-semibold">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <td className={`px-4 py-3 align-top ${className}`}>{children}</td>;
}

export function TextLink<T extends string>({ href, children }: { href: Route<T>; children: ReactNode }) {
  return (
    <Link href={href} className="font-semibold text-teal-dark underline underline-offset-4 hover:text-navy">
      {children}
    </Link>
  );
}

type FilterTab<T extends string> = { href: Route<T>; label: string; current: boolean; count?: number };

// Links that narrow a list (for example by status). Each is a real link, so the choice is
// in the address and works without JavaScript.
export function FilterTabs<T extends string>({ label, tabs }: { label: string; tabs: FilterTab<T>[] }) {
  return (
    <nav aria-label={label} className="mb-6 flex flex-wrap gap-2 text-sm">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          className={`rounded-full border px-3 py-1.5 font-semibold ${
            tab.current ? "border-navy bg-navy text-white" : "border-line-strong bg-white text-navy hover:bg-offwhite"
          }`}
        >
          {tab.label}
          {tab.count === undefined ? null : <span className="font-normal"> ({tab.count})</span>}
        </Link>
      ))}
    </nav>
  );
}
