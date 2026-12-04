import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe as group, expect, it } from "vitest";
import { describe, idsToLookUp, NOTHING_KNOWN, type Known, type Viewer } from "@/lib/notifications/describe";
import { NOTIFICATION_NOTICES, unreadSummary } from "@/lib/notifications/wording";

// Made-up ids for one employer's corner of the site.
const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const LISTING = "33333333-3333-4333-8333-333333333333";
const APPLICATION = "44444444-4444-4444-8444-444444444444";
const PLACEMENT = "55555555-5555-4555-8555-555555555555";
const THREAD = "66666666-6666-4666-8666-666666666666";
const DOCUMENT = "77777777-7777-4777-8777-777777777777";
const REPORT = "88888888-8888-4888-8888-888888888888";
const GONE = "99999999-9999-4999-8999-999999999999";

// What someone who can see all of it has had looked up for them.
const KNOWN: Known = {
  listings: new Map([[LISTING, { title: "Junior CAD technician", employerId: ORG }]]),
  applications: new Map([[APPLICATION, { listingTitle: "Junior CAD technician" }]]),
  placements: new Map([[PLACEMENT, { roleTitle: "Workshop assistant" }]]),
  organisations: new Map([
    [ORG, { name: "Test Engineering Ltd", type: "employer" }],
    [OTHER_ORG, { name: "Other Works Ltd" }],
  ]),
};

const EMPLOYER: Viewer = { role: "employer", employerId: ORG };
const ADMIN: Viewer = { role: "admin", employerId: null };
const STUDENT: Viewer = { role: "student", employerId: null };
const COLLEGE: Viewer = { role: "college", employerId: null };
const DFE: Viewer = { role: "dfe", employerId: null };
const NEWCOMER: Viewer = { role: null, employerId: null };
const EMPLOYER_WITHOUT_ORGANISATION: Viewer = { role: "employer", employerId: null };
const EVERYONE = [EMPLOYER, ADMIN, STUDENT, COLLEGE, DFE, NEWCOMER, EMPLOYER_WITHOUT_ORGANISATION];

const GENERAL = "You have a new notification.";

const APPLICATION_PAGE = { href: `/employer/applications/${APPLICATION}`, linkText: "View application" };
const PLACEMENT_PAGE = { href: `/employer/placements/${PLACEMENT}`, linkText: "View placement" };
const LISTING_PAGE = { href: `/employer/listings/${LISTING}`, linkText: "View listing" };
const CHECKS_PAGE = { href: "/employer/organisation/verification", linkText: "View your checks" };
const EMPLOYER_FOR_ADMIN = { href: `/admin/employers/${ORG}`, linkText: "View employer" };
const CONCERNS_PAGE = { href: "/admin/concerns", linkText: "View concerns" };
const NO_LINK = { href: null, linkText: null };

type Case = {
  kind: string;
  payload: Record<string, unknown>;
  // Who the database sends this kind to.
  viewer: Viewer;
  // The sentence when the thing can be seen, and when it cannot.
  named: string;
  plain: string;
  link: { href: string | null; linkText: string | null };
};

