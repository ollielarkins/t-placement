import { randomUUID } from "node:crypto";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { createAccountAt, createEmployer, signIn, type Account, type Employer } from "./people";
import { adminClient } from "./stack";
import { actingAs, addDocument, setSafeguardingLead, storedHours, tinyPdf } from "./world";

// Helpers for the tests of checks and documents, the team pages and T-Placement's own
// admin pages. Everything here is made up: no real files, people or organisations.

// ---------------------------------------------------------------------------
// Small files, made in the test
// ---------------------------------------------------------------------------

export type TestFile = { name: string; mimeType: string; buffer: Buffer };

export const TEN_MB = 10 * 1024 * 1024;

const PDF_START = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

// A file that starts the way a PDF does. `size` pads it to an exact number of bytes.
export function pdfFile(name = "insurance-certificate.pdf", size?: number): TestFile {
  const start = Buffer.from(PDF_START, "latin1");
  const buffer = size === undefined ? start : Buffer.concat([start, Buffer.alloc(Math.max(0, size - start.length), 0x20)]);
  return { name, mimeType: "application/pdf", buffer };
}

// A real PNG, one pixel across.
export function pngFile(name = "scan.png"): TestFile {
  const buffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  return { name, mimeType: "image/png", buffer };
}

// The first and last bytes of a JPEG with a little in between.
export function jpgFile(name = "photo.jpg"): TestFile {
  const buffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.alloc(64, 0x00),
    Buffer.from([0xff, 0xd9]),
  ]);
  return { name, mimeType: "image/jpeg", buffer };
}

// Plain words in a file that claims, by its name and type, to be something else.
export function textFileNamed(name: string, mimeType = "application/pdf"): TestFile {
  return { name, mimeType, buffer: Buffer.from("This is not really a PDF. It is a text file with a new name.\n", "utf8") };
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

// A second browser, signed in as someone else, for stories with two people in them.
export async function signedInAs(browser: Browser, account: Pick<Account, "email">): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account.email);
  return page;
}

// An organisation admin makes a colleague a plain member (or an admin again), the way the
// team page will.
export async function setColleagueRole(
  admin: Pick<Account, "email" | "password">,
  organisationId: string,
  colleague: Pick<Account, "id">,
  role: "member" | "admin",
) {
  const client = await actingAs(admin);
  const { error } = await client.rpc("set_membership_role", {
    p_organisation_id: organisationId,
    p_user_id: colleague.id,
    p_role: role,
  });
  if (error) throw new Error(`Could not change the colleague's role: ${error.message}`);
}

// Takes away a T-Placement admin's access, as would be done by hand when someone leaves.
export async function removePlatformAdmin(account: Pick<Account, "id">) {
  const { data, error } = await adminClient().from("profiles").update({ role: null }).eq("id", account.id).select("id");
  if (error || data?.length !== 1) throw new Error(`Could not remove the admin role: ${error?.message ?? "no profile row"}`);
}

// A name no other test is using, so a row can be found in a list that every test adds to.
export function uniqueName(prefix: string): string {
  return `${prefix} ${randomUUID().slice(0, 8)} Ltd`;
}

// An employer that has given everything and had both documents checked, but has not been
// verified yet: the moment just before an admin decides.
export async function createReadyEmployer(label: string, organisationName: string, admin: Pick<Account, "email" | "password">) {
  const employer = await createEmployer(label, organisationName);
  await setSafeguardingLead(employer);
  const insurance = await addDocument(employer, "insurance");
  const riskAssessment = await addDocument(employer, "risk_assessment");
  await checkDocument(admin, insurance);
  await checkDocument(admin, riskAssessment);
  return { employer, insurance, riskAssessment };
}

// The employer changes its own name, as its admin can on the edit page until it is verified.
export async function renameOrganisation(employer: Pick<Employer, "email" | "password" | "organisationId">, name: string) {
  const client = await actingAs(employer);
  const { data, error } = await client.from("organisations").update({ name }).eq("id", employer.organisationId).select("id");
  if (error || data?.length !== 1) throw new Error(`Could not rename the organisation: ${error?.message ?? "nothing was changed"}`);
}

