import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// "2027-01-18" -> "18 January 2027". Dates from the database have no time zone to worry about.
export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : value;
}

const londonParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// A moment in time, shown as UK time: "18 January 2027 at 14:05".
// Built from number parts so it reads the same wherever the code runs.
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(londonParts.formatToParts(date).map((part) => [part.type, part.value]));
  const month = MONTHS[Number(parts.month) - 1];
  if (!month) return "";
  return `${Number(parts.day)} ${month} ${parts.year} at ${parts.hour}:${parts.minute}`;
}

// Today's date in the UK, as the database writes dates (2027-01-18).
export function todayInLondon(now: Date = new Date()): string {
  const parts = Object.fromEntries(londonParts.formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export const REGIONS: Record<Enums["region"], string> = {
  north_east: "North East",
  north_west: "North West",
  yorkshire_and_the_humber: "Yorkshire and the Humber",
  east_midlands: "East Midlands",
  west_midlands: "West Midlands",
  east_of_england: "East of England",
  london: "London",
  south_east: "South East",
  south_west: "South West",
};

export const SIZE_BANDS = ["1-9", "10-49", "50-249", "250+"] as const;

export const SIZE_BAND_LABELS: Record<(typeof SIZE_BANDS)[number], string> = {
  "1-9": "1 to 9 people",
  "10-49": "10 to 49 people",
  "50-249": "50 to 249 people",
  "250+": "250 or more people",
};

export const VERIFICATION_STATUS: Record<Enums["verification_status"], string> = {
  pending: "Waiting to be verified",
  verified: "Verified",
  rejected: "Not verified",
  suspended: "Suspended",
};

export const MEMBERSHIP_ROLES: Record<Enums["membership_role"], string> = {
  admin: "Admin",
  member: "Member",
};
