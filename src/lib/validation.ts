import { z } from "zod";

// Checks shared by more than one form. Messages say what to do, in plain words.

// Characters a page shows as nothing. The database counts a text made only of these, with
// spaces, tabs and line breaks, as blank (private.is_blank), and refuses it where an answer
// is needed. The forms count it the same way, so the problem is shown beside the box, in
// the form's own words. A zero-width space, for one, gets past a plain "is it empty?".
const INVISIBLE =
  /[\s\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180e\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\u3164\ufeff\uffa0]/g;

export function isBlank(value: string | null | undefined): boolean {
  return !value || value.replace(INVISIBLE, "") === "";
}

// A box that needs an answer a person can read.
export function readable(message: string) {
  return [(value: string) => !isBlank(value), message] as const;
}

export const emailField = z
  .string()
  .min(1, "Enter your email address")
  .max(254, "Enter a shorter email address")
  .pipe(z.email("Enter an email address in the correct format, like name@example.com"));

export const fullNameField = z
  .string()
  .min(1, "Enter your full name")
  .max(200, "Enter a shorter name, 200 characters or fewer")
  .refine(...readable("Enter your full name"));

// Supabase Auth stores passwords with bcrypt, which ignores anything after 72 bytes.
export const newPasswordField = z
  .string()
  .min(10, "Choose a password with at least 10 characters")
  .max(72, "Choose a password with 72 characters or fewer");

const POSTCODE = /^([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})$/;

// "sw1a1aa" -> "SW1A 1AA". Returns null when it is not shaped like a UK postcode.
export function normalisePostcode(value: string): string | null {
  const match = POSTCODE.exec(value.trim().toUpperCase());
  return match ? `${match[1]} ${match[2]}` : null;
}

export const postcodeField = z
  .string()
  .min(1, "Enter a postcode")
  .transform((value, context) => {
    const postcode = normalisePostcode(value);
    if (!postcode) {
      context.addIssue({ code: "custom", message: "Enter a full UK postcode, like SG18 8RH" });
      return z.NEVER;
    }
    return postcode;
  });

// An optional text answer: empty becomes null, so the database stores "not given".
export const optionalText = (max: number, tooLong: string) =>
  z
    .string()
    .max(max, tooLong)
    .optional()
    .transform((value) => (value ? value : null));

// A web address is accepted with or without https:// and stored with it.
export const optionalWebsite = z
  .string()
  .max(300, "Enter a shorter web address")
  .optional()
  .transform((value, context) => {
    if (!value) return null;
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const url = new URL(withScheme);
      if (!url.hostname.includes(".")) throw new Error("no dot");
      return url.toString();
    } catch {
      context.addIssue({ code: "custom", message: "Enter a web address, like www.example.co.uk" });
      return z.NEVER;
    }
  });
