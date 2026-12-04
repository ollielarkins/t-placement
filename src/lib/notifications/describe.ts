import type { Route } from "next";
import { concernsHref, employerHref } from "@/lib/admin/links";
import { isUuid } from "@/lib/documents/files";
import { REPORT_CATEGORIES_IN_A_SENTENCE } from "@/lib/labels";
import type { Database } from "@/lib/supabase/database.types";

// What a notification says and where it leads.
//
// The database stores a notification as a kind ("new_application") and a small payload of
// ids. `describe` turns the two into one plain sentence and, when there is a page for the
// thing it is about, a link. It is one pure function so every wording can be unit-tested,
// and it never throws: a kind it does not know, or a payload that is not what it expects,
// gets a general sentence and no link.
//
// Rules it keeps:
//   * A payload is untrusted. An id is used only if it is shaped like one, and only to
//     look something up or to build an address on our own site.
//   * No student is ever named. Sentences name a listing, a placement's role or an
//     organisation, and say "a student".
//   * A name is used only when the person can see the thing now (`Known`, looked up as
//     them). Without it the sentence does without the name.
//   * A link is given only when the person can see the thing and there is a page for
//     their kind of account. Employers and T-Placement's own staff have pages; students,
//     colleges and the Department for Education do not yet.

type Enums = Database["public"]["Enums"];

export type Viewer = {
  // The kind of account, from the person's profile.
  role: Enums["user_role"] | null;
  // The employer organisation they belong to, if they belong to one.
  employerId: string | null;
};

// The things a person's notifications are about that they can see now, by id.
export type Known = {
  listings: ReadonlyMap<string, { title: string; employerId: string }>;
  // An application is known by the title of the listing it is for.
  applications: ReadonlyMap<string, { listingTitle: string | null }>;
  placements: ReadonlyMap<string, { roleTitle: string }>;
  // The type, where it was looked up: only an employer has a page on T-Placement's side.
  organisations: ReadonlyMap<string, { name: string; type?: Enums["organisation_type"] }>;
};

export const NOTHING_KNOWN: Known = {
  listings: new Map(),
  applications: new Map(),
  placements: new Map(),
  organisations: new Map(),
};

export type Described = {
  text: string;
  // Where the notification leads, and what its button says. Both or neither.
  href: Route | null;
  linkText: string | null;
};

// ---------------------------------------------------------------------------
// Reading a payload
// ---------------------------------------------------------------------------

type Payload = Record<string, unknown>;

function fieldsOf(payload: unknown): Payload {
  return typeof payload === "object" && payload !== null && !Array.isArray(payload) ? (payload as Payload) : {};
}

// An id from a payload, or null when the field is missing or is not shaped like an id.
function idIn(payload: Payload, field: string): string | null {
  const value = Object.hasOwn(payload, field) ? payload[field] : undefined;
  return isUuid(value) ? value.toLowerCase() : null;
}

export type Ids = { listings: string[]; applications: string[]; placements: string[]; organisations: string[] };

// Every id the payloads mention, by what it is an id of, each once. These are what the
// page looks up (as the signed-in person) before it words the notifications.
export function idsToLookUp(payloads: readonly unknown[]): Ids {
  const found = { listings: new Set<string>(), applications: new Set<string>(), placements: new Set<string>(), organisations: new Set<string>() };
  const fields = [
    ["listing_id", found.listings],
    ["application_id", found.applications],
    ["placement_id", found.placements],
    ["organisation_id", found.organisations],
  ] as const;
  for (const payload of payloads) {
    const data = fieldsOf(payload);
    for (const [field, ids] of fields) {
      const id = idIn(data, field);
      if (id) ids.add(id);
    }
  }
  return {
    listings: [...found.listings],
    applications: [...found.applications],
    placements: [...found.placements],
    organisations: [...found.organisations],
  };
}

// ---------------------------------------------------------------------------
// Sentences
// ---------------------------------------------------------------------------

const UNKNOWN: Described = { text: "You have a new notification.", href: null, linkText: null };

const says = (text: string): Described => ({ text, href: null, linkText: null });

const named = (name: string) => `“${name}”`;

const DOCUMENT_CHECKED: Record<Enums["document_kind"], string> = {
  insurance: "T-Placement has checked your employer's liability insurance.",
  risk_assessment: "T-Placement has checked your risk assessment.",
  agreement: "T-Placement has checked your agreement.",
  other: "T-Placement has checked one of your documents.",
};

