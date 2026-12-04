import { z } from "zod";
import { REGIONS } from "@/lib/format";
import { PLACEMENT_PATTERNS, REMOTE_MODES } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";
import { isBlank, normalisePostcode, optionalText } from "@/lib/validation";

// The questions on the listing form. Creating a listing and changing one use the same form
// and are checked the same way.
//
// Saving always saves a draft-shaped listing: only the title is needed, everything else can
// be filled in later. What a listing needs before it can be published is a separate check
// (see publish.ts), made by the database when the status changes.

type Enums = Database["public"]["Enums"];
type ListingRow = Database["public"]["Tables"]["listings"]["Row"];

export const TITLE_MIN = 3;
export const TITLE_MAX = 150;
export const DESCRIPTION_MAX = 10_000;
export const SUBJECTS_MAX = 20;
export const SUBJECT_MAX = 150;
export const DEFAULT_PLACES = 1;
export const DEFAULT_HOURS = 315;

// Postgres counts characters. JavaScript's .length counts 16-bit units, so an emoji is one
// character to the database and two to .length. Counting the database's way keeps our
// limits the same as its limits.
export function characters(value: string): number {
  return Array.from(value).length;
}

// A browser sends each line break in a text box as two characters (\r\n). People count a
// line break as one, and so should we, so they are stored as one (\n).
export function plainNewlines(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

// Dates arrive as 2027-01-18 from a date picker. A browser without one shows a plain box,
// where people type 18/01/2027, so that is accepted too. Returns the date as the database
// writes it, or null if it is not a real date.
export function parseDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const typed = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value);
  const parts = iso ? [iso[1], iso[2], iso[3]] : typed ? [typed[3], typed[2], typed[1]] : null;
  if (!parts) return null;
  const [year, month, day] = parts.map(Number) as [number, number, number];
  if (year < 2000 || year > 2100) return null;
  // 31 February and the like roll over to another day, which gives them away.
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// The subjects box takes one subject per line (subject names have commas in them, so
// commas cannot separate them). Blank lines and repeats are dropped.
export function parseSubjects(text: string): string[] {
  const seen = new Set<string>();
  const subjects: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const subject = line.trim().replace(/\s+/g, " ");
    const key = subject.toLowerCase();
    if (!subject || seen.has(key)) continue;
    seen.add(key);
    subjects.push(subject);
  }
  return subjects;
}

const title = z.string("Enter a title for the listing").superRefine((value, context) => {
  const length = characters(value);
  if (isBlank(value)) context.addIssue({ code: "custom", message: "Enter a title for the listing" });
  else if (length < TITLE_MIN) context.addIssue({ code: "custom", message: "Enter a longer title, at least 3 characters" });
  else if (length > TITLE_MAX) context.addIssue({ code: "custom", message: "Enter a shorter title, 150 characters or fewer" });
});

const description = z
  .string()
  .optional()
  .transform((value) => plainNewlines(value ?? ""))
  .refine((value) => characters(value) <= DESCRIPTION_MAX, "Write a shorter description, 10,000 characters or fewer");

// The route is one of the rows in the routes table, sent as its number.
const routeId = z
  .string()
  .optional()
  .transform((value, context) => {
    if (!value) return null;
    if (!/^\d{1,4}$/.test(value)) {
      context.addIssue({ code: "custom", message: "Choose a route from the list" });
      return z.NEVER;
    }
    return Number(value);
  });

const subjects = z
  .string()
  .optional()
  .transform((value, context) => {
    const list = parseSubjects(value ?? "");
    if (list.length > SUBJECTS_MAX) {
      context.addIssue({ code: "custom", message: "List 20 subjects or fewer" });
      return z.NEVER;
    }
    if (list.some((subject) => characters(subject) > SUBJECT_MAX)) {
      context.addIssue({ code: "custom", message: "Keep each subject to 150 characters or fewer, one subject per line" });
      return z.NEVER;
    }
    return list;
  });

const optionalPostcode = z
  .string()
  .optional()
  .transform((value, context) => {
    if (!value) return null;
    const postcode = normalisePostcode(value);
    if (!postcode) {
      context.addIssue({ code: "custom", message: "Enter a full UK postcode, like SG18 8RH" });
      return z.NEVER;
    }
    return postcode;
  });