// A T-Placement admin marks a document as checked, the way the admin pages do. For
// insurance, `expiresOn` corrects the date the employer gave.
export async function checkDocument(admin: Pick<Account, "email" | "password">, documentId: string, expiresOn?: string) {
  const client = await actingAs(admin);
  const { error } = await client.rpc("admin_check_document", { p_document_id: documentId, p_expires_on: expiresOn });
  if (error) throw new Error(`Could not mark the document as checked: ${error.message}`);
}

// Time passing. Insurance can only be uploaded and checked with a date that has not passed,
// so a test about insurance that has run out moves the date afterwards.
export async function setInsuranceExpiry(documentId: string, expiresOn: string) {
  const { data, error } = await adminClient().from("documents").update({ expires_on: expiresOn }).eq("id", documentId).select("id");
  if (error || data?.length !== 1) throw new Error(`Could not change the expiry date: ${error?.message ?? "no such document"}`);
}

// ---------------------------------------------------------------------------
// The team: members and invitations
// ---------------------------------------------------------------------------

export type StoredInvitation = {
  id: string;
  email: string;
  membership_role: string | null;
  token: string;
  expires_at: string;
  accepted_at: string | null;
};

// Every invitation an organisation has made that is still in the database, oldest first.
export async function invitationsOf(organisationId: string): Promise<StoredInvitation[]> {
  const { data, error } = await adminClient()
    .from("invitations")
    .select("id, email, membership_role, token, expires_at, accepted_at")
    .eq("organisation_id", organisationId)
    .order("created_at");
  if (error) throw new Error(`Could not read the invitations: ${error.message}`);
  return data as StoredInvitation[];
}

// An organisation admin invites an address, the way the team page does. Returns the
// invitation with its token, which is what the link to send carries.
export async function invite(
  admin: Pick<Account, "email" | "password">,
  organisationId: string,
  email: string,
  role: "member" | "admin" = "member",
): Promise<StoredInvitation> {
  const client = await actingAs(admin);
  const { data, error } = await client.rpc("invite_to_organisation", {
    p_organisation_id: organisationId,
    p_email: email,
    p_user_role: "employer",
    p_membership_role: role,
  });
  if (error) throw new Error(`Could not send the invitation: ${error.message}`);
  const invitation = (await invitationsOf(organisationId)).find((row) => row.id === data);
  if (!invitation) throw new Error("The invitation was made but cannot be read back");
  return invitation;
}

// Time passing: an invitation lasts 14 days, and a test cannot wait that long.
export async function expireInvitation(invitationId: string) {
  const past = new Date(Date.now() - 60_000).toISOString();
  const { data, error } = await adminClient().from("invitations").update({ expires_at: past }).eq("id", invitationId).select("id");
  if (error || data?.length !== 1) throw new Error(`Could not expire the invitation: ${error?.message ?? "no such invitation"}`);
}

// The invitations of an organisation that nobody has accepted yet, oldest first.
export async function waitingInvitationsOf(organisationId: string): Promise<StoredInvitation[]> {
  return (await invitationsOf(organisationId)).filter((invitation) => invitation.accepted_at === null);
}

// The person an invitation was sent to accepts it, the way the invitation page does.
export async function acceptInvitation(account: Pick<Account, "email" | "password">, token: string) {
  const client = await actingAs(account);
  const { error } = await client.rpc("accept_invitation", { p_token: token });
  if (error) throw new Error(`Could not accept the invitation: ${error.message}`);
}

// Fills an organisation's list of waiting invitations, written straight into the database:
// an organisation can have 100 at most, and making them one at a time would take too long.
export async function addManyInvitations(organisationId: string, invitedBy: Pick<Account, "id">, count: number) {
  const tag = randomUUID().slice(0, 8);
  const { error } = await adminClient()
    .from("invitations")
    .insert(
      Array.from({ length: count }, (_, index) => ({
        email: `waiting-${tag}-${String(index + 1).padStart(3, "0")}@example.test`,
        organisation_id: organisationId,
        user_role: "employer",
        membership_role: "member",
        invited_by: invitedBy.id,
      })),
    );
  if (error) throw new Error(`Could not add the invitations: ${error.message}`);
}

export type StoredMember = { user_id: string; role: string; joined_at: string };

