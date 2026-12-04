import type { Database } from "@/lib/supabase/database.types";

export type PlacementStatus = Database["public"]["Enums"]["placement_status"];
export type PlacementSource = Database["public"]["Enums"]["placement_source"];

// The first four tabs on the list of placements, in the order they are shown, with the
// statuses each one gathers. Every status belongs to exactly one of them.
export const PLACEMENT_GROUPS = {
  current: ["approved", "in_progress", "paused"],
  waiting: ["awaiting_approval"],
  finished: ["complete", "ended_early"],
  "not-going-ahead": ["rejected", "cancelled"],
} as const satisfies Record<string, readonly PlacementStatus[]>;

export type PlacementGroup = keyof typeof PLACEMENT_GROUPS;

export const PLACEMENT_GROUP_KEYS = Object.keys(PLACEMENT_GROUPS) as PlacementGroup[];

// Two more tabs pick out the placements that are waiting for the employer to do something.
// They are where the dashboard's counts lead.
//
// Approved by the college and waiting for the employer to confirm the student has started.
// These are also under "current".
export const READY_TO_START = "ready-to-start";
// Every placement with hours waiting to be confirmed, whatever its status: hours can still
// be waiting after a placement has ended.
export const HOURS_TO_CONFIRM = "hours-to-confirm";

export type PlacementFilter = PlacementGroup | typeof READY_TO_START | typeof HOURS_TO_CONFIRM;

// Every tab, in the order shown.
export const PLACEMENT_FILTERS: readonly PlacementFilter[] = [...PLACEMENT_GROUP_KEYS, READY_TO_START, HOURS_TO_CONFIRM];

// The tab asked for in the address (?status=finished). With nothing there, or something
// unknown, the list opens on current placements.
export function placementFilter(param: string | string[] | undefined): PlacementFilter {
  return PLACEMENT_FILTERS.find((filter) => filter === param) ?? "current";
}

// The statuses a tab shows. The hours tab is not about status, so it has none.
export function statusesUnder(filter: PlacementFilter): readonly PlacementStatus[] | null {
  if (filter === HOURS_TO_CONFIRM) return null;
  if (filter === READY_TO_START) return ["approved"];
  return PLACEMENT_GROUPS[filter];
}

// What an employer can do to a placement in each status. The database decides
// (set_placement_status); this is the same table, so the pages only offer what it allows.
// A placement the college paused can only be restarted by the college (`pausedBy` is
// `placements.paused_by_side`: "employer", "college" or null).
export function placementMoves(status: PlacementStatus, pausedBy: string | null = null) {
  return {
    start: status === "approved",
    pause: status === "in_progress",
    resume: status === "paused" && pausedBy !== "college",
    complete: status === "in_progress",
    endEarly: status === "approved" || status === "in_progress" || status === "paused",
  };
}

// Whether the student may still be asked to check a day's hours. They can only send hours
// again while the placement is in progress, and a paused placement can be resumed. Once a
// placement is over, asking would be asking for something they cannot do.
export function canQueryHours(status: PlacementStatus): boolean {
  return status === "in_progress" || status === "paused";
}

// A placement that never started: the college did not approve it, or the student cancelled
// it first. Hours cannot have been logged against it.
export function neverStarted(status: PlacementStatus): boolean {
  return status === "rejected" || status === "cancelled";
}
