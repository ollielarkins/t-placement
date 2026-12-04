import { z } from "zod";
import { REGIONS, SIZE_BANDS } from "@/lib/format";
import type { Database } from "@/lib/supabase/database.types";
import { optionalText, optionalWebsite, postcodeField, readable } from "@/lib/validation";

// The questions asked when an employer sets up their organisation, and again when they
// edit it. Shared so both forms check the answers the same way.

type Region = Database["public"]["Enums"]["region"];
const regionKeys = Object.keys(REGIONS) as [Region, ...Region[]];

// Companies House numbers are 8 characters: 8 digits, or 2 letters then 6 digits.
// People often leave off leading zeros, so those are put back.
const companiesHouseNumber = z
  .string()
  .optional()
  .transform((value, context) => {
    if (!value) return null;
    const compact = value.replace(/\s+/g, "").toUpperCase();
    const padded = /^\d{1,8}$/.test(compact) ? compact.padStart(8, "0") : compact;
    if (!/^(\d{8}|[A-Z]{2}\d{6})$/.test(padded)) {
      context.addIssue({ code: "custom", message: "Enter a Companies House number, like 01234567 or SC123456" });
      return z.NEVER;
    }
    return padded;
  });

const charityNumber = z
  .string()
  .optional()
  .transform((value, context) => {
    if (!value) return null;
    const compact = value.replace(/\s+/g, "").toUpperCase();
    if (!/^(SC|NIC)?\d{5,8}(-\d{1,2})?$/.test(compact)) {
      context.addIssue({ code: "custom", message: "Enter a registered charity number, like 1234567" });
      return z.NEVER;
    }
    return compact;
  });

export const organisationSchema = z.object({
  name: z
    .string()
    .min(1, "Enter your organisation's name")
    .max(200, "Enter a shorter name, 200 characters or fewer")
    .refine(...readable("Enter your organisation's name")),
  address_line1: z
    .string()
    .min(1, "Enter the first line of the address")
    .max(200, "Enter a shorter first line, 200 characters or fewer")
    .refine(...readable("Enter the first line of the address")),
  town: z
    .string()
    .min(1, "Enter a town or city")
    .max(100, "Enter a shorter town or city name")
    .refine(...readable("Enter a town or city")),
  postcode: postcodeField,
  region: z.enum(regionKeys, "Choose a region"),
  website: optionalWebsite,
  sector: optionalText(100, "Describe what your organisation does in 100 characters or fewer"),
  size_band: z
    .union([z.literal(""), z.enum(SIZE_BANDS)])
    .optional()
    .transform((value) => value || null),
  companies_house_number: companiesHouseNumber,
  charity_number: charityNumber,
});

export type OrganisationAnswers = z.infer<typeof organisationSchema>;