// Who is in an organisation, with which role and since when, in the order they joined.
export async function membersOf(organisationId: string): Promise<StoredMember[]> {
  const { data, error } = await adminClient()
    .from("memberships")
    .select("user_id, role, created_at")
    .eq("organisation_id", organisationId)
    .order("created_at");
  if (error) throw new Error(`Could not read the members: ${error.message}`);
  return (data as { user_id: string; role: string; created_at: string }[]).map((row) => ({
    user_id: row.user_id,
    role: row.role,
    joined_at: row.created_at,
  }));
}

// Just who and which role, for comparing with what a test expects.
export async function rolesIn(organisationId: string): Promise<Record<string, string>> {
  return Object.fromEntries((await membersOf(organisationId)).map((member) => [member.user_id, member.role]));
}

// An organisation admin removes a colleague, the way the team page does.
export async function removeColleague(
  admin: Pick<Account, "email" | "password">,
  organisationId: string,
  colleague: Pick<Account, "id">,
) {
  const client = await actingAs(admin);
  const { data, error } = await client
    .from("memberships")
    .delete()
    .eq("organisation_id", organisationId)
    .eq("user_id", colleague.id)
    .select("user_id");
  if (error || data?.length !== 1) throw new Error(`Could not remove the colleague: ${error?.message ?? "nobody was removed"}`);
}

// Someone leaves their organisation, the way the team page does. A refusal is thrown with
// the database's own words, so a test can check them.
export async function leaveOrganisation(person: Pick<Account, "email" | "password">, organisationId: string) {
  const client = await actingAs(person);
  const { error } = await client.rpc("leave_organisation", { p_organisation_id: organisationId });
  if (error) throw new Error(error.message);
}

// Fills an organisation with this many more plain members, written straight into the
// database: inviting and joining fifty people one at a time would take the test minutes.
// For lists that have to run to a second page.
export async function addManyMembers(organisationId: string, count: number): Promise<Account[]> {
  const tag = randomUUID().slice(0, 8);
  const accounts: Account[] = [];
  for (let start = 0; start < count; start += 10) {
    const batch = Array.from({ length: Math.min(10, count - start) }, (_, index) => {
      const number = String(start + index + 1).padStart(2, "0");
      return createAccountAt(`crowd-${tag}-${number}@example.test`, `Crowd Member ${number}`);
    });
    accounts.push(...(await Promise.all(batch)));
  }
  const ids = accounts.map((account) => account.id);
  const admin = adminClient();
  const roles = await admin.from("profiles").update({ role: "employer" }).in("id", ids).select("id");
  if (roles.error || roles.data.length !== count) throw new Error(`Could not set the roles: ${roles.error?.message ?? "rows missing"}`);
  // Joined a second apart, starting just after now, so the order on the page is the order made.
  const now = Date.now();
  const joined = await admin.from("memberships").insert(
    ids.map((id, index) => ({
      user_id: id,
      organisation_id: organisationId,
      role: "member",
      created_at: new Date(now + (index + 1) * 1000).toISOString(),
    })),
  );
  if (joined.error) throw new Error(`Could not add the members: ${joined.error.message}`);
  return accounts;
}

// ---------------------------------------------------------------------------
// Joining by invitation
// ---------------------------------------------------------------------------

export type CollegeInvitation = { organisationId: string; organisationName: string; token: string; expires_at: string };

// Invitations from this many different colleges, all waiting for one address, written
// straight into the database: colleges are set up by T-Placement by hand, and no page lets
// their staff invite anyone yet. Made a second apart and returned oldest first.
export async function inviteFromColleges(
  email: string,
  count: number,
  as: "member" | "admin" | "student" = "member",
): Promise<CollegeInvitation[]> {
  const tag = randomUUID().slice(0, 8);
  const admin = adminClient();
  const names = Array.from({ length: count }, (_, index) => `Inviting College ${tag}-${String(index + 1).padStart(2, "0")}`);
  const organisations = await admin
    .from("organisations")
    .insert(names.map((name) => ({ type: "college", name, region: "east_of_england", town: "Bedford", status: "verified" })))
    .select("id, name");
  if (organisations.error) throw new Error(`Could not create the colleges: ${organisations.error.message}`);
  const colleges = (organisations.data as { id: string; name: string }[]).toSorted((a, b) => a.name.localeCompare(b.name));
  const settings = await admin.from("colleges").insert(colleges.map((college) => ({ organisation_id: college.id })));
  if (settings.error) throw new Error(`Could not save the colleges' settings: ${settings.error.message}`);

  const now = Date.now();
  const invitations = await admin
    .from("invitations")
    .insert(
      colleges.map((college, index) => ({
        email,
        organisation_id: college.id,
        user_role: as === "student" ? "student" : "college",
        membership_role: as === "student" ? null : as,
        created_at: new Date(now - (count - index) * 1000).toISOString(),
      })),
    )
    .select("organisation_id, token, expires_at");
  if (invitations.error) throw new Error(`Could not add the invitations: ${invitations.error.message}`);
  const made = invitations.data as { organisation_id: string; token: string; expires_at: string }[];
  return colleges.map((college) => {
    const invitation = made.find((row) => row.organisation_id === college.id);
    if (!invitation) throw new Error(`The invitation from ${college.name} cannot be read back`);
    return { organisationId: college.id, organisationName: college.name, token: invitation.token, expires_at: invitation.expires_at };
  });
}