// Every kind of notification the database makes (supabase/migrations: search for "notify"),
// for the people it is sent to.
const CASES: Case[] = [
  // To an employer's members.
  {
    kind: "new_application",
    payload: { application_id: APPLICATION, listing_id: LISTING },
    viewer: EMPLOYER,
    named: "A student has applied for “Junior CAD technician”.",
    plain: "A student has applied for one of your listings.",
    link: APPLICATION_PAGE,
  },
  {
    kind: "application_withdrawn",
    payload: { application_id: APPLICATION },
    viewer: EMPLOYER,
    named: "A student has withdrawn their application for “Junior CAD technician”.",
    plain: "A student has withdrawn their application.",
    link: APPLICATION_PAGE,
  },
  {
    kind: "offer_accepted",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "A student has accepted your offer for “Workshop assistant”.",
    plain: "A student has accepted your offer of a placement.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "self_found_placement_logged",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "A student has recorded a placement they arranged with you: “Workshop assistant”.",
    plain: "A student has recorded a placement they arranged with you.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_approved",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has been approved by the college.",
    plain: "A placement has been approved by the college.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_rejected",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has not been approved by the college.",
    plain: "A placement has not been approved by the college.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_cancelled",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has been cancelled.",
    plain: "A placement has been cancelled.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_in_progress",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” is now in progress.",
    plain: "A placement is now in progress.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_paused",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has been paused.",
    plain: "A placement has been paused.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_complete",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has been marked as complete.",
    plain: "A placement has been marked as complete.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "placement_ended_early",
    payload: { placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "The placement “Workshop assistant” has ended early.",
    plain: "A placement has ended early.",
    link: PLACEMENT_PAGE,
  },
  {
    kind: "listing_paused",
    payload: { listing_id: LISTING },
    viewer: EMPLOYER,
    named: "T-Placement has paused your listing “Junior CAD technician”.",
    plain: "T-Placement has paused one of your listings.",
    link: LISTING_PAGE,
  },
  {
    kind: "listing_pause_lifted",
    payload: { listing_id: LISTING },
    viewer: EMPLOYER,
    named: "T-Placement has made your listing “Junior CAD technician” live again.",
    plain: "T-Placement has made one of your listings live again.",
    link: LISTING_PAGE,
  },
  {
    kind: "listing_closed",
    payload: { listing_id: LISTING },
    viewer: EMPLOYER,
    named: "T-Placement has closed your listing “Junior CAD technician”.",
    plain: "T-Placement has closed one of your listings.",
    link: LISTING_PAGE,
  },
  {
    kind: "listing_reopened",
    payload: { listing_id: LISTING },
    viewer: EMPLOYER,
    named: "A place has come free on your listing “Junior CAD technician”. It is paused until you make it live again.",
    plain: "A place has come free on one of your listings. It is paused until you make it live again.",
    link: LISTING_PAGE,
  },
  {
    kind: "organisation_verified",
    payload: { organisation_id: ORG },
    viewer: EMPLOYER,
    named: "T-Placement has verified Test Engineering Ltd.",
    plain: "T-Placement has verified your organisation.",
    link: CHECKS_PAGE,
  },
  {
    kind: "organisation_rejected",
    payload: { organisation_id: ORG },
    viewer: EMPLOYER,
    named: "T-Placement has not verified Test Engineering Ltd.",
    plain: "T-Placement has not verified your organisation.",
    link: CHECKS_PAGE,
  },
  {
    kind: "organisation_suspended",
    payload: { organisation_id: ORG },
    viewer: EMPLOYER,
    named: "T-Placement has suspended Test Engineering Ltd.",
    plain: "T-Placement has suspended your organisation.",
    link: CHECKS_PAGE,
  },
  {
    kind: "organisation_pending",
    payload: { organisation_id: ORG },
    viewer: EMPLOYER,
    named: "Test Engineering Ltd is waiting to be verified.",
    plain: "Your organisation is waiting to be verified.",
    link: CHECKS_PAGE,
  },
  {
    kind: "document_checked",
    payload: { document_id: DOCUMENT, kind: "insurance" },
    viewer: EMPLOYER,
    named: "T-Placement has checked your employer's liability insurance.",
    plain: "T-Placement has checked your employer's liability insurance.",
    link: CHECKS_PAGE,
  },
  {
    kind: "message_received",
    payload: { thread_id: THREAD, application_id: APPLICATION },
    viewer: EMPLOYER,
    named: "You have a new message about the application for “Junior CAD technician”.",
    plain: "You have a new message about an application.",
    link: APPLICATION_PAGE,
  },
  {
    kind: "message_received",
    payload: { thread_id: THREAD, placement_id: PLACEMENT },
    viewer: EMPLOYER,
    named: "You have a new message about the placement “Workshop assistant”.",
    plain: "You have a new message about a placement.",
    link: PLACEMENT_PAGE,
  },

  // To a student. Their pages are not built yet, so nothing links anywhere.
  {
    kind: "application_shortlisted",
    payload: { application_id: APPLICATION },
    viewer: STUDENT,
    named: "You have been shortlisted for “Junior CAD technician”.",
    plain: "You have been shortlisted for a placement.",
    link: NO_LINK,
  },
  {
    kind: "application_offered",
    payload: { application_id: APPLICATION },
    viewer: STUDENT,
    named: "You have been offered a placement: “Junior CAD technician”.",
    plain: "You have been offered a placement.",
    link: NO_LINK,
  },
  {
    kind: "application_rejected",
    payload: { application_id: APPLICATION },
    viewer: STUDENT,
    named: "Your application for “Junior CAD technician” was not successful.",
    plain: "One of your applications was not successful.",
    link: NO_LINK,
  },
  {
    kind: "hours_confirmed",
    payload: { placement_id: PLACEMENT, hours_log_id: GONE },
    viewer: STUDENT,
    named: "Hours you logged for “Workshop assistant” have been confirmed.",
    plain: "Hours you logged have been confirmed.",
    link: NO_LINK,
  },
  {
    kind: "hours_queried",
    payload: { placement_id: PLACEMENT, hours_log_id: GONE },
    viewer: STUDENT,
    named: "There is a question about hours you logged for “Workshop assistant”.",
    plain: "There is a question about hours you logged.",
    link: NO_LINK,
  },
  {
    kind: "college_link_confirmed",
    payload: {},
    viewer: STUDENT,
    named: "Your college has confirmed that you study there.",
    plain: "Your college has confirmed that you study there.",
    link: NO_LINK,
  },
  {
    kind: "college_link_rejected",
    payload: {},
    viewer: STUDENT,
    named: "Your college has not confirmed that you study there.",
    plain: "Your college has not confirmed that you study there.",
    link: NO_LINK,
  },
  {
    kind: "placement_approved",
    payload: { placement_id: PLACEMENT },
    viewer: STUDENT,
    named: "Your placement “Workshop assistant” has been approved by the college.",
    plain: "Your placement has been approved by the college.",
    link: NO_LINK,
  },
  {
    kind: "placement_paused",
    payload: { placement_id: PLACEMENT },
    viewer: STUDENT,
    named: "Your placement “Workshop assistant” has been paused.",
    plain: "Your placement has been paused.",
    link: NO_LINK,
  },

  // To a college's staff. No pages yet either.
  {
    kind: "student_link_requested",
    payload: { student_id: GONE },
    viewer: COLLEGE,
    named: "A student is waiting for your college to confirm that they study there.",
    plain: "A student is waiting for your college to confirm that they study there.",
    link: NO_LINK,
  },
  {
    kind: "placement_awaiting_approval",
    payload: { placement_id: PLACEMENT },
    viewer: COLLEGE,
    named: "The placement “Workshop assistant” is waiting for your college to approve it.",
    plain: "A placement is waiting for your college to approve it.",
    link: NO_LINK,
  },
  {
    kind: "placement_employer_suspended",
    payload: { placement_id: PLACEMENT, organisation_id: ORG },
    viewer: COLLEGE,
    named: "The placement “Workshop assistant” is with an employer that T-Placement has suspended.",
    plain: "A placement is with an employer that T-Placement has suspended.",
    link: NO_LINK,
  },
  {
    kind: "placement_auto_approved",
    payload: { placement_id: PLACEMENT },
    viewer: COLLEGE,
    named: "The placement “Workshop assistant” has been approved automatically.",
    plain: "A placement has been approved automatically.",
    link: NO_LINK,
  },
  {
    kind: "placement_complete",
    payload: { placement_id: PLACEMENT },
    viewer: COLLEGE,
    named: "The placement “Workshop assistant” has been marked as complete.",
    plain: "A placement has been marked as complete.",
    link: NO_LINK,
  },
  {
    kind: "report_raised",
    payload: { report_id: REPORT, category: "health_and_safety" },
    viewer: COLLEGE,
    named: "Someone has raised a concern about health and safety.",
    plain: "Someone has raised a concern about health and safety.",
    link: NO_LINK,
  },
  {
    kind: "organisation_verified",
    payload: { organisation_id: OTHER_ORG },
    viewer: COLLEGE,
    named: "T-Placement has verified Other Works Ltd.",
    plain: "T-Placement has verified your organisation.",
    link: NO_LINK,
  },

  // To T-Placement's own staff.
  {
    kind: "employer_signed_up",
    payload: { organisation_id: ORG },
    viewer: ADMIN,
    named: "Test Engineering Ltd has signed up as an employer.",
    plain: "A new employer has signed up.",
    link: EMPLOYER_FOR_ADMIN,
  },
  {
    kind: "organisation_without_admin",
    payload: { organisation_id: ORG },
    viewer: ADMIN,
    named: "Test Engineering Ltd has no admin. Nobody there can invite people or change roles.",
    plain: "An organisation has no admin. Nobody there can invite people or change roles.",
    link: EMPLOYER_FOR_ADMIN,
  },
  {
    kind: "organisation_resubmitted",
    payload: { organisation_id: ORG },
    viewer: ADMIN,
    named: "Test Engineering Ltd has asked to be checked again.",
    plain: "An employer has asked to be checked again.",
    link: EMPLOYER_FOR_ADMIN,
  },
  {
    kind: "message_received",
    payload: { thread_id: THREAD, placement_id: PLACEMENT },
    viewer: ADMIN,
    named: "You have a new message about the placement “Workshop assistant”.",
    plain: "You have a new message about a placement.",
    link: NO_LINK,
  },
];

group("what each kind of notification says", () => {
  it.each(CASES)("$kind, for a $viewer.role", ({ kind, payload, viewer, named, link }) => {
    expect(describe(kind, payload, viewer, KNOWN)).toEqual({ text: named, ...link });
  });

  it.each(CASES)("$kind without the name, when the $viewer.role cannot see the thing any more", ({ kind, payload, viewer, plain }) => {
    const described = describe(kind, payload, viewer, NOTHING_KNOWN);
    expect(described.text).toBe(plain);
    // With nothing to see, only the pages that need no lookup are linked.
    const needsNoLookUp = ["/employer/organisation/verification", "/admin/concerns"];
    expect(described.href === null || needsNoLookUp.includes(described.href)).toBe(true);
  });

  it("gives one sentence each: a capital at the start, a full stop at the end, nothing shouted", () => {
    for (const { kind, payload, viewer } of CASES) {
      for (const known of [KNOWN, NOTHING_KNOWN]) {
        const { text } = describe(kind, payload, viewer, known);
        expect(text, kind).toMatch(/^[A-Z].*\.$/);
        expect(text, kind).not.toMatch(/[!]|undefined|null|\[object/);
        expect(text.length, kind).toBeLessThan(140);
      }
    }
  });

  it("never falls back to the general sentence for a kind the database makes", () => {
    for (const { kind, payload, viewer } of CASES) {
      expect(describe(kind, payload, viewer, KNOWN).text, kind).not.toBe(GENERAL);
      expect(describe(kind, {}, viewer, NOTHING_KNOWN).text, kind).not.toBe(GENERAL);
    }
  });

  it("words each kind of document that has been checked", () => {
    const text = (kind: unknown) => describe("document_checked", { document_id: DOCUMENT, kind }, EMPLOYER, KNOWN).text;
    expect(text("insurance")).toBe("T-Placement has checked your employer's liability insurance.");
    expect(text("risk_assessment")).toBe("T-Placement has checked your risk assessment.");
    expect(text("agreement")).toBe("T-Placement has checked your agreement.");
    expect(text("other")).toBe("T-Placement has checked one of your documents.");
    for (const odd of [undefined, null, 7, "passport", "constructor", "__proto__", ["insurance"]]) {
      expect(text(odd)).toBe("T-Placement has checked one of your documents.");
    }
  });

  it("words each category of concern, and links T-Placement's staff to the list of concerns", () => {
    const told = (category: unknown) => describe("report_raised", { report_id: REPORT, category }, ADMIN, KNOWN);
    expect(told("safeguarding")).toEqual({ text: "Someone has raised a concern about safeguarding.", ...CONCERNS_PAGE });
    expect(told("conduct").text).toBe("Someone has raised a concern about behaviour or conduct.");
    expect(told("health_and_safety").text).toBe("Someone has raised a concern about health and safety.");
    expect(told("listing").text).toBe("Someone has raised a concern about a listing.");
    for (const odd of ["other", undefined, null, 3, "toString", "gossip"]) {
      expect(told(odd)).toEqual({ text: "Someone has raised a concern.", ...CONCERNS_PAGE });
    }
  });

  it("says only that there is a message when the payload does not say what it is about", () => {
    expect(describe("message_received", { thread_id: THREAD }, EMPLOYER, KNOWN)).toEqual({ text: "You have a new message.", ...NO_LINK });
    expect(describe("message_received", {}, STUDENT, KNOWN)).toEqual({ text: "You have a new message.", ...NO_LINK });
  });

  it("finds the listing's title through the application when the payload names no listing", () => {
    expect(describe("new_application", { application_id: APPLICATION }, EMPLOYER, KNOWN).text).toBe(
      "A student has applied for “Junior CAD technician”.",
    );
    const titleHidden: Known = { ...KNOWN, listings: new Map(), applications: new Map([[APPLICATION, { listingTitle: null }]]) };
    expect(describe("new_application", { application_id: APPLICATION, listing_id: LISTING }, EMPLOYER, titleHidden)).toEqual({
      text: "A student has applied for one of your listings.",
      ...APPLICATION_PAGE,
    });
  });

  it("never names a student", () => {
    for (const { kind, payload, viewer } of CASES) {
      const { text } = describe(kind, { ...payload, student_id: GONE, student_name: "Alex Student" }, viewer, KNOWN);
      expect(text, kind).not.toContain("Alex");
      expect(text, kind).not.toContain(GONE);
    }
  });

  it("puts a name in the sentence as it is, for the page to show as text", () => {
    const odd: Known = { ...KNOWN, listings: new Map([[LISTING, { title: '<script>alert("x")</script>', employerId: ORG }]]) };
    expect(describe("listing_paused", { listing_id: LISTING }, EMPLOYER, odd).text).toBe(
      'T-Placement has paused your listing “<script>alert("x")</script>”.',
    );
  });
});

group("where a notification leads", () => {
  it("is an employer's page only for a member of that employer", () => {
    for (const { kind, payload, viewer, link } of CASES.filter((one) => one.viewer === EMPLOYER)) {
      expect(describe(kind, payload, viewer, KNOWN).href, kind).toBe(link.href);
      for (const other of [ADMIN, STUDENT, COLLEGE, DFE, NEWCOMER, EMPLOYER_WITHOUT_ORGANISATION]) {
        expect(describe(kind, payload, other, KNOWN), `${kind} for ${String(other.role)}`).toMatchObject(NO_LINK);
      }
    }
  });

  it("leads to an organisation without an admin only when it is an employer, which has a page", () => {
    const college = "5d0c3f7e-2b1a-4c9d-8e7f-6a5b4c3d2e1f";
    const known: Known = { ...KNOWN, organisations: new Map([[college, { name: "Bedford Test College", type: "college" }]]) };
    expect(describe("organisation_without_admin", { organisation_id: college }, ADMIN, known)).toEqual({
      text: "Bedford Test College has no admin. Nobody there can invite people or change roles.",
      ...NO_LINK,
    });
  });

  it("is one of T-Placement's own pages only for its staff", () => {
    for (const kind of ["employer_signed_up", "organisation_resubmitted", "organisation_without_admin"]) {
      expect(describe(kind, { organisation_id: ORG }, ADMIN, KNOWN)).toMatchObject(EMPLOYER_FOR_ADMIN);
      for (const other of [EMPLOYER, STUDENT, COLLEGE, DFE, NEWCOMER]) {
        expect(describe(kind, { organisation_id: ORG }, other, KNOWN)).toMatchObject(NO_LINK);
      }
    }
    for (const other of [EMPLOYER, STUDENT, COLLEGE, DFE, NEWCOMER]) {
      expect(describe("report_raised", { report_id: REPORT, category: "conduct" }, other, KNOWN)).toMatchObject(NO_LINK);
    }
  });

  it("is nowhere when the thing cannot be seen, even with a well-formed id", () => {
    expect(describe("new_application", { application_id: GONE, listing_id: GONE }, EMPLOYER, KNOWN)).toEqual({
      text: "A student has applied for one of your listings.",
      ...NO_LINK,
    });
    expect(describe("offer_accepted", { placement_id: GONE }, EMPLOYER, KNOWN)).toMatchObject(NO_LINK);
    expect(describe("listing_closed", { listing_id: GONE }, EMPLOYER, KNOWN)).toMatchObject(NO_LINK);
    expect(describe("employer_signed_up", { organisation_id: GONE }, ADMIN, KNOWN)).toEqual({
      text: "A new employer has signed up.",
      ...NO_LINK,
    });
  });

  it("is not another employer's listing, even one that anyone can see", () => {
    const theirs: Known = { ...KNOWN, listings: new Map([[LISTING, { title: "Junior CAD technician", employerId: OTHER_ORG }]]) };
    expect(describe("listing_paused", { listing_id: LISTING }, EMPLOYER, theirs)).toEqual({
      text: "T-Placement has paused your listing “Junior CAD technician”.",
      ...NO_LINK,
    });
  });

  it("is the checks page only for news of the person's own organisation", () => {
    expect(describe("organisation_suspended", { organisation_id: OTHER_ORG }, EMPLOYER, KNOWN)).toEqual({
      text: "T-Placement has suspended Other Works Ltd.",
      ...NO_LINK,
    });
    expect(describe("organisation_verified", {}, EMPLOYER, KNOWN)).toEqual({
      text: "T-Placement has verified your organisation.",
      ...NO_LINK,
    });
    expect(describe("organisation_verified", { organisation_id: ORG }, ADMIN, KNOWN)).toMatchObject(NO_LINK);
  });

  it("reads an id whatever its capitals", () => {
    expect(describe("offer_accepted", { placement_id: PLACEMENT.toUpperCase() }, EMPLOYER, KNOWN)).toEqual({
      text: "A student has accepted your offer for “Workshop assistant”.",
      ...PLACEMENT_PAGE,
    });
  });

  it("is only ever an address on this site made from a well-formed id", () => {
    const hostile: unknown[] = [
      "../../admin",
      "https://example.test/steal",
      "//example.test",
      `${PLACEMENT}/../../admin`,
      `${PLACEMENT}?notice=organisation-joined`,
      "javascript:alert(1)",
      `${PLACEMENT} `,
      "1 or 1=1",
      42,
      true,
      null,
      [PLACEMENT],
      { id: PLACEMENT },
    ];
    const everyKind = [...new Set(CASES.map((one) => one.kind))];
    for (const kind of everyKind) {
      for (const value of hostile) {
        const payload = { listing_id: value, application_id: value, placement_id: value, organisation_id: value, kind: value, category: value };
        for (const viewer of EVERYONE) {
          const { text, href } = describe(kind, payload, viewer, KNOWN);
          expect(text).not.toBe("");
          if (href !== null) expect(["/employer/organisation/verification", "/admin/concerns"]).toContain(href);
        }
      }
    }
    // With good ids, every address is one of the few shapes this site has pages for.
    for (const { kind, payload } of CASES) {
      for (const viewer of EVERYONE) {
        const { href } = describe(kind, payload, viewer, KNOWN);
        if (href !== null) {
          expect(href).toMatch(
            /^\/(employer\/(applications|placements|listings)\/[0-9a-f-]{36}|employer\/organisation\/verification|admin\/employers\/[0-9a-f-]{36}|admin\/concerns)$/,
          );
        }
      }
    }
  });

  it("comes with words for its button, and never one without the other", () => {
    for (const { kind, payload } of CASES) {
      for (const viewer of EVERYONE) {
        for (const known of [KNOWN, NOTHING_KNOWN]) {
          const { href, linkText } = describe(kind, payload, viewer, known);
          expect(href === null, kind).toBe(linkText === null);
          if (linkText !== null) expect(linkText).toMatch(/^View /);
        }
      }
    }
  });
});

group("a kind or a payload that is not what was expected", () => {
  const NOTHING_SAID = { text: GENERAL, ...NO_LINK };

  it("gets a general sentence and no link for a kind nobody has worded", () => {
    for (const kind of ["", "something_new", "listing_live", "NEW_APPLICATION", "new_application ", "placement_", "organisation_", "🙂"]) {
      for (const viewer of EVERYONE) {
        expect(describe(kind, { application_id: APPLICATION, placement_id: PLACEMENT }, viewer, KNOWN), kind).toEqual(NOTHING_SAID);
      }
    }
  });

  it("is not fooled by the names every object has", () => {
    for (const kind of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
      expect(describe(kind, {}, EMPLOYER, KNOWN), kind).toEqual(NOTHING_SAID);
    }
    // The same names as fields of a payload are not ids.
    const payload = JSON.parse(`{"__proto__": {"placement_id": "${PLACEMENT}"}, "constructor": "${PLACEMENT}"}`) as unknown;
    expect(describe("offer_accepted", payload, EMPLOYER, KNOWN)).toEqual({
      text: "A student has accepted your offer of a placement.",
      ...NO_LINK,
    });
  });

  it("never throws, whatever the payload is", () => {
    const payloads: unknown[] = [undefined, null, "", "text", 0, 12, true, [], [PLACEMENT], () => PLACEMENT, new Map(), new Date(0), Symbol("x"), 10n];
    for (const { kind, viewer, plain } of CASES) {
      for (const payload of payloads) {
        const described = describe(kind, payload, viewer, KNOWN);
        // With no payload to go on, a kind with a name to give does without it.
        if (kind !== "document_checked" && kind !== "report_raised" && kind !== "message_received") expect(described.text, kind).toBe(plain);
        expect(typeof described.text).toBe("string");
      }
    }
    expect(describe("document_checked", null, EMPLOYER, KNOWN).text).toBe("T-Placement has checked one of your documents.");
    expect(describe("report_raised", null, ADMIN, KNOWN).text).toBe("Someone has raised a concern.");
    expect(describe("message_received", null, EMPLOYER, KNOWN).text).toBe("You have a new message.");
  });

  it("works with nothing looked up at all", () => {
    expect(describe("new_application", { application_id: APPLICATION }, EMPLOYER)).toEqual({
      text: "A student has applied for one of your listings.",
      ...NO_LINK,
    });
  });
});

group("the ids to look up before wording a page of notifications", () => {
  it("collects each id once, by what it is an id of", () => {
    expect(
      idsToLookUp([
        { application_id: APPLICATION, listing_id: LISTING },
        { application_id: APPLICATION },
        { placement_id: PLACEMENT },
        { thread_id: THREAD, placement_id: PLACEMENT.toUpperCase() },
        { organisation_id: ORG },
        { organisation_id: OTHER_ORG },
        { document_id: DOCUMENT, kind: "insurance" },
        { report_id: REPORT, category: "conduct" },
        {},
      ]),
    ).toEqual({ listings: [LISTING], applications: [APPLICATION], placements: [PLACEMENT], organisations: [ORG, OTHER_ORG] });
  });

  it("asks for nothing when there is nothing, or nothing shaped like an id", () => {
    const nothing = { listings: [], applications: [], placements: [], organisations: [] };
    expect(idsToLookUp([])).toEqual(nothing);
    expect(
      idsToLookUp([null, undefined, "x", 4, [], [{ listing_id: LISTING }], { listing_id: "abc" }, { placement_id: 7 }, { organisation_id: `${ORG}'--` }]),
    ).toEqual(nothing);
  });

  it("never asks for a student", () => {
    expect(idsToLookUp([{ student_id: GONE }])).toEqual({ listings: [], applications: [], placements: [], organisations: [] });
  });
});

group("the words around the list", () => {
  it("counts unread notifications in plain words", () => {
    expect(unreadSummary(0)).toBe("You have no unread notifications.");
    expect(unreadSummary(1)).toBe("You have 1 unread notification.");
    expect(unreadSummary(2)).toBe("You have 2 unread notifications.");
    expect(unreadSummary(250)).toBe("You have 250 unread notifications.");
    expect(unreadSummary(-1)).toBe("You have no unread notifications.");
  });

  it("has a message for marking everything as read", () => {
    expect(NOTIFICATION_NOTICES["all-read"]).toBe("Your notifications have been marked as read.");
  });
});

// ---------------------------------------------------------------------------
// The database is where notifications are made. This reads the migrations and checks that
// every kind found there has words above, so a kind added later cannot go unworded.
// ---------------------------------------------------------------------------

function kindsInTheMigrations(): { whole: Set<string>; beginnings: Set<string> } {
  const folder = fileURLToPath(new URL("../../supabase/migrations/", import.meta.url));
  const sql = readdirSync(folder)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => readFileSync(`${folder}${name}`, "utf8"))
    .join("\n")
    // Comments can mention anything.
    .replace(/--.*$/gm, "");
  const whole = new Set<string>();
  const beginnings = new Set<string>();
  const makers = /(?:private\.notify(?:_org|_admins|_college_of)?\s*\(|insert into public\.notifications \(user_id, kind, payload\))([\s\S]*?);/g;
  for (const [, statement = ""] of sql.matchAll(makers)) {
    // The kind comes before the payload, and before the list of people in a trigger's insert.
    const upTo = [statement.indexOf("jsonb_build_object"), statement.search(/\bfrom\b/)].filter((at) => at >= 0);
    const kindPart = (upTo.length > 0 ? statement.slice(0, Math.min(...upTo)) : statement)
      // A value compared with, as in "case when p_status = 'live' then ...", is not a kind.
      .replace(/=\s*'[a-z_]+'/g, "");
    for (const [, literal = ""] of kindPart.matchAll(/'([a-z_]+)'/g)) {
      (literal.endsWith("_") ? beginnings : whole).add(literal);
    }
  }
  return { whole, beginnings };
}

group("the kinds the database makes", () => {
  const found = kindsInTheMigrations();
  const worded = new Set(CASES.map((one) => one.kind));

  // Kinds put together from a beginning and a status: 'placement_' || next_status.
  const BUILT: Record<string, string[]> = {
    college_link_: ["college_link_confirmed", "college_link_rejected"],
    organisation_: ["organisation_pending", "organisation_verified", "organisation_rejected", "organisation_suspended"],
    application_: ["application_shortlisted", "application_offered", "application_rejected"],
    placement_: [
      "placement_approved",
      "placement_rejected",
      "placement_cancelled",
      "placement_in_progress",
      "placement_paused",
      "placement_complete",
      "placement_ended_early",
    ],
    listing_: ["listing_paused", "listing_closed"],
  };

  it("are found by this test at all", () => {
    expect(found.whole.size).toBeGreaterThanOrEqual(14);
    expect(found.whole).toContain("new_application");
    expect(found.whole).toContain("message_received");
    expect(found.whole).toContain("report_raised");
    expect(found.whole).toContain("placement_auto_approved");
    expect(found.whole).toContain("hours_queried");
  });

  it("all have a sentence of their own", () => {
    for (const kind of found.whole) {
      expect(worded, `no test case for "${kind}"`).toContain(kind);
      expect(describe(kind, {}, EMPLOYER).text, kind).not.toBe(GENERAL);
    }
  });

  it("include no kind built from a beginning this test does not know", () => {
    expect([...found.beginnings].toSorted()).toEqual(Object.keys(BUILT).toSorted());
    for (const kind of Object.values(BUILT).flat()) {
      expect(worded, `no test case for "${kind}"`).toContain(kind);
      expect(describe(kind, {}, EMPLOYER).text, kind).not.toBe(GENERAL);
    }
  });
});
