import { expect, test, type Page } from "@playwright/test";
import { createEmployer, signIn } from "./support/people";
import { cardCalled, expectSentToSignIn, inviteColleague, sharedAdmin, verifiedEmployer } from "./support/pipeline";
import { documentsOf, setInsuranceExpiry } from "./support/trust";
import {
  addColleague,
  applyTo,
  createCollege,
  createListing,
  createStudent,
  daysFromToday,
  logHours,
  placeStudent,
  publishListing,
  setApplicationStatus,
  setListingStatus,
  setOrganisationStatus,
  verifyEmployer,
} from "./support/world";

// The dashboard: what needs the employer now.

const CHECKS = "/employer/organisation/verification";

// Every heading the dashboard can put on its card about an organisation that is not verified.
const NOT_VERIFIED_TITLES = [
  "Finish your organisation's checks",
  "We are checking your organisation",
  "We could not verify your organisation",
  "Your organisation is suspended",
];

// The five numbers, as the links they are: the number, then what it counts.
const numbers = (page: Page) => ({
  waiting: page.getByRole("region", { name: "Waiting for you" }).getByRole("link"),
  standing: page.getByRole("region", { name: "Where things stand" }).getByRole("link"),
});

test("a new organisation is shown its first steps in order, ticked off as they are done", async ({ page }) => {
  test.setTimeout(90_000);
  const employer = await createEmployer("dash-new", "Fresh Engineering Ltd");
  await signIn(page, employer.email);
  await expect(page).toHaveURL("/employer");
  await expect(page.getByRole("heading", { name: "Hello, Sam", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByText("Fresh Engineering Ltd").first()).toBeVisible();

  const steps = cardCalled(page, "First steps").getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.getByRole("heading")).toHaveText([
    /^Finish your organisation's checks\s*Waiting to be verified$/,
    /^Create a listing\s*To do$/,
    /^Invite a colleague\s*To do$/,
  ]);
  await expect(steps.nth(0)).toContainText("We check every employer before students can see their listings.");
  await expect(steps.nth(0).getByRole("link")).toHaveText("See what we need from you");
  await expect(steps.nth(0).getByRole("link")).toHaveAttribute("href", CHECKS);
  await expect(steps.nth(1)).toContainText(
    "A listing is your advert for a placement. You can write one now and save it as a draft, then publish it once your organisation is verified.",
  );
  await expect(steps.nth(1).getByRole("link")).toHaveText("Create a listing");
  await expect(steps.nth(1).getByRole("link")).toHaveAttribute("href", "/employer/listings/new");
  // Only a verified organisation can invite anyone, so the step says when.
  await expect(steps.nth(2)).toContainText("You can invite colleagues once your organisation is verified.");
  await expect(steps.nth(2).getByRole("link")).toHaveText("See your team");
  await expect(steps.nth(2).getByRole("link")).toHaveAttribute("href", "/employer/team");
  // The checks are the first of the steps, and are not said a second time below.
  await expect(page.getByRole("main").getByRole("heading", { name: "Finish your organisation's checks" })).toHaveCount(1);

  // Nothing has happened yet. Every number is there all the same, at nought.
  const { waiting, standing } = numbers(page);
  await expect(page.getByText("Nothing is waiting for you at the moment.")).toBeVisible();
  await expect(waiting).toHaveText([
    /^0\s*new applications/,
    /^0\s*placements ready to start/,
    /^0\s*placements with hours to confirm/,
  ]);
  await expect(standing).toHaveText([/^0\s*offers waiting for students/, /^0\s*live listings/]);
  await expect(standing.nth(1)).toContainText("Published, but students cannot see them until your organisation is verified.");

  const organisation = cardCalled(page, /^Your organisation$/);
  await expect(organisation).toContainText("Fresh Engineering Ltd");
  await expect(organisation).toContainText("Waiting to be verified");
  await expect(organisation.getByRole("link", { name: "See your organisation's details" })).toHaveAttribute(
    "href",
    "/employer/organisation",
  );

  // A first listing, saved as a draft.
  await createListing(employer, { title: "First draft" });
  await page.reload();
  await expect(steps.getByRole("heading")).toHaveText([
    /^Finish your organisation's checks\s*Waiting to be verified$/,
    /^Create a listing\s*Done$/,
    /^Invite a colleague\s*To do$/,
  ]);
  await expect(steps.nth(1)).toContainText("You have made your first listing. You can publish it once your organisation is verified.");
  await expect(steps.nth(1).getByRole("link")).toHaveAttribute("href", "/employer/listings");
  await expect(standing.nth(1)).toHaveText(/^0\s*live listings/);

  // Once T-Placement has verified the organisation, the first steps are behind it.
  await verifyEmployer(employer, await sharedAdmin());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hello, Sam", level: 1 })).toBeVisible();
  await expect(page.getByText("First steps")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("heading", { name: "Finish your organisation's checks" })).toHaveCount(0);
  await expect(organisation).toContainText("Verified");
  await expect(waiting).toHaveCount(3);
  await expect(standing).toHaveCount(2);
});

test("a verified organisation with no listing yet is pointed at making one, and at inviting colleagues", async ({ page }) => {
  test.setTimeout(60_000);
  const employer = await verifiedEmployer("dash-verified-new");
  await signIn(page, employer.email);
  const steps = cardCalled(page, "First steps").getByRole("listitem");
  await expect(steps.getByRole("heading")).toHaveText([
    /^Finish your organisation's checks\s*Done$/,
    /^Create a listing\s*To do$/,
    /^Invite a colleague\s*To do$/,
  ]);
  await expect(steps.nth(0)).toContainText("Your organisation is verified.");
  await expect(steps.nth(0).getByRole("link")).toHaveCount(0);
  await expect(steps.nth(1)).toContainText("A listing is your advert for a placement. Students can apply once you publish it.");
  await expect(steps.nth(2)).toContainText("If someone else will help with placements, invite them.");
  await expect(steps.nth(2).getByRole("link")).toHaveText("Invite a colleague");
  await expect(steps.nth(2).getByRole("link")).toHaveAttribute("href", "/employer/team");

  // A colleague is invited, then joins.
  await inviteColleague(employer, "dash-invited");
  await page.reload();
  await expect(steps.nth(2).getByRole("heading")).toHaveText(/^Invite a colleague\s*Invited$/);
  await expect(steps.nth(2)).toContainText("You have invited someone. They have not joined yet.");
  await expect(steps.nth(2).getByRole("link")).toHaveText("See your team");
  await addColleague(employer, "dash-joined");
  await page.reload();
  await expect(steps.nth(2).getByRole("heading")).toHaveText(/^Invite a colleague\s*Done$/);
  await expect(steps.nth(2)).toContainText("There are 2 people in your organisation.");

  await steps.nth(1).getByRole("link", { name: "Create a listing" }).click();
  await expect(page).toHaveURL("/employer/listings/new");
});

test("the dashboard counts what is waiting, and each number leads to the list it counts", async ({ page }) => {
  test.setTimeout(150_000);
  const employer = await verifiedEmployer("dash-counts");
  const colleague = await addColleague(employer, "dash-member");
  const outsider = await verifiedEmployer("dash-outsider", "Other Engineering Ltd");
  const college = await createCollege("dash-counts");
  const [alex, billie, casey, dana, eli, frankie] = await Promise.all(
    ["Alex", "Billie", "Casey", "Dana", "Eli", "Frankie"].map((name) => createStudent(college, `${name} Student`)),
  );
  if (!alex || !billie || !casey || !dana || !eli || !frankie) throw new Error("The students were not created");

  // Two live listings, a draft and a paused one.
  const listingId = await publishListing(employer, { title: "Workshop assistant", places: 10 });
  await publishListing(employer, { title: "A second live listing" });
  await createListing(employer, { title: "A draft" });
  await setListingStatus(employer, await publishListing(employer, { title: "A paused listing" }), "paused");
  // Two new applications.
  await applyTo(alex, listingId);
  await applyTo(billie, listingId);
  // One offer the student has not answered.
  await setApplicationStatus(employer, await applyTo(casey, listingId), "offered");
  // One placement the college has approved, which has not started.
  await placeStudent({ employer, college, student: dana, listingId, start: false });
  // Two placements in progress: one with two days of hours waiting, one with none.
  const running = await placeStudent({ employer, college, student: eli, listingId });
  await logHours(eli, running.placementId, { daysAgo: 2 });
  await logHours(eli, running.placementId, { daysAgo: 1 });
  await placeStudent({ employer, college, student: frankie, listingId });
  // Another organisation's work, which must not be counted.
  await applyTo(alex, await publishListing(outsider, { title: "Somewhere else" }));

  await signIn(page, employer.email);
  await expect(page).toHaveURL("/employer");
  await expect(page.getByText("First steps")).toHaveCount(0);
  const { waiting, standing } = numbers(page);
  const expectTheNumbers = async () => {
    await expect(page.getByText("These need something from you.")).toBeVisible();
    await expect(waiting).toHaveText([
      /^2\s*new applications\s*Applications waiting for your answer\.$/,
      /^1\s*placement ready to start\s*Approved by the college and waiting for you to confirm the student has started\.$/,
      /^1\s*placement with hours to confirm\s*Placements where the student has logged hours for you to confirm\.$/,
    ]);
    await expect(standing).toHaveText([
      /^1\s*offer waiting for the student\s*Offers you have made that the student has not answered yet\.$/,
      /^2\s*live listings\s*Listings you have published\.$/,
    ]);
  };
  await expectTheNumbers();

  // Each number leads to the tab that shows the same number.
  const current = (name: string) => page.getByRole("link", { name, exact: true });
  await waiting.nth(0).click();
  await expect(page).toHaveURL("/employer/applications");
  await expect(current("New (2)")).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await waiting.nth(1).click();
  await expect(page).toHaveURL("/employer/placements?status=ready-to-start");
  await expect(current("Approved, not started (1)")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: "Placements" }).locator("tbody tr")).toContainText(["Dana Student"]);
  await page.goBack();
  await waiting.nth(2).click();
  await expect(page).toHaveURL("/employer/placements?status=hours-to-confirm");
  await expect(current("Hours to confirm (1)")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("table", { name: "Placements" }).locator("tbody tr")).toContainText(["Eli Student"]);
  await page.goBack();
  await standing.nth(0).click();
  await expect(page).toHaveURL("/employer/applications?status=offered");
  await expect(current("Offer made (1)")).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await standing.nth(1).click();
  await expect(page).toHaveURL("/employer/listings?status=live");
  await expect(current("Live (2)")).toHaveAttribute("aria-current", "page");

  // A plain member of the organisation sees the same numbers.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await signIn(page, colleague.email);
  await expect(page).toHaveURL("/employer");
  await expect(page.getByRole("heading", { name: "Hello, Robin", level: 1 })).toBeVisible();
  await expectTheNumbers();

  // The other organisation sees its own one application and one listing, and none of these.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await signIn(page, outsider.email);
  await expect(page.getByRole("main").getByText("Other Engineering Ltd").first()).toBeVisible();
  await expect(waiting).toHaveText([
    /^1\s*new application\s*Applications waiting/,
    /^0\s*placements ready to start/,
    /^0\s*placements with hours to confirm/,
  ]);
  await expect(standing).toHaveText([/^0\s*offers waiting for students/, /^1\s*live listing\s*Listings/]);
});