// What the database holds about one person: the kind of account, and the organisations
// they belong to with their role in each.
export async function standingOf(account: Pick<Account, "id">): Promise<{ role: string | null; organisations: Record<string, string> }> {
  const admin = adminClient();
  const profile = await admin.from("profiles").select("role").eq("id", account.id).single();
  if (profile.error) throw new Error(`Could not read the profile: ${profile.error.message}`);
  const memberships = await admin.from("memberships").select("organisation_id, role").eq("user_id", account.id);
  if (memberships.error) throw new Error(`Could not read the memberships: ${memberships.error.message}`);
  return {
    role: (profile.data as { role: string | null }).role,
    organisations: Object.fromEntries(
      (memberships.data as { organisation_id: string; role: string }[]).map((row) => [row.organisation_id, row.role]),
    ),
  };
}

// An invitation as the database holds it now, or null once it has been cancelled.
export async function invitationWithToken(token: string): Promise<StoredInvitation | null> {
  const { data, error } = await adminClient()
    .from("invitations")
    .select("id, email, membership_role, token, expires_at, accepted_at")
    .eq("token", token)
    .maybeSingle();
  if (error) throw new Error(`Could not read the invitation: ${error.message}`);
  return data as StoredInvitation | null;
}

// An organisation admin cancels an invitation, the way the team page does.
export async function cancelInvitation(admin: Pick<Account, "email" | "password">, invitationId: string) {
  const client = await actingAs(admin);
  const { error } = await client.rpc("cancel_invitation", { p_invitation_id: invitationId });
  if (error) throw new Error(`Could not cancel the invitation: ${error.message}`);
}

// ---------------------------------------------------------------------------
// The organisation's folder in Storage
// ---------------------------------------------------------------------------

const BUCKET = "organisation-documents";

// Puts this many small files in the organisation's folder, as one of its members could
// with their own sign-in. No document points to them. Returns their paths for emptyFolder.
export async function fillFolder(employer: Pick<Employer, "email" | "password" | "organisationId">, count: number): Promise<string[]> {
  const client = await actingAs(employer);
  const paths = Array.from({ length: count }, () => `${employer.organisationId}/${randomUUID()}.pdf`);
  for (let start = 0; start < paths.length; start += 20) {
    const results = await Promise.all(
      paths
        .slice(start, start + 20)
        .map((path) => client.storage.from(BUCKET).upload(path, tinyPdf(), { contentType: "application/pdf", upsert: false })),
    );
    const failed = results.find((result) => result.error);
    if (failed?.error) throw new Error(`Could not fill the folder: ${failed.error.message}`);
  }
  return paths;
}

