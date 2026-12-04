import type { Database } from "@/lib/supabase/database.types";

export type ListingStatus = Database["public"]["Enums"]["listing_status"];

// In the order the tabs are shown.
export const LISTING_STATUSES: readonly ListingStatus[] = ["draft", "live", "paused", "closed"];

// The status asked for in the address (?status=live). Anything else means every listing.
export function listingStatusFilter(param: string | string[] | undefined): ListingStatus | undefined {
  return LISTING_STATUSES.find((status) => status === param);
}
