import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps } from "react";

const base =
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60";

// Teal buttons carry navy text: white on teal is too faint to read.
const variants = {
  primary: "bg-teal px-4 py-2.5 text-navy hover:bg-teal-bright",
  secondary: "border border-navy bg-white px-4 py-2.5 text-navy hover:bg-offwhite",
  danger: "bg-alert px-4 py-2.5 text-white hover:bg-red-800",
  quiet: "text-teal-dark underline underline-offset-4 hover:text-navy",
} as const;

export type ButtonVariant = keyof typeof variants;

export function buttonClass(variant: ButtonVariant = "primary", extra?: string): string {
  return [base, variants[variant], extra].filter(Boolean).join(" ");
}

type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant };

export function Button({ variant = "primary", className, type = "button", ...props }: ButtonProps) {
  return <button {...props} type={type} className={buttonClass(variant, className)} />;
}

type ButtonLinkProps<T extends string> = Omit<ComponentProps<typeof Link>, "href"> & {
  href: Route<T>;
  variant?: ButtonVariant;
};

// A link that looks like a button, for moving to another page.
export function ButtonLink<T extends string>({ variant = "primary", className, href, ...props }: ButtonLinkProps<T>) {
  return <Link {...props} href={href} className={buttonClass(variant, className)} />;
}
