import type { Database } from "@/lib/supabase/database.types";

export type ApplicationStatus = Database["public"]["Enums"]["application_status"];

// In the order the tabs are shown.
export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  "applied",
  "shortlisted",
  "offered",
  "accepted",
  "rejected",
  "withdrawn",
];

export type ApplicationFilter = ApplicationStatus | "all";

// The tab asked for in the address (?status=shortlisted, ?status=all). With nothing there,
// or something unknown, the list opens on new applications: the ones waiting for an answer.
export function applicationFilter(param: string | string[] | undefined): ApplicationFilter {
  if (param === "all") return "all";
  return APPLICATION_STATUSES.find((status) => status === param) ?? "applied";
}