// What has happened to a placement, after "The placement “…”" or "A placement".
const PLACEMENT_NEWS: Record<string, string> = {
  placement_awaiting_approval: "is waiting for your college to approve it",
  placement_auto_approved: "has been approved automatically",
  placement_approved: "has been approved by the college",
  placement_rejected: "has not been approved by the college",
  placement_cancelled: "has been cancelled",
  placement_in_progress: "is now in progress",
  placement_paused: "has been paused",
  placement_complete: "has been marked as complete",
  placement_ended_early: "has ended early",
  // To the student's college, when T-Placement suspends the employer of a live placement.
  placement_employer_suspended: "is with an employer that T-Placement has suspended",
};

// What T-Placement has decided about an organisation: with its name, and without.
const ORGANISATION_NEWS: Record<string, readonly [named: (name: string) => string, plain: string]> = {
  organisation_verified: [(name) => `T-Placement has verified ${name}.`, "T-Placement has verified your organisation."],
  organisation_rejected: [(name) => `T-Placement has not verified ${name}.`, "T-Placement has not verified your organisation."],
  organisation_suspended: [(name) => `T-Placement has suspended ${name}.`, "T-Placement has suspended your organisation."],
  organisation_pending: [(name) => `${name} is waiting to be verified.`, "Your organisation is waiting to be verified."],
};

