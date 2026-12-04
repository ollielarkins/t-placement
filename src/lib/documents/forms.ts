import { z } from "zod";
import { todayInLondon } from "@/lib/format";
import { optionalText, readable } from "@/lib/validation";

// The questions on the checks pages: the safeguarding lead, and the date insurance runs out.

// A date typed into a form, as the database writes dates (2027-12-31), or null when it is
// not a real date. Date boxes send 2027-12-31. A browser too old to have one shows a plain
// box instead, so 31/12/2027 (the way dates are written here) is understood as well.
export function parseDateInput(value: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const british = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(text);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : british
      ? [Number(british[3]), Number(british[2]), Number(british[1])]
      : [0, 0, 0];
  if (year < 1900 || year > 2200) return null;
  // Built from the parts and read back, so 31 February is caught rather than rolled over.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

// A required date. `message` says which date is being asked for.
export const dateField = (message: string) =>
  z.string().optional().transform((value, context) => {
    const date = value ? parseDateInput(value) : null;
    if (!date) {
      context.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return date;
  });

// The date insurance runs out, given by the employer with the certificate. It has to be
// after today: a certificate that has already run out, or runs out today, is no use.
export const insuranceUploadSchema = (today: string = todayInLondon()) =>
  z.object({
    expires_on: dateField("Enter the date the insurance runs out, like 31/12/2027").refine((date) => date > today, {
      message: "The date the insurance runs out must be in the future",
    }),
  });

export const safeguardingLeadSchema = z.object({
  safeguarding_lead_name: z
    .string("Enter the safeguarding lead's full name")
    .min(1, "Enter the safeguarding lead's full name")
    .max(200, "Enter a shorter name, 200 characters or fewer")
    .refine(...readable("Enter the safeguarding lead's full name")),
  safeguarding_lead_email: z
    .string("Enter the safeguarding lead's email address")
    .min(1, "Enter the safeguarding lead's email address")
    .max(254, "Enter a shorter email address")
    .pipe(z.email("Enter an email address in the correct format, like name@example.com")),
  safeguarding_lead_phone: optionalText(30, "Enter a shorter phone number, 30 characters or fewer").refine(
    // Digits with the usual spaces, brackets, dashes, a leading + and an extension.
    (phone) => phone === null || (/^[+(\d][\d\s()\-.x]*$/i.test(phone) && (phone.match(/\d/g) ?? []).length >= 7),
    { message: "Enter a phone number, like 01234 567890" },
  ),
});

export type SafeguardingLead = z.infer<typeof safeguardingLeadSchema>;