// Takes the files from fillFolder out again, so a test leaves the shared Storage as it found it.
export async function emptyFolder(paths: string[]) {
  for (let start = 0; start < paths.length; start += 100) {
    const { error } = await adminClient().storage.from(BUCKET).remove(paths.slice(start, start + 100));
    if (error) throw new Error(`Could not empty the folder: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Reading the database, to check what a page did (or did not do)
// ---------------------------------------------------------------------------

export type StoredDocument = {
  id: string;
  kind: string;
  file_name: string;
  storage_path: string;
  expires_on: string | null;
  checked_at: string | null;
};

export async function documentsOf(organisationId: string): Promise<StoredDocument[]> {
  const { data, error } = await adminClient()
    .from("documents")
    .select("id, kind, file_name, storage_path, expires_on, checked_at")
    .eq("organisation_id", organisationId)
    .order("created_at");
  if (error) throw new Error(`Could not read the documents: ${error.message}`);
  return data as StoredDocument[];
}

// The names of the files in an organisation's folder in Storage.
export async function storedFilesOf(organisationId: string): Promise<string[]> {
  return Object.keys(await storedFileTypes(organisationId));
}

// The same files with the type Storage holds for each: { "<id>.pdf": "application/pdf" }.
export async function storedFileTypes(organisationId: string): Promise<Record<string, string>> {
  const { data, error } = await adminClient().storage.from(BUCKET).list(organisationId, { limit: 1000 });
  if (error) throw new Error(`Could not list the files: ${error.message}`);
  return Object.fromEntries(data.map((file) => [file.name, String((file.metadata as { mimetype?: string } | null)?.mimetype)]));
}

export async function listingStatus(listingId: string): Promise<string> {
  const { data, error } = await adminClient().from("listings").select("status").eq("id", listingId).single();
  if (error) throw new Error(`Could not read the listing: ${error.message}`);
  return (data as { status: string }).status;
}

// How many rows a table holds, optionally only those matching some columns.
export async function countRows(table: "reports" | "organisations", match: Record<string, string> = {}): Promise<number> {
  const { count, error } = await adminClient().from(table).select("id", { count: "exact", head: true }).match(match);
  if (error) throw new Error(`Could not count ${table}: ${error.message}`);
  return count ?? 0;
}

// The notifications of one kind that a person has been sent.
export async function notificationsFor(account: Pick<Account, "id">, kind: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await adminClient().from("notifications").select("payload").eq("user_id", account.id).eq("kind", kind);
  if (error) throw new Error(`Could not read the notifications: ${error.message}`);
  return data.map((row) => row.payload as Record<string, unknown>);
}

export type StoredNotification = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

// Everything a person has been told, newest first, the order the notifications page uses.
export async function inboxOf(account: Pick<Account, "id">): Promise<StoredNotification[]> {
  const { data, error } = await adminClient()
    .from("notifications")
    .select("id, kind, payload, read_at, created_at")
    .eq("user_id", account.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error(`Could not read the notifications: ${error.message}`);
  return data as StoredNotification[];
}

// How many of a person's notifications are still unread.
export async function unreadCountOf(account: Pick<Account, "id">): Promise<number> {
  return (await inboxOf(account)).filter((notification) => notification.read_at === null).length;
}

// Notifications written straight into the database, for the cases no workflow makes: a
// long list, a kind the site has no words for, a payload that is not what it should be.
// The first in the list is the oldest; they are a second apart, the last one just now.
export async function addNotifications(
  account: Pick<Account, "id">,
  notifications: { kind: string; payload?: unknown; read?: boolean }[],
): Promise<StoredNotification[]> {
  const now = Date.now();
  const { data, error } = await adminClient()
    .from("notifications")
    .insert(
      notifications.map((notification, index) => {
        const created = new Date(now - (notifications.length - 1 - index) * 1000).toISOString();
        return {
          user_id: account.id,
          kind: notification.kind,
          payload: notification.payload ?? {},
          created_at: created,
          read_at: notification.read ? created : null,
        };
      }),
    )
    .select("id, kind, payload, read_at, created_at");
  if (error) throw new Error(`Could not add the notifications: ${error.message}`);
  return (data as StoredNotification[]).toSorted((a, b) => a.created_at.localeCompare(b.created_at));
}

// A rejected employer's admin asks T-Placement to look again, the way the checks page does.
export async function resubmitOrganisation(employer: Pick<Employer, "email" | "password" | "organisationId">) {
  const client = await actingAs(employer);
  const { error } = await client.rpc("resubmit_organisation", { p_organisation_id: employer.organisationId });
  if (error) throw new Error(`Could not send the organisation for checking again: ${error.message}`);
}

// The employer confirms a day's hours, as they stand: the database confirms only the hours
// the page showed, so they are read first.
export async function confirmHours(employer: Pick<Account, "email" | "password">, hoursLogId: string) {
  const client = await actingAs(employer);
  const { error } = await client.rpc("review_hours", {
    p_hours_log_id: hoursLogId,
    p_confirm: true,
    p_expected_hours: await storedHours(hoursLogId),
  });
  if (error) throw new Error(`Could not confirm the hours: ${error.message}`);
}


// An organisation as it is stored. The reason T-Placement gave for its status is kept in a
// table of its own, read with it and given back as `status_note`.
export async function organisationRow(organisationId: string) {
  const { data, error } = await adminClient()
    .from("organisations")
    .select("name, status, verified_at, status_notes:organisation_status_notes(note), employer:employers(companies_house_number, charity_number, safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone, insurance_expires_on, risk_assessment_on)")
    .eq("id", organisationId)
    .single();
  if (error) throw new Error(`Could not read the organisation: ${error.message}`);
  const { status_notes, ...row } = data as unknown as StoredOrganisation & { status_notes: { note: string } | null };
  return { ...row, status_note: status_notes?.note ?? null };
}

type StoredOrganisation = {
  name: string;
  status: string;
  verified_at: string | null;
  employer: {
    companies_house_number: string | null;
    charity_number: string | null;
    safeguarding_lead_name: string | null;
    safeguarding_lead_email: string | null;
    safeguarding_lead_phone: string | null;
    insurance_expires_on: string | null;
    risk_assessment_on: string | null;
  };
};

// ---------------------------------------------------------------------------
// Finding things on a page
// ---------------------------------------------------------------------------

// A message box that says this. (Next.js keeps an empty alert of its own on every page,
// so "the alert" on its own is not enough.)
export function alertSaying(page: Page, text: string): Locator {
  return page.getByRole("alert").filter({ hasText: text });
}

// A box on the page, found by its heading: "Where things stand", for example.
export function cardTitled(page: Page, title: string): Locator {
  return page.locator("section").filter({ has: page.getByRole("heading", { name: title }) });
}

// One numbered step of the checks list, found by its title.
export function checkStep(page: Page, title: string): Locator {
  return page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title }) });
}

// The queue of employers shows 25 to a page. Waiting employers come oldest first, and every
// test adds employers to the same database, so a new one is on the last page or, if other
// tests are adding more at the same moment, shortly before it. Opens the page it is on and
// returns its row.
export async function findInWaitingQueue(page: Page, organisationName: string): Promise<Locator> {
  await page.goto("/admin");
  const tab = page.getByRole("navigation", { name: "Employers by status" }).getByRole("link", { name: /^Waiting/ });
  const waiting = Number(/\((\d+)\)/.exec(await tab.innerText())?.[1] ?? 0);
  const lastPage = Math.max(1, Math.ceil(waiting / 25));
  for (let number = lastPage; number >= Math.max(1, lastPage - 3); number--) {
    await page.goto(number === 1 ? "/admin" : `/admin?page=${number}`);
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: organisationName, exact: true }) });
    await expect(page.getByRole("heading", { name: "Employer checks" })).toBeVisible();
    if ((await row.count()) > 0) return row;
  }
  throw new Error(`${organisationName} is not on the last pages of the Waiting tab`);
}

// A message that something has been done, saying this. (A page can hold other, empty
// status elements, such as the one beside a copy button.)
export function statusSaying(page: Page, text: string): Locator {
  return page.getByRole("status").filter({ hasText: text });
}

// Changes a hidden field of the form on the page, the way someone could with the
// browser's own tools, to try an id the page did not offer.
export async function setHiddenField(page: Page, name: string, value: string) {
  await page.locator(`input[type="hidden"][name="${name}"]`).evaluate((input, next) => {
    (input as HTMLInputElement).value = next;
  }, value);
}

// ---------------------------------------------------------------------------
// What a refusal looks like
// ---------------------------------------------------------------------------

export async function expectPageNotFound(page: Page) {
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
}

export async function expectNoAccess(page: Page) {
  await expect(page.getByRole("heading", { name: "You do not have access to this page" })).toBeVisible();
}

// Today's date in the UK, as the database writes dates.
export function todayInUk(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// Dates the way the pages write them: "3 December 2026".
export function inWords(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

// The UK date of a moment, the way the pages write dates: "3 December 2026".
export function dateInWords(moment: string): string {
  return inWords(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(moment)));
}

// A moment the way the pages write it, in UK time: "3 December 2026 at 14:05".
export function momentInWords(moment: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(moment))
      .map((part) => [part.type, part.value]),
  );
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year} at ${parts.hour}:${parts.minute}`;
}
