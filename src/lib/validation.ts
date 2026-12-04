import { z } from "zod";

// Checks shared by more than one form. Messages say what to do, in plain words.

// What a person can read, measured as the database measures it (private.readable_length in
// supabase/migrations/20261204102600_blank_means_nothing_to_read.sql), so that a form shows
// the problem beside the box, in its own words, before the database refuses.
//
// Invisible characters are not counted anywhere: what Unicode marks Default_Ignorable_Code_Point
// (zero-width characters, joiners, direction marks, variation selectors, tags, fillers), control
// characters other than white space, noncharacters, and the blanks that show as nothing
// (U+2800 Braille pattern blank, for one). The same list as the database's, character for
// character.
const INVISIBLE = new RegExp(
  "[\\u0001-\\u0008\\u000e-\\u001f\\u007f-\\u0084\\u0086-\\u009f\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180b-\\u180f" +
    "\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u206f\\u2800\\u3164\\ufdd0-\\ufdef\\ufe00-\\ufe0f\\ufeff\\uffa0\\ufff0-\\ufffb\\ufffe\\uffff" +
    "\\u{13430}-\\u{1343f}\\u{16fe4}\\u{1bca0}-\\u{1bca3}\\u{1d159}\\u{1d173}-\\u{1d17a}" +
    "\\u{1fffe}-\\u{1ffff}\\u{2fffe}-\\u{2ffff}\\u{3fffe}-\\u{3ffff}\\u{4fffe}-\\u{4ffff}\\u{5fffe}-\\u{5ffff}" +
    "\\u{6fffe}-\\u{6ffff}\\u{7fffe}-\\u{7ffff}\\u{8fffe}-\\u{8ffff}\\u{9fffe}-\\u{9ffff}\\u{afffe}-\\u{affff}" +
    "\\u{bfffe}-\\u{bffff}\\u{cfffe}-\\u{cffff}\\u{dfffe}-\\u{dffff}\\u{e0000}-\\u{e0fff}\\u{efffe}-\\u{effff}" +
    "\\u{ffffe}-\\u{fffff}\\u{10fffe}-\\u{10ffff}]+",
  "gu",
);

// White space (Unicode's White_Space characters): nothing to read on its own, and not counted
// at either end. Between words it is a space, and counts.
const SPACE = "[\\u0009-\\u000d\\u0020\\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const SPACE_AT_THE_ENDS = new RegExp(`^${SPACE}+|${SPACE}+$`, "gu");

// How many characters of a text a person can read, with the spaces between words. Counted in
// characters as the database counts them: an emoji is one, not the two of .length.
export function readableLength(value: string | null | undefined): number {
  if (!value) return 0;
  return Array.from(value.replace(INVISIBLE, "").replace(SPACE_AT_THE_ENDS, "")).length;
}

// Missing, or nothing a person can read: the database refuses such an answer where one is
// needed (private.is_blank). A zero-width space, for one, gets past a plain "is it empty?".
export function isBlank(value: string | null | undefined): boolean {
  return readableLength(value) === 0;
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
