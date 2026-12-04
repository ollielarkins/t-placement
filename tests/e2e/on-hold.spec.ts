import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { alertSaying, cardCalled, listingRow, sharedAdmin, verifiedEmployer } from "./support/pipeline";
import { adminClient } from "./support/stack";
import { organisationRow, signedInAs } from "./support/trust";
import { addColleague, createListing, publishListing, setOrganisationStatus } from "./support/world";

// An organisation "on hold": T-Placement has suspended it (or sent an employer it had
// verified back to be checked again). Students and colleges still read its details, its
// published listings and its people's names, so none of those can change until it is
// verified again. Drafts can, and so can everything students do not read.

const DETAILS = "Your organisation's details cannot be changed while it is not verified. Contact T-Placement.";
const LISTINGS = "Your listings cannot be changed while your organisation is not verified. Contact T-Placement.";
const NAME = "You cannot change your name while your organisation is not verified. Contact T-Placement.";

async function townOf(organisationId: string): Promise<string | null> {
  const { data, error } = await adminClient().from("organisations").select("town").eq("id", organisationId).single();
  if (error) throw new Error(`Could not read the organisation: ${error.message}`);
  return data.town;
}

async function nameOf(userId: string): Promise<string | null> {
  const { data, error } = await adminClient().from("profiles").select("full_name").eq("id", userId).single();
  if (error) throw new Error(`Could not read the profile: ${error.message}`);
  return data.full_name;
}

test("while T-Placement has suspended an employer, what students read stays as it is", async ({ page, browser }) => {
  const admin = await sharedAdmin();
  const employer = await verifiedEmployer("on-hold");
  const member = await addColleague(employer, "on-hold-member");
  const liveId = await publishListing(employer, { title: "Junior CAD technician" });
  const draftId = await createListing(employer, { title: "A draft placement" });
  const townBefore = await townOf(employer.organisationId);
  expect(townBefore).not.toBe("Luton");

  // Three forms are open when T-Placement suspends the organisation: its admin changing
  // its details, and a plain member changing the live listing and their own name.
  await signIn(page, employer.email);
  await page.goto("/employer/organisation/edit");
  await page.getByLabel("Town or city").fill("Luton");
  const memberPage = await signedInAs(browser, member);
  await memberPage.goto(`/employer/listings/${liveId}/edit`);
  await memberPage.getByLabel("Title").fill("Changed while on hold");
  const memberAccount = await memberPage.context().newPage();
  await memberAccount.goto("/account");
  await memberAccount.getByLabel("Full name").fill("Robin Renamed");

  await setOrganisationStatus(admin, employer.organisationId, "suspended", "Checking a complaint.");

  // Each is refused, in the database's own words, and nothing changes.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, DETAILS)).toBeVisible();
  await memberPage.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(memberPage, LISTINGS)).toBeVisible();
  await memberAccount.getByRole("button", { name: "Save name" }).click();
  await expect(alertSaying(memberAccount, NAME)).toBeVisible();
  expect(await organisationRow(employer.organisationId)).toMatchObject({ status: "suspended" });
  expect(await townOf(employer.organisationId)).toBe(townBefore);
  expect(await listingRow(liveId)).toMatchObject({ status: "paused", title: "Junior CAD technician" });
  expect(await nameOf(member.id)).toBe("Robin Colleague");

  // Opened afresh, the pages no longer offer the changes, and say why.
  await page.goto("/employer/organisation");
  await expect(page.getByRole("link", { name: "Change details" })).toHaveCount(0);
  await expect(cardCalled(page, "Details")).toContainText(
    "These details cannot be changed while your organisation is not verified. To ask about them, email contact@tplacement.co.uk.",
  );
  await page.goto("/employer/organisation/edit");
  await expect(page).toHaveURL("/employer/organisation");

  await page.goto(`/employer/listings/${liveId}`);
  const status = cardCalled(page, "Status");
  await expect(status).toContainText(LISTINGS);
  await expect(page.getByRole("link", { name: "Change listing" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Close listing" })).toBeVisible();
  await page.goto(`/employer/listings/${liveId}/edit`);
  await expect(page).toHaveURL(`/employer/listings/${liveId}`);

  await memberAccount.goto("/account");
  const name = cardCalled(memberAccount, "Your name");
  await expect(name).toContainText("Robin Colleague");
  await expect(name).toContainText(
    "You cannot change your name while your organisation is not verified. To ask about it, email contact@tplacement.co.uk.",
  );
  await expect(memberAccount.getByRole("button", { name: "Save name" })).toHaveCount(0);
  // The password is not something students read, so it can still be changed.
  await expect(memberAccount.getByRole("button", { name: "Change password" })).toBeVisible();

  // A draft is not read by anyone outside the organisation, so it can still be changed.
  await page.goto(`/employer/listings/${draftId}`);
  await page.getByRole("link", { name: "Change listing" }).click();
  await page.getByLabel("Title").fill("A draft placement, changed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  expect(await listingRow(draftId)).toMatchObject({ status: "draft", title: "A draft placement, changed" });

  // Once T-Placement verifies it again, all of it can be changed again.
  await setOrganisationStatus(admin, employer.organisationId, "verified");
  await page.goto("/employer/organisation");
  await expect(page.getByRole("link", { name: "Change details" })).toBeVisible();
  await page.goto(`/employer/listings/${liveId}`);
  await expect(page.getByRole("link", { name: "Change listing" })).toBeVisible();
  await memberAccount.goto("/account");
  await memberAccount.getByLabel("Full name").fill("Robin Renamed");
  await memberAccount.getByRole("button", { name: "Save name" }).click();
  await expect(memberAccount.getByRole("status")).toContainText("Your details have been saved.");
  expect(await nameOf(member.id)).toBe("Robin Renamed");
  await memberPage.context().close();
});
