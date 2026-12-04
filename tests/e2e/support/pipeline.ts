import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { type Account, type Employer } from "./people";
import { adminClient } from "./stack";
import {
  actingAs,
  createPlatformAdmin,
  createVerifiedEmployer,
  daysFromToday,
  storedHours,
  type College,
  type Student,
} from "./world";

// Helpers for the tests of listings, applications, placements and messages.

let admin: Promise<Account> | undefined;

// One T-Placement admin for all the tests in a worker, so each test does not make its own.
export function sharedAdmin(): Promise<Account> {
  admin ??= createPlatformAdmin("pipeline-admin");
  return admin;
}

// An employer T-Placement has verified, so it can publish listings.
export async function verifiedEmployer(label: string, organisationName = "Test Engineering Ltd"): Promise<Employer> {
  return createVerifiedEmployer(label, organisationName, await sharedAdmin());
}

// A student moves to another college: they sign up again with its name, and wait for its
// staff to confirm them. Their address is not at the new college's own domain, so the link
// waits. What they started before stays. (Nobody can change college with a placement under
// way, and a student whose college has not confirmed them cannot apply or accept an offer.)
export async function moveToCollege(student: Student, college: College, fullName: string): Promise<Student> {
  const client = await actingAs(student);
  const { data, error } = await client.rpc("complete_student_onboarding", {
    p_full_name: fullName,
    p_date_of_birth: "2009-05-01",
    p_college_id: college.id,
    p_route_id: 7,
    p_t_level_subject: "Digital software development",
    p_year_of_study: 1,
    p_postcode: "MK40 1AA",
  });
  if (error) throw new Error(`The student could not move college: ${error.message}`);
  if (data !== "pending") throw new Error(`The student's college link is ${String(data)}, not pending`);
  return { ...student, collegeId: college.id };
}

type Row = Record<string, unknown>;

// Reads a row behind the app's back, to check what an action really did (or did not do).
async function readRow(table: string, id: string): Promise<Row | null> {
  const { data, error } = await adminClient().from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not read ${table} ${id}: ${error.message}`);
  return data as Row | null;
}

export const listingRow = (id: string) => readRow("listings", id);

// Whether T-Placement's pause on a listing stands, so that only T-Placement can make it live
// again. It outlasts the listing closing because every place was taken: the listing then
// reopens paused when a place comes free.
export async function tplacementPauseStands(listingId: string): Promise<boolean> {
  const { data, error } = await adminClient().from("listing_pauses").select("listing_id").eq("listing_id", listingId);
  if (error) throw new Error(`Could not read T-Placement's pauses: ${error.message}`);
  return data.length === 1;
}

// Whether a listing is paused, and by T-Placement, as the app shows it.
export async function pausedByTplacement(listingId: string): Promise<boolean> {
  return (await listingRow(listingId))?.status === "paused" && (await tplacementPauseStands(listingId));
}
export const applicationRow = (id: string) => readRow("applications", id);
export const placementRow = (id: string) => readRow("placements", id);
export const hoursRow = (id: string) => readRow("hours_logs", id);

// A placement the student arranged for themselves with an employer that is on T-Placement.
// It has no listing and no application behind it, and waits for the college like any other.
export async function logSelfFoundPlacement(
  student: Student,
  employer: Pick<Employer, "organisationId">,
  options: { roleTitle?: string; hoursTarget?: number } = {},
): Promise<string> {
  const client = await actingAs(student);
  const { data, error } = await client.rpc("log_self_found_placement", {
    p_role_title: options.roleTitle ?? "Workshop assistant",
    p_start_date: daysFromToday(-30),
    p_end_date: daysFromToday(90),
    p_employer_id: employer.organisationId,
    p_hours_target: options.hoursTarget ?? 315,
  });
  if (error) throw new Error(`The student could not log the placement: ${error.message}`);
  return data as string;
}

// Someone at the employer confirms a day's hours, or asks the student to check them, behind
// the app's back (a colleague working at the same moment, for example).
export async function reviewHours(actor: Pick<Account, "email" | "password">, hoursId: string, note?: string) {
  const client = await actingAs(actor);
  const { error } = await client.rpc("review_hours", {
    p_hours_log_id: hoursId,
    p_confirm: note === undefined,
    p_note: note,
    p_expected_hours: await storedHours(hoursId),
  });
  if (error) throw new Error(`Could not review the hours: ${error.message}`);
}

// Every concern raised about a placement, oldest first.
export async function reportsAbout(placementId: string): Promise<Row[]> {
  const { data, error } = await adminClient().from("reports").select("*").eq("placement_id", placementId).order("created_at");
  if (error) throw new Error(`Could not read the reports: ${error.message}`);
  return data as Row[];
}

// The hours logged against a placement, earliest day first.
export async function hoursOn(placementId: string): Promise<Row[]> {
  const { data, error } = await adminClient().from("hours_logs").select("*").eq("placement_id", placementId).order("work_date");
  if (error) throw new Error(`Could not read the hours: ${error.message}`);
  return data as Row[];
}