// One answer from a fixed list, or nothing.
function optionalChoice<Key extends string>(keys: readonly Key[], message: string) {
  return z
    .string()
    .optional()
    .transform((value, context): Key | null => {
      if (!value) return null;
      const match = keys.find((key) => key === value);
      if (!match) {
        context.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return match;
    });
}

// A whole number in a range. An empty box means the usual number, as it does in the database.
function wholeNumber(min: number, max: number, usual: number, message: string) {
  return z
    .string()
    .optional()
    .transform((value, context) => {
      if (!value) return usual;
      const digits = value.replace(/,/g, "");
      const number = /^\d{1,6}$/.test(digits) ? Number(digits) : Number.NaN;
      if (!(number >= min && number <= max)) {
        context.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return number;
    });
}

function optionalDate(message: string) {
  return z
    .string()
    .optional()
    .transform((value, context) => {
      if (!value) return null;
      const date = parseDate(value);
      if (!date) {
        context.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return date;
    });
}

const regionKeys = Object.keys(REGIONS) as Enums["region"][];
const remoteModeKeys = Object.keys(REMOTE_MODES) as Enums["remote_mode"][];
const patternKeys = Object.keys(PLACEMENT_PATTERNS) as Enums["placement_pattern"][];

export const listingSchema = z
  .object({
    title,
    description,
    route_id: routeId,
    subjects,
    remote_mode: optionalChoice(remoteModeKeys, "Choose where the student will work").transform(
      (value): Enums["remote_mode"] => value ?? "on_site",
    ),
    address_line1: optionalText(200, "Enter a shorter first line, 200 characters or fewer"),
    town: optionalText(100, "Enter a shorter town or city name, 100 characters or fewer"),
    postcode: optionalPostcode,
    region: optionalChoice(regionKeys, "Choose a region from the list"),
    places: wholeNumber(1, 100, DEFAULT_PLACES, "Enter how many places there are, from 1 to 100"),
    hours_total: wholeNumber(1, 2000, DEFAULT_HOURS, "Enter the total hours, from 1 to 2,000"),
    start_date: optionalDate("Enter a start date, like 18/01/2027"),
    end_date: optionalDate("Enter an end date, like 30/04/2027"),
    pattern: optionalChoice(patternKeys, "Choose a pattern from the list"),
    closing_date: optionalDate("Enter a closing date, like 11/12/2026"),
  })
  .superRefine((answers, context) => {
    if (answers.start_date && answers.end_date && answers.end_date < answers.start_date) {
      context.addIssue({
        code: "custom",
        path: ["end_date"],
        message: "Enter an end date that is the same as or after the start date",
      });
    }
  });

export type ListingAnswers = z.infer<typeof listingSchema>;

type Coordinates = { latitude: number; longitude: number } | null;

// What is written to the listings table. The status is never part of it: the app cannot
// write that column, and only set_listing_status changes it.
export function listingRow(answers: ListingAnswers, coordinates: Coordinates) {
  return { ...answers, latitude: coordinates?.latitude ?? null, longitude: coordinates?.longitude ?? null };
}

type ListingFormSource = Pick<
  ListingRow,
  | "title"
  | "description"
  | "route_id"
  | "subjects"
  | "remote_mode"
  | "address_line1"
  | "town"
  | "postcode"
  | "region"
  | "places"
  | "hours_total"
  | "start_date"
  | "end_date"
  | "pattern"
  | "closing_date"
>;

// A saved listing, as the form's starting answers.
export function listingFormValues(listing: ListingFormSource): Record<string, string> {
  return {
    title: listing.title,
    description: listing.description,
    route_id: listing.route_id === null ? "" : String(listing.route_id),
    subjects: listing.subjects.join("\n"),
    remote_mode: listing.remote_mode,
    address_line1: listing.address_line1 ?? "",
    town: listing.town ?? "",
    postcode: listing.postcode ?? "",
    region: listing.region ?? "",
    places: String(listing.places),
    hours_total: String(listing.hours_total),
    start_date: listing.start_date ?? "",
    end_date: listing.end_date ?? "",
    pattern: listing.pattern ?? "",
    closing_date: listing.closing_date ?? "",
  };
}

type OrganisationAddress = {
  address_line1: string | null;
  town: string | null;
  postcode: string | null;
  region: Enums["region"] | null;
};

// A new listing starts from the organisation's own address: most placements are there.
export function newListingValues(organisation: OrganisationAddress | null): Record<string, string> {
  return {
    remote_mode: "on_site",
    address_line1: organisation?.address_line1 ?? "",
    town: organisation?.town ?? "",
    postcode: organisation?.postcode ?? "",
    region: organisation?.region ?? "",
    places: String(DEFAULT_PLACES),
    hours_total: String(DEFAULT_HOURS),
  };
}
