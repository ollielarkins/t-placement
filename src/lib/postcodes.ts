import "server-only";
import { postcodeLookupUrl } from "@/lib/env";

// Map coordinates for a postcode, from postcodes.io (open data from the ONS). Used later
// to show students placements near them. It is a nice-to-have: if the lookup is switched
// off, slow or does not know the postcode, the answer is null and nothing else changes.
export async function lookupPostcode(postcode: string): Promise<{ latitude: number; longitude: number } | null> {
  const base = postcodeLookupUrl();
  if (!base) return null;
  try {
    const response = await fetch(`${base}/postcodes/${encodeURIComponent(postcode)}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { result?: { latitude?: unknown; longitude?: unknown } };
    const { latitude, longitude } = body.result ?? {};
    return typeof latitude === "number" && typeof longitude === "number" ? { latitude, longitude } : null;
  } catch {
    return null;
  }
}