// The ids of an organisation's listings, newest first.
export async function listingIds(organisationId: string): Promise<string[]> {
  const { data, error } = await adminClient()
    .from("listings")
    .select("id")
    .eq("employer_id", organisationId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not read the listings: ${error.message}`);
  return (data as { id: string }[]).map((row) => row.id);
}

// Everything said on a thread, oldest first.
export async function messagesOn(threadId: string): Promise<{ sender_id: string; body: string }[]> {
  const { data, error } = await adminClient()
    .from("messages")
    .select("sender_id, body")
    .eq("thread_id", threadId)
    .order("created_at");
  if (error) throw new Error(`Could not read the messages: ${error.message}`);
  return data as { sender_id: string; body: string }[];
}

// A long conversation, written in one go behind the app's back: `count` messages from one
// person on one thread, all sent at the same moment.
export async function manyMessages(threadId: string, senderId: string, count: number, body = "An earlier word.") {
  const rows = Array.from({ length: count }, () => ({ thread_id: threadId, sender_id: senderId, body }));
  const { error } = await adminClient().from("messages").insert(rows);
  if (error) throw new Error(`Could not write the messages: ${error.message}`);
}

// The organisation's admin invites someone who has not joined yet. Returns their address.
export async function inviteColleague(employer: Employer, label = "invited"): Promise<string> {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  const client = await actingAs(employer);
  const { error } = await client.rpc("invite_to_organisation", {
    p_organisation_id: employer.organisationId,
    p_email: email,
    p_user_role: "employer",
    p_membership_role: "member",
  });
  if (error) throw new Error(`Could not send the invitation: ${error.message}`);
  return email;
}

// A person's notifications of one kind: how many there are and how many are unread. A
// T-Placement admin is told of things in every organisation while other tests run, so theirs
// are counted about one thing only: `about` is matched against the payload.
export async function notificationsFor(
  userId: string,
  kind: string,
  about: Record<string, string> = {},
): Promise<{ total: number; unread: number }> {
  let query = adminClient().from("notifications").select("read_at").eq("user_id", userId).eq("kind", kind);
  for (const [key, value] of Object.entries(about)) query = query.eq(`payload->>${key}`, value);
  const { data, error } = await query;
  if (error) throw new Error(`Could not read the notifications: ${error.message}`);
  const rows = data as { read_at: string | null }[];
  return { total: rows.length, unread: rows.filter((row) => row.read_at === null).length };
}

// Everyone who was sent a notification about one report, each with their role. Counting a
// T-Placement admin's notifications would not do: every admin is told of every report, and
// other tests are sending reports at the same moment.
export async function toldOfReport(reportId: string): Promise<{ userId: string; role: string }[]> {
  const { data, error } = await adminClient()
    .from("notifications")
    .select("user_id, profile:profiles(role)")
    .eq("kind", "report_raised")
    .eq("payload->>report_id", reportId);
  if (error) throw new Error(`Could not read who was told of the report: ${error.message}`);
  return (data as unknown as { user_id: string; profile: { role: string } | null }[]).map((row) => ({
    userId: row.user_id,
    role: row.profile?.role ?? "unknown",
  }));
}

// How many unread notifications a person has: the number beside "Notifications" in the header.
export async function unreadCount(userId: string): Promise<number> {
  const { count, error } = await adminClient()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("read_at", null);
  if (error) throw new Error(`Could not count the notifications: ${error.message}`);
  return count ?? 0;
}

// The "Notifications" link in the header, which carries the unread count.
export const notificationsLink = (page: Page) => page.getByRole("banner").getByRole("link", { name: /^Notifications/ });

// A card on a page, found by its heading.
export const cardCalled = (page: Page, heading: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: heading }) });

// The page people get for an address that does not exist, or that is not theirs to see.
export async function expectPageNotFound(page: Page) {
  await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();
}

// Changes a hidden field in every form on the page, the way someone meddling with the page
// would. The forms carry the id of the thing they act on in a hidden field, so this is how
// a test asks an action to act on something that is not the person's own.
export async function setHiddenField(page: Page, name: string, value: string) {
  const fields = page.locator(`input[type="hidden"][name="${name}"]`);
  expect(await fields.count()).toBeGreaterThan(0);
  await fields.evaluateAll((inputs, newValue) => {
    for (const input of inputs) (input as HTMLInputElement).value = newValue;
  }, value);
}

// A signed-out visitor asking for a private page is sent to sign in, and brought back after.
export async function expectSentToSignIn(page: Page, path: string) {
  await page.goto(path);
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
}

export const alertSaying = (page: Page, text: string | RegExp) => page.getByRole("alert").filter({ hasText: text });

// A date from the database (2027-01-18) as the site writes it: "18 January 2027".
export function longDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}
