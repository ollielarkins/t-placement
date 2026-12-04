import { z } from "zod";

// Checks shared by more than one form. Messages say what to do, in plain words.

export const emailField = z
  .string()
  .min(1, "Enter your email address")
  .max(254, "Enter a shorter email address")
  .pipe(z.email("Enter an email address in the correct format, like name@example.com"));

export const fullNameField = z
  .string()
  .min(1, "Enter your full name")
  .max(200, "Enter a shorter name, 200 characters or fewer");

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
