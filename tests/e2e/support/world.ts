import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAccount, createAccountAt, createEmployer, newEmail, type Account, type Employer } from "./people";
import { adminClient, clientFor } from "./stack";

// The rest of the platform, for tests of the employer and admin screens.
//
// Students and colleges have no screens yet, and T-Placement's own admins and the colleges
// are set up by hand. So these helpers play their parts by calling the database as those
// people, the way their screens will: a student applies and accepts an offer, a college
// approves the placement, an admin verifies an employer. Nothing here goes round the rules
// except the three things only T-Placement can do by hand (make an admin, add a college,
// add its first member of staff).
//
// Everything is made up: @example.test addresses and invented names.

export type College = { id: string; name: string; emailDomain: string; staff: Account };
export type Student = Account & { collegeId: string };
export type Colleague = Account & { organisationId: string; organisationName: string };

type Failure = { message: string } | null;

// Waits for a database call and throws with a readable message if it was refused.
async function done<T>(what: string, call: PromiseLike<{ data: T; error: Failure }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

const clients = new Map<string, Promise<SupabaseClient>>();

// A database client signed in as this person, like the app has for them. Kept for the rest
// of the test file so each person signs in once.
export function actingAs(account: Pick<Account, "email" | "password">): Promise<SupabaseClient> {
  let client = clients.get(account.email);
  if (!client) {
    client = clientFor(account.email, account.password);
    clients.set(account.email, client);
  }
  return client;
}

// Dates are worked out in UTC, as the database does.
export function daysFromToday(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

const suffix = () => randomUUID().slice(0, 8);

// ---------------------------------------------------------------------------
// People and organisations that T-Placement sets up by hand
// ---------------------------------------------------------------------------

// One of T-Placement's own staff.
export async function createPlatformAdmin(label = "tp-admin"): Promise<Account> {
  const account = await createAccount(label, "Pat Admin");
  const rows = await done(
    "Could not make the account an admin",
    adminClient().from("profiles").update({ role: "admin" }).eq("id", account.id).select("id"),
  );
  if (rows?.length !== 1) throw new Error("Could not make the account an admin: no profile row");
  return account;
}

// A college that is already on T-Placement, with one member of staff. Students who sign up
// with an address at its email domain belong to it straight away. "manual" means its staff
// approve every placement; "auto_verified" approves placements with verified employers
// without anyone pressing a button.
export async function createCollege(
  label = "college",
  options: { approvalMode?: "manual" | "auto_verified"; name?: string } = {},
): Promise<College> {
  const tag = suffix();
  const name = options.name ?? `Test College ${tag}`;
  const emailDomain = `${label}-${tag}.example.test`;
  const admin = adminClient();

  const organisation = await done(
    "Could not create the college",
    admin
      .from("organisations")
      .insert({ type: "college", name, region: "east_of_england", town: "Bedford", status: "verified" })
      .select("id")
      .single(),
  );
  const id = (organisation as { id: string }).id;
  await done(
    "Could not save the college's settings",
    admin.from("colleges").insert({
      organisation_id: id,
      email_domains: [emailDomain],
      approval_mode: options.approvalMode ?? "manual",
    }),
  );

  const staff = await createAccountAt(`staff-${suffix()}@${emailDomain}`, "Chris College");
  await done("Could not set the staff role", admin.from("profiles").update({ role: "college" }).eq("id", staff.id));
  await done(
    "Could not add the member of staff to the college",
    admin.from("memberships").insert({ user_id: staff.id, organisation_id: id, role: "admin" }),
  );
  return { id, name, emailDomain, staff };
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

// A student at this college who has finished signing up. Their address is at the college's
// domain, so the college link is confirmed without anyone approving it.
export async function createStudent(
  college: College,
  fullName = "Alex Student",
  options: { routeId?: number; subject?: string } = {},
): Promise<Student> {
  const account = await createAccountAt(`student-${suffix()}@${college.emailDomain}`, fullName);
  const client = await actingAs(account);
  const link = await done(
    "The student could not finish signing up",
    client.rpc("complete_student_onboarding", {
      p_full_name: fullName,
      p_date_of_birth: "2009-05-01",
      p_college_id: college.id,
      p_route_id: options.routeId ?? 9,
      p_t_level_subject: options.subject ?? "Design and development for engineering and manufacturing",
      p_year_of_study: 1,
      p_postcode: "MK40 1AA",
    }),
  );
  if (link !== "confirmed") throw new Error(`The student's college link is ${String(link)}, not confirmed`);
  return { ...account, collegeId: college.id };
}

// ---------------------------------------------------------------------------
// Employers
// ---------------------------------------------------------------------------

// A few bytes that start the way a PDF does. Enough for an upload in a test.
export function tinyPdf(): Buffer {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
    "latin1",
  );
}

// Uploads a file for the employer and saves its document, as the employer's admin would on
// the checks page. Returns the document's id.
export async function addDocument(
  employer: Employer,
  kind: "insurance" | "risk_assessment",
  options: { expiresOn?: string | null; fileName?: string } = {},
): Promise<string> {
  const client = await actingAs(employer);
  const path = `${employer.organisationId}/${randomUUID()}.pdf`;
  await done(
    "Could not upload the file",
    client.storage.from("organisation-documents").upload(path, tinyPdf(), { contentType: "application/pdf", upsert: false }),
  );
  const row = await done(
    "Could not save the document",
    client
      .from("documents")
      .insert({
        organisation_id: employer.organisationId,
        kind,
        storage_path: path,
        file_name: options.fileName ?? (kind === "insurance" ? "insurance-certificate.pdf" : "risk-assessment.pdf"),
        expires_on: options.expiresOn ?? (kind === "insurance" ? daysFromToday(300) : null),
      })
      .select("id")
      .single(),
  );
  return (row as { id: string }).id;
}

export async function setSafeguardingLead(employer: Employer, name = "Jo Safeguard", email = "safeguarding@example.test") {
  const client = await actingAs(employer);
  const rows = await done(
    "Could not save the safeguarding lead",
    client
      .from("employers")
      .update({ safeguarding_lead_name: name, safeguarding_lead_email: email })
      .eq("organisation_id", employer.organisationId)
      .select("organisation_id"),
  );
  if (rows?.length !== 1) throw new Error("Could not save the safeguarding lead: nothing was changed");
}

// T-Placement's decision on an organisation: verified, rejected or suspended (the last two
// need a reason), or back to pending.
export async function setOrganisationStatus(
  admin: Account,
  organisationId: string,
  status: "pending" | "verified" | "rejected" | "suspended",
  note?: string,
) {
  const client = await actingAs(admin);
  if (status === "verified") {
    // An employer is verified against the details the admin has just read: the database
    // is given the two versions it saw and refuses if either has changed since.
    const seen = await done(
      "Could not read the employer",
      client.from("organisations").select("updated_at, employer:employers(updated_at)").eq("id", organisationId).single(),
    );
    // One employer row to one organisation, so PostgREST gives an object, not a list.
    const { updated_at: organisationVersion, employer } = seen as unknown as {
      updated_at: string;
      employer: { updated_at: string } | null;
    };
    await done(
      "Could not mark the organisation verified",
      client.rpc("admin_verify_employer", {
        p_organisation_id: organisationId,
        p_organisation_version: organisationVersion,
        p_employer_version: employer?.updated_at,
      }),
    );
    return;
  }
  await done(
    `Could not mark the organisation ${status}`,
    client.rpc("admin_set_organisation_status", { p_organisation_id: organisationId, p_status: status, p_note: note }),
  );
}

// T-Placement suspends a college (with its reason), or verifies it again. Colleges are set up
// by hand, and no page does this yet.
export async function setCollegeStatus(admin: Account, collegeId: string, status: "verified" | "suspended", note?: string) {
  const client = await actingAs(admin);
  await done(
    `Could not mark the college ${status}`,
    client.rpc("admin_set_organisation_status", { p_organisation_id: collegeId, p_status: status, p_note: note }),
  );
}

// Takes an employer through everything T-Placement asks for and has an admin verify it:
// a safeguarding lead, insurance that has been checked and a checked risk assessment.
export async function verifyEmployer(employer: Employer, admin: Account) {
  await setSafeguardingLead(employer);
  const insurance = await addDocument(employer, "insurance");
  const riskAssessment = await addDocument(employer, "risk_assessment");
  const client = await actingAs(admin);
  for (const document of [insurance, riskAssessment]) {
    await done("Could not mark the document as checked", client.rpc("admin_check_document", { p_document_id: document }));
  }
  await setOrganisationStatus(admin, employer.organisationId, "verified");
  return { insurance, riskAssessment };
}

// An employer that T-Placement has already verified, so it can publish listings.
export async function createVerifiedEmployer(
  label: string,
  organisationName = "Test Engineering Ltd",
  admin?: Account,
): Promise<Employer> {
  const employer = await createEmployer(label, organisationName);
  await verifyEmployer(employer, admin ?? (await createPlatformAdmin()));
  return employer;
}

// Someone else in the employer's organisation. In a verified organisation its admin invites
// them and they join, as on the site. An organisation that is not verified cannot invite
// anyone, so there the membership is made directly, the way T-Placement would add someone.
export async function addColleague(
  employer: Employer,
  label = "colleague",
  role: "member" | "admin" = "member",
  fullName = "Robin Colleague",
): Promise<Colleague> {
  const email = newEmail(label);
  const organisation = await done(
    "Could not read the organisation",
    adminClient().from("organisations").select("status").eq("id", employer.organisationId).single(),
  );
  if (organisation?.status !== "verified") {
    const account = await createAccountAt(email, fullName);
    const admin = adminClient();
    await done("Could not set the role", admin.from("profiles").update({ role: "employer" }).eq("id", account.id).select("id"));
    await done(
      "Could not add the colleague",
      admin.from("memberships").insert({ user_id: account.id, organisation_id: employer.organisationId, role }),
    );
    return { ...account, organisationId: employer.organisationId, organisationName: employer.organisationName };
  }
  const inviter = await actingAs(employer);
  await done(
    "Could not send the invitation",
    inviter.rpc("invite_to_organisation", {
      p_organisation_id: employer.organisationId,
      p_email: email,
      p_user_role: "employer",
      p_membership_role: role,
    }),
  );
  const account = await createAccountAt(email, fullName);
  const client = await actingAs(account);
  const waiting = await done("Could not look up the invitation", client.rpc("my_invitations"));
  const token = (waiting as { token: string }[] | null)?.[0]?.token;
  if (!token) throw new Error(`No invitation is waiting for ${email}`);
  await done("Could not accept the invitation", client.rpc("accept_invitation", { p_token: token }));
  return { ...account, organisationId: employer.organisationId, organisationName: employer.organisationName };
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

export type ListingFields = {
  title?: string;
  description?: string;
  route_id?: number | null;
  subjects?: string[];
  address_line1?: string | null;
  town?: string | null;
  postcode?: string | null;
  region?: string | null;
  remote_mode?: "on_site" | "hybrid" | "remote";
  places?: number;
  hours_total?: number;
  start_date?: string | null;
  end_date?: string | null;
  pattern?: "block" | "day_release" | "mixed" | null;
  closing_date?: string | null;
};

// A listing saved as a draft, complete enough to publish unless the test says otherwise.
// It started a month ago so that hours can be logged against a placement on it.
export async function createListing(employer: Pick<Employer, "email" | "password" | "organisationId">, fields: ListingFields = {}): Promise<string> {
  const client = await actingAs(employer);
  const row = await done(
    "Could not save the listing",
    client
      .from("listings")
      .insert({
        employer_id: employer.organisationId,
        title: "Electrical engineering placement",
        description:
          "Work alongside our maintenance engineers on panel wiring, testing and fault finding. You will have a named supervisor throughout.",
        route_id: 9,
        address_line1: "1 Test Street",
        town: "Bedford",
        postcode: "MK40 1AB",
        region: "east_of_england",
        places: 1,
        hours_total: 315,
        start_date: daysFromToday(-30),
        end_date: daysFromToday(90),
        pattern: "block",
        closing_date: daysFromToday(14),
        ...fields,
      })
      .select("id")
      .single(),
  );
  return (row as { id: string }).id;
}

export async function setListingStatus(
  actor: Pick<Account, "email" | "password">,
  listingId: string,
  status: "live" | "paused" | "closed",
) {
  const client = await actingAs(actor);
  await done(`Could not make the listing ${status}`, client.rpc("set_listing_status", { p_listing_id: listingId, p_status: status }));
}

// A listing students can see and apply to. The employer must already be verified.
export async function publishListing(employer: Pick<Employer, "email" | "password" | "organisationId">, fields: ListingFields = {}): Promise<string> {
  const listingId = await createListing(employer, fields);
  await setListingStatus(employer, listingId, "live");
  return listingId;
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export async function applyTo(
  student: Student,
  listingId: string,
  coverNote = "I enjoy practical work and would like to learn how a real maintenance team works.",
): Promise<string> {
  const client = await actingAs(student);
  const application = await done(
    "The student could not apply",
    client.rpc("apply_to_listing", { p_listing_id: listingId, p_cover_note: coverNote }),
  );
  return application as string;
}

export async function withdrawApplication(student: Student, applicationId: string) {
  const client = await actingAs(student);
  await done("The student could not withdraw", client.rpc("withdraw_application", { p_application_id: applicationId }));
}

// The employer's decision on an application (a reason is needed for "rejected").
export async function setApplicationStatus(
  actor: Pick<Account, "email" | "password">,
  applicationId: string,
  status: "shortlisted" | "offered" | "rejected",
  reason?: string,
) {
  const client = await actingAs(actor);
  await done(
    `Could not mark the application ${status}`,
    client.rpc("set_application_status", { p_application_id: applicationId, p_status: status, p_reason: reason }),
  );
}

// The student accepts an offer, which creates the placement. Returns the placement's id.
export async function acceptOffer(student: Student, applicationId: string): Promise<string> {
  const client = await actingAs(student);
  const placement = await done("The student could not accept the offer", client.rpc("accept_offer", { p_application_id: applicationId }));
  return placement as string;
}

// ---------------------------------------------------------------------------
// Placements and hours
// ---------------------------------------------------------------------------

// The college's decision on a placement that is waiting for approval.
export async function decidePlacement(college: College, placementId: string, approve = true, reason?: string) {
  const client = await actingAs(college.staff);
  await done(
    "The college could not decide on the placement",
    client.rpc("decide_placement", { p_placement_id: placementId, p_approve: approve, p_reason: reason }),
  );
}

export async function setPlacementStatus(
  actor: Pick<Account, "email" | "password">,
  placementId: string,
  status: "in_progress" | "paused" | "complete" | "ended_early" | "cancelled",
  reason?: string,
) {
  const client = await actingAs(actor);
  await done(
    `Could not mark the placement ${status}`,
    client.rpc("set_placement_status", { p_placement_id: placementId, p_status: status, p_reason: reason }),
  );
}

// The student logs hours for one day (yesterday unless the test says otherwise). The
// placement must be in progress. Returns the id of the hours entry.
// The hours logged for one day, as the database holds them.
export async function storedHours(hoursLogId: string): Promise<number> {
  const { data, error } = await adminClient().from("hours_logs").select("hours").eq("id", hoursLogId).single();
  if (error) throw new Error(`Could not read the hours: ${error.message}`);
  return Number((data as { hours: number }).hours);
}

export async function logHours(
  student: Student,
  placementId: string,
  options: { hours?: number; daysAgo?: number; note?: string } = {},
): Promise<string> {
  const client = await actingAs(student);
  const entry = await done(
    "The student could not log hours",
    client.rpc("log_hours", {
      p_placement_id: placementId,
      p_work_date: daysFromToday(-(options.daysAgo ?? 1)),
      p_hours: options.hours ?? 7,
      p_note: options.note,
    }),
  );
  return entry as string;
}

export async function placementStatus(placementId: string): Promise<string> {
  const row = await done(
    "Could not read the placement",
    adminClient().from("placements").select("status").eq("id", placementId).single(),
  );
  return (row as { status: string }).status;
}

// The whole journey to a placement: the student applies to a live listing (a new one unless
// given), the employer makes an offer, the student accepts, the college approves, and,
// unless `start` is false, the employer confirms it has started.
export async function placeStudent(world: {
  employer: Employer;
  college: College;
  student: Student;
  listingId?: string;
  listing?: ListingFields;
  start?: boolean;
}): Promise<{ listingId: string; applicationId: string; placementId: string }> {
  const listingId = world.listingId ?? (await publishListing(world.employer, world.listing));
  const applicationId = await applyTo(world.student, listingId);
  await setApplicationStatus(world.employer, applicationId, "offered");
  const placementId = await acceptOffer(world.student, applicationId);
  if ((await placementStatus(placementId)) === "awaiting_approval") await decidePlacement(world.college, placementId);
  await approvedDaysAgo(placementId, 365);
  if (world.start !== false) await setPlacementStatus(world.employer, placementId, "in_progress");
  return { listingId, applicationId, placementId };
}

// Hours can only be logged for days from the college's approval on, and tests log days in
// the past. So the approval is moved back, as if the college had approved that long ago.
export async function approvedDaysAgo(placementId: string, days: number) {
  const when = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await adminClient()
    .from("placements")
    .update({ college_decided_at: when })
    .eq("id", placementId)
    .select("id");
  if (error || data?.length !== 1) throw new Error(`Could not move the approval back: ${error?.message ?? "no such placement"}`);
}

// ---------------------------------------------------------------------------
// Messages and concerns
// ---------------------------------------------------------------------------

// Every application and every placement has one message thread.
export async function threadFor(about: { applicationId: string } | { placementId: string }): Promise<string> {
  const [column, value] = "applicationId" in about ? ["application_id", about.applicationId] : ["placement_id", about.placementId];
  const row = await done(
    "Could not find the message thread",
    adminClient().from("message_threads").select("id").eq(column, value).single(),
  );
  return (row as { id: string }).id;
}

// Many messages, written straight into the database a second apart, the last one just now.
// The database refuses more than 10 a minute from one person, and a test of a long thread or
// a long list of conversations needs more than that.
export async function addManyMessages(messages: { from: Pick<Account, "id">; threadId: string; body: string }[]) {
  const now = Date.now();
  await done(
    "Could not add the messages",
    adminClient()
      .from("messages")
      .insert(
        messages.map((message, index) => ({
          thread_id: message.threadId,
          sender_id: message.from.id,
          body: message.body,
          created_at: new Date(now - (messages.length - 1 - index) * 1000).toISOString(),
        })),
      ),
  );
}

export async function sendMessage(from: Pick<Account, "email" | "password">, threadId: string, body: string) {
  const client = await actingAs(from);
  await done("Could not send the message", client.from("messages").insert({ thread_id: threadId, body }));
}

// Someone reports a concern about a placement or a listing they can see.
// Many concerns from one person, written straight into the database: the database refuses
// more than 20 in ten minutes from one account, and a test of paging needs more than that.
export async function addManyConcerns(from: Pick<Account, "id">, bodies: string[]) {
  await done(
    "Could not add the concerns",
    adminClient()
      .from("reports")
      .insert(bodies.map((body) => ({ raised_by: from.id, category: "other", body }))),
  );
}

// T-Placement deletes someone's account, the way it would from Supabase's dashboard. What
// they wrote on conversations that are not theirs stays, with no writer.
export async function deleteAccount(account: Pick<Account, "id">) {
  const { error } = await adminClient().auth.admin.deleteUser(account.id);
  if (error) throw new Error(`Could not delete the account: ${error.message}`);
}

// One concern about nothing in particular, written straight into the database. Gives its id.
// It can name the person it is about: with no placement or listing, that is one of
// T-Placement's admins (a concern about T-Placement itself) or someone the reporter deals with.
export async function addConcern(from: Pick<Account, "id">, body: string, about?: Pick<Account, "id">): Promise<string> {
  const row = await done(
    "Could not add the concern",
    adminClient()
      .from("reports")
      .insert({ raised_by: from.id, category: "other", body, about_user_id: about?.id ?? null })
      .select("id")
      .single(),
  );
  return (row as { id: string }).id;
}

// A concern as the database holds it.
type StoredConcern = { status: string; handled_by: string | null; handled_at: string | null };

export async function concernRow(reportId: string): Promise<StoredConcern> {
  const row = await done(
    "Could not read the concern",
    adminClient().from("reports").select("status, handled_by, handled_at").eq("id", reportId).single(),
  );
  if (!row) throw new Error("Could not read the concern: no row");
  return row as StoredConcern;
}

// Moves a concern on, the way the admin concerns page does. A refusal is thrown with the
// database's own words.
export async function setConcernStatus(
  person: Pick<Account, "email" | "password">,
  reportId: string,
  status: "open" | "investigating" | "closed",
) {
  const client = await actingAs(person);
  const { error } = await client.rpc("admin_set_report_status", { p_report_id: reportId, p_status: status });
  if (error) throw new Error(error.message);
}

export async function reportConcern(
  from: Pick<Account, "email" | "password">,
  concern: {
    placementId?: string;
    listingId?: string;
    category?: "safeguarding" | "conduct" | "health_and_safety" | "listing" | "other";
    body: string;
  },
) {
  const client = await actingAs(from);
  await done(
    "Could not report the concern",
    client.from("reports").insert({
      placement_id: concern.placementId ?? null,
      listing_id: concern.listingId ?? null,
      category: concern.category ?? "safeguarding",
      body: concern.body,
    }),
  );
}
