import { expect, type Page } from "@playwright/test";
import type { Account, Employer } from "./people";
import { adminClient } from "./stack";
import { createPlatformAdmin, createVerifiedEmployer } from "./world";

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

type Row = Record<string, unknown>;

// Reads a row behind the app's back, to check what an action really did (or did not do).
async function readRow(table: string, id: string): Promise<Row | null> {
  const { data, error } = await adminClient().from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not read ${table} ${id}: ${error.message}`);
  return data as Row | null;
}

export const listingRow = (id: string) => readRow("listings", id);
export const applicationRow = (id: string) => readRow("applications", id);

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

// A person's notifications of one kind: how many there are and how many are unread.
export async function notificationsFor(userId: string, kind: string): Promise<{ total: number; unread: number }> {
  const { data, error } = await adminClient().from("notifications").select("read_at").eq("user_id", userId).eq("kind", kind);
  if (error) throw new Error(`Could not read the notifications: ${error.message}`);
  const rows = data as { read_at: string | null }[];
  return { total: rows.length, unread: rows.filter((row) => row.read_at === null).length };
}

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