test("an established organisation that is not verified is told what that means", async ({ page }) => {
  const employer = await verifiedEmployer("dash-status");
  const admin = await sharedAdmin();
  await publishListing(employer);
  await signIn(page, employer.email);
  const { standing } = numbers(page);
  const main = page.getByRole("main");
  await expect(standing.nth(1)).toHaveText(/^1\s*live listing\s*Listings you have published\.$/);
  await expect(page.getByText("First steps")).toHaveCount(0);
  for (const title of NOT_VERIFIED_TITLES) {
    await expect(main.getByRole("heading", { name: title })).toHaveCount(0);
  }

  // Suspended. T-Placement pauses its live listings when it suspends an employer.
  await setOrganisationStatus(admin, employer.organisationId, "suspended", "Your insurance has run out.");
  await page.reload();
  const suspended = cardCalled(page, "Your organisation is suspended");
  await expect(suspended).toContainText(
    "Your listings are hidden from students, and you cannot publish one while your organisation is suspended.",
  );
  await expect(suspended.getByRole("link", { name: "See your checks and documents" })).toHaveAttribute("href", CHECKS);
  await expect(page.getByText("First steps")).toHaveCount(0);
  await expect(standing.nth(1)).toHaveText(
    /^0\s*live listings\s*Published, but students cannot see them until your organisation is verified\.$/,
  );
  await expect(cardCalled(page, /^Your organisation$/)).toContainText("Suspended");

  // Waiting to be checked again. We already have everything, so nothing is asked of it.
  await setOrganisationStatus(admin, employer.organisationId, "pending");
  await page.reload();
  const withUs = cardCalled(page, "We are checking your organisation");
  await expect(withUs).toContainText(
    "You have given us everything we need. There is nothing more for you to do: we will check it and send you a notification. Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.",
  );
  await expect(withUs.getByRole("link", { name: "See your checks and documents" })).toHaveAttribute("href", CHECKS);
  await expect(main.getByRole("heading", { name: "Finish your organisation's checks" })).toHaveCount(0);
  await expect(page.getByText("First steps")).toHaveCount(0);

  // Its insurance runs out while it waits. Now there is something for it to do.
  const insurance = (await documentsOf(employer.organisationId)).find((document) => document.kind === "insurance");
  await setInsuranceExpiry(insurance?.id ?? "", daysFromToday(-1));
  await page.reload();
  await expect(main.getByRole("heading", { name: "We are checking your organisation" })).toHaveCount(0);
  const pending = cardCalled(page, "Finish your organisation's checks");
  await expect(pending).toContainText(
    "We check every employer before students can see their listings. Until your organisation is verified, students cannot see your listings and you cannot publish one. You can still write listings and save them as drafts.",
  );
  await expect(pending.getByRole("link", { name: "See what we need from you" })).toHaveAttribute("href", CHECKS);
  await expect(page.getByText("First steps")).toHaveCount(0);
  // The insurance is put back in date, so that the organisation can be verified again below.
  await setInsuranceExpiry(insurance?.id ?? "", daysFromToday(300));

  // Not verified.
  await setOrganisationStatus(admin, employer.organisationId, "rejected", "The company number does not match.");
  await page.reload();
  const rejected = cardCalled(page, "We could not verify your organisation");
  await expect(rejected).toContainText("Students cannot see your listings, and you cannot publish one, until your organisation is verified.");
  await rejected.getByRole("link", { name: "See what to change" }).click();
  await expect(page).toHaveURL(CHECKS);

  // Verified again: nothing more to say.
  await setOrganisationStatus(admin, employer.organisationId, "verified");
  await page.goto("/employer");
  for (const title of NOT_VERIFIED_TITLES) {
    await expect(main.getByRole("heading", { name: title })).toHaveCount(0);
  }
  await expect(cardCalled(page, /^Your organisation$/)).toContainText("Verified");
});

