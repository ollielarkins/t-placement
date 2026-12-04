import type { Route } from "next";
import { applicationLink } from "@/lib/applications/links";
import { placementLink } from "@/lib/placements/links";
import type { ThreadAbout } from "./words";

// Where a conversation is read and answered: the messages on its application's page or on
// its placement's page.
export function threadLink(about: Pick<ThreadAbout, "kind" | "id">): Route {
  return about.kind === "application"
    ? applicationLink(about.id, { fragment: "messages" })
    : placementLink(about.id, { fragment: "messages" });
}