export function describe(kind: string, payload: unknown, viewer: Viewer, known: Known = NOTHING_KNOWN): Described {
  const data = fieldsOf(payload);
  const listingId = idIn(data, "listing_id");
  const applicationId = idIn(data, "application_id");
  const placementId = idIn(data, "placement_id");
  const organisationId = idIn(data, "organisation_id");

  const listing = listingId ? known.listings.get(listingId) : undefined;
  const application = applicationId ? known.applications.get(applicationId) : undefined;
  const placement = placementId ? known.placements.get(placementId) : undefined;
  const organisation = organisationId ? known.organisations.get(organisationId) : undefined;

  // The pages each thing has. An employer's pages are for members of that employer.
  const employer = viewer.role === "employer" && viewer.employerId !== null;
  const toApplication = (text: string): Described =>
    employer && applicationId && application
      ? { text, href: `/employer/applications/${applicationId}` as Route, linkText: "View application" }
      : says(text);
  const toPlacement = (text: string): Described =>
    employer && placementId && placement
      ? { text, href: `/employer/placements/${placementId}` as Route, linkText: "View placement" }
      : says(text);
  const toListing = (text: string): Described =>
    employer && listingId && listing && listing.employerId === viewer.employerId
      ? { text, href: `/employer/listings/${listingId}` as Route, linkText: "View listing" }
      : says(text);
  const toChecks = (text: string): Described =>
    employer ? { text, href: "/employer/organisation/verification", linkText: "View your checks" } : says(text);
  const toEmployerForAdmin = (text: string): Described =>
    viewer.role === "admin" && organisationId && organisation
      ? { text, href: employerHref(organisationId), linkText: "View employer" }
      : says(text);

  // The listing an application is for: named in the payload, or found through the application.
  const listingTitle = listing?.title ?? application?.listingTitle ?? null;
  const role = placement?.roleTitle ?? null;

  const placementNews = Object.hasOwn(PLACEMENT_NEWS, kind) ? PLACEMENT_NEWS[kind] : undefined;
  if (placementNews) {
    const which = viewer.role === "student" ? "Your placement" : role ? "The placement" : "A placement";
    return toPlacement(`${role ? `${which} ${named(role)}` : which} ${placementNews}.`);
  }

  const organisationNews = Object.hasOwn(ORGANISATION_NEWS, kind) ? ORGANISATION_NEWS[kind] : undefined;
  if (organisationNews) {
    const text = organisation ? organisationNews[0](organisation.name) : organisationNews[1];
    // The checks page is the person's own organisation's: no link for any other.
    return organisationId !== null && organisationId === viewer.employerId ? toChecks(text) : says(text);
  }

  switch (kind) {
    // To an employer's members.
    case "new_application":
      return toApplication(
        listingTitle ? `A student has applied for ${named(listingTitle)}.` : "A student has applied for one of your listings.",
      );
    case "application_withdrawn":
      return toApplication(
        listingTitle
          ? `A student has withdrawn their application for ${named(listingTitle)}.`
          : "A student has withdrawn their application.",
      );
    case "offer_accepted":
      return toPlacement(
        role ? `A student has accepted your offer for ${named(role)}.` : "A student has accepted your offer of a placement.",
      );
    case "self_found_placement_logged":
      return toPlacement(
        role
          ? `A student has recorded a placement they arranged with you: ${named(role)}.`
          : "A student has recorded a placement they arranged with you.",
      );
    case "listing_paused":
      return toListing(
        listing ? `T-Placement has paused your listing ${named(listing.title)}.` : "T-Placement has paused one of your listings.",
      );
    case "listing_pause_lifted":
      // T-Placement makes live again a listing it had paused. Only T-Placement can.
      return toListing(
        listing
          ? `T-Placement has made your listing ${named(listing.title)} live again.`
          : "T-Placement has made one of your listings live again.",
      );
    case "listing_closed":
      return toListing(
        listing ? `T-Placement has closed your listing ${named(listing.title)}.` : "T-Placement has closed one of your listings.",
      );
    case "listing_reopened":
      // A listing that closed because every place was taken, when one of them comes free.
      // Who can make it live again is on the listing's page: the employer, or only
      // T-Placement when T-Placement paused it before it filled up.
      return toListing(
        listing
          ? `A place has come free on your listing ${named(listing.title)}. It is paused.`
          : "A place has come free on one of your listings. It is paused.",
      );
    case "document_checked": {
      const documentKind = typeof data.kind === "string" && Object.hasOwn(DOCUMENT_CHECKED, data.kind) ? data.kind : "other";
      return toChecks(DOCUMENT_CHECKED[documentKind as Enums["document_kind"]]);
    }

    // To a student.
    case "application_shortlisted":
      return says(listingTitle ? `You have been shortlisted for ${named(listingTitle)}.` : "You have been shortlisted for a placement.");
    case "application_offered":
      return says(listingTitle ? `You have been offered a placement: ${named(listingTitle)}.` : "You have been offered a placement.");
    case "application_rejected":
      return says(
        listingTitle ? `Your application for ${named(listingTitle)} was not successful.` : "One of your applications was not successful.",
      );
    case "hours_confirmed":
      return says(role ? `Hours you logged for ${named(role)} have been confirmed.` : "Hours you logged have been confirmed.");
    case "hours_queried":
      return says(
        role ? `There is a question about hours you logged for ${named(role)}.` : "There is a question about hours you logged.",
      );
    case "college_link_confirmed":
      return says("Your college has confirmed that you study there.");
    case "college_link_rejected":
      return says("Your college has not confirmed that you study there.");

    // To a college's staff.
    case "student_link_requested":
      return says("A student is waiting for your college to confirm that they study there.");

    // To T-Placement's own staff.
    case "employer_signed_up":
      return toEmployerForAdmin(organisation ? `${organisation.name} has signed up as an employer.` : "A new employer has signed up.");
    case "organisation_without_admin": {
      // Its only admin left with nobody else in it, or their account was deleted. Only an
      // employer has a page to put it right on: a college or the DfE has none yet.
      const text = organisation
        ? `${organisation.name} has no admin. Nobody there can invite people or change roles.`
        : "An organisation has no admin. Nobody there can invite people or change roles.";
      return organisation?.type === "employer" ? toEmployerForAdmin(text) : says(text);
    }
    case "organisation_resubmitted":
      return toEmployerForAdmin(
        organisation ? `${organisation.name} has asked to be checked again.` : "An employer has asked to be checked again.",
      );
    case "report_raised": {
      // "Something else" says nothing more than the plain sentence does.
      const about =
        typeof data.category === "string" && data.category !== "other" && Object.hasOwn(REPORT_CATEGORIES_IN_A_SENTENCE, data.category)
          ? REPORT_CATEGORIES_IN_A_SENTENCE[data.category as Enums["report_category"]]
          : null;
      const text = about ? `Someone has raised a concern about ${about}.` : "Someone has raised a concern.";
      return viewer.role === "admin" ? { text, href: concernsHref(), linkText: "View concerns" } : says(text);
    }

    // To everyone else on a thread. Threads are shown on the application or placement they are about.
    case "message_received":
      if (applicationId) {
        return toApplication(
          listingTitle
            ? `You have a new message about the application for ${named(listingTitle)}.`
            : "You have a new message about an application.",
        );
      }
      if (placementId) {
        return toPlacement(
          role ? `You have a new message about the placement ${named(role)}.` : "You have a new message about a placement.",
        );
      }
      return says("You have a new message.");

    default:
      return UNKNOWN;
  }
}