test("the dashboard is for signed-in employers only", async ({ page }) => {
  await expectSentToSignIn(page, "/employer");

  const college = await createCollege("dash-not-for");
  const student = await createStudent(college);
  await signIn(page, student.email);
  await page.goto("/employer");
  await expect(page).toHaveURL("/coming-soon");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, college.staff.email);
  await page.goto("/employer");
  await expect(page).toHaveURL("/coming-soon");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, (await sharedAdmin()).email);
  await page.goto("/employer");
  await expect(page).toHaveURL("/admin");
});

test("going back to the dashboard after dealing with something shows the numbers as they now are", async ({ page }) => {
  const employer = await verifiedEmployer("dash-back");
  const college = await createCollege("dash-back");
  const student = await createStudent(college, "Alex Student");
  const listingId = await publishListing(employer, { title: "Workshop assistant" });
  const applicationId = await applyTo(student, listingId);
  await signIn(page, employer.email);
  await expect(page).toHaveURL("/employer");
  const { waiting, standing } = numbers(page);
  await expect(waiting.nth(0)).toHaveText(/^1\s*new application\s*Applications waiting/);
  await expect(standing.nth(1)).toHaveText(/^1\s*live listing\s*Listings you have published/);

  // The one new application is shortlisted, starting from its number.
  await waiting.nth(0).click();
  await expect(page).toHaveURL("/employer/applications");
  await page.getByRole("table", { name: "Applications" }).getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  await page.getByRole("button", { name: "Shortlist this application" }).click();
  await expect(page).toHaveURL(/notice=application-shortlisted/);

  // The browser's back button: the application, the list, then the dashboard, each as it now is.
  await page.goBack();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}`);
  await expect(cardCalled(page, "Status")).toContainText("Shortlisted");
  await expect(page.getByRole("button", { name: "Shortlist this application" })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/employer/applications");
  await expect(page.getByRole("link", { name: "New (0)", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/employer");
  await expect(waiting.nth(0)).toHaveText(/^0\s*new applications\s*Applications waiting/);
  await expect(page.getByText("Nothing is waiting for you at the moment.")).toBeVisible();

  // The same for a listing that is paused, starting from the number of live listings.
  await standing.nth(1).click();
  await expect(page).toHaveURL("/employer/listings?status=live");
  await page.getByRole("link", { name: "Workshop assistant" }).click();
  await expect(page).toHaveURL(`/employer/listings/${listingId}`);
  await page.getByRole("button", { name: "Pause listing" }).click();
  await expect(page).toHaveURL(/notice=listing-paused/);
  await page.goBack();
  await expect(page).toHaveURL(`/employer/listings/${listingId}`);
  await expect(page.getByRole("button", { name: "Pause listing" })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/employer/listings?status=live");
  await expect(page.getByRole("link", { name: "Live (0)", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/employer");
  await expect(standing.nth(1)).toHaveText(/^0\s*live listings\s*Listings you have published/);
});
