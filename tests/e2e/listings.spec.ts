import { expect, test } from "@playwright/test";
import { createEmployer, signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  listingIds,
  listingRow,
  notificationsFor,
  setHiddenField,
  sharedAdmin,
  verifiedEmployer,
} from "./support/pipeline";
import {
  acceptOffer,
  actingAs,
  applyTo,
  createCollege,
  createListing,
  createStudent,
  daysFromToday,
  placeStudent,
  publishListing,
  setApplicationStatus,
  setOrganisationStatus,
  setPlacementStatus,
} from "./support/world";

const DESCRIPTION =
  "You will work alongside our maintenance engineers on panel wiring, testing and fault finding. A named supervisor will look after you.";

test("creating a draft with only a title, finishing it and publishing it", async ({ page }) => {
  const employer = await verifiedEmployer("listing-create", "Bright Sparks Engineering Ltd");
  await signIn(page, employer.email);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Listings" }).click();
  await expect(page.getByRole("heading", { name: "Listings", level: 1 })).toBeVisible();
  await expect(page.getByText("You have not created a listing yet")).toBeVisible();
  await page.getByRole("link", { name: "Create your first listing" }).click();
  await expect(page.getByRole("heading", { name: "Create a listing" })).toBeVisible();

  // The form starts from the organisation's own address and the usual numbers.
  await expect(page.getByLabel("Address line 1")).toHaveValue("1 Test Street");
  await expect(page.getByLabel("Town or city")).toHaveValue("Bedford");
  await expect(page.getByLabel("Postcode")).toHaveValue("MK40 1AB");
  await expect(page.getByLabel("Region")).toHaveValue("east_of_england");
  await expect(page.getByLabel("Total hours")).toHaveValue("315");
  await expect(page.getByLabel("Number of places")).toHaveValue("1");
  await expect(page.getByRole("radio", { name: "On site", exact: true })).toBeChecked();

  // A title is always needed, and what was typed comes back with the message.
  await page.getByLabel("Title").fill("El");
  await page.getByLabel("Postcode").fill("");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Enter a longer title, at least 3 characters")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("El");

  // Nothing but a title is needed to save a draft.
  await page.getByLabel("Title").fill("Electrical engineering placement");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");
  await expect(page.getByRole("heading", { name: "Electrical engineering placement", level: 1 })).toBeVisible();
  const [listingId] = await listingIds(employer.organisationId);
  await expect(page).toHaveURL(`/employer/listings/${listingId}?notice=listing-created`);
  expect(await listingRow(listingId!)).toMatchObject({ status: "draft", title: "Electrical engineering placement", postcode: null });

  // The page says what is still needed, and does not offer to publish until it is there.
  await expect(page.getByText("This is a draft. Students cannot see it yet.")).toBeVisible();
  const todo = page.getByRole("listitem").filter({ hasText: "To do" });
  await expect(todo).toHaveText([
    /A description of at least 50 characters.*There is no description yet\./,
    /A route/,
    /A postcode/,
    /A start date/,
  ]);
  await expect(page.getByRole("listitem").filter({ hasText: "Done" })).toHaveText([
    /Your organisation is verified/,
    /A closing date that has not passed, or no closing date/,
  ]);
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);

  // Fill in the rest.
  await page.getByRole("link", { name: "Change listing" }).click();
  await expect(page.getByRole("heading", { name: "Change this listing" })).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Electrical engineering placement");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByLabel("Route").selectOption({ label: "Engineering and manufacturing" });
  await page
    .getByLabel("T Level subjects this placement suits")
    .fill("Design and development for engineering and manufacturing\nMaintenance, installation and repair for engineering and manufacturing");
  await page.getByLabel("Partly on site, partly remote").check();
  await page.getByLabel("Postcode").fill("mk401ab");
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByLabel("End date").fill(daysFromToday(120));
  await page.getByLabel("Pattern").selectOption("day_release");
  await page.getByLabel("Number of places").fill("2");
  await page.getByLabel("Closing date for applications").fill(daysFromToday(14));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");

  expect(await listingRow(listingId!)).toMatchObject({
    status: "draft",
    description: DESCRIPTION,
    route_id: 9,
    subjects: [
      "Design and development for engineering and manufacturing",
      "Maintenance, installation and repair for engineering and manufacturing",
    ],
    remote_mode: "hybrid",
    postcode: "MK40 1AB",
    places: 2,
    hours_total: 315,
    start_date: daysFromToday(30),
    end_date: daysFromToday(120),
    pattern: "day_release",
    closing_date: daysFromToday(14),
  });

  // The listing reads as a student will see it.
  await expect(page.getByText("This is what students see.")).toBeVisible();
  await expect(page.getByText("Bright Sparks Engineering Ltd")).toBeVisible();
  await expect(page.getByText(DESCRIPTION)).toBeVisible();
  await expect(page.getByText("Engineering and manufacturing", { exact: true })).toBeVisible();
  await expect(page.getByText("Partly on site, partly remote")).toBeVisible();
  await expect(page.getByText("315 hours in total")).toBeVisible();
  await expect(page.getByText("2 places", { exact: true })).toBeVisible();

  // Everything is there now, so it can be published.
  await expect(page.getByRole("listitem").filter({ hasText: "To do" })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live. Students can now apply.");
  await expect(page.getByText("Students can see this listing and apply.")).toBeVisible();
  expect(await listingRow(listingId!)).toMatchObject({ status: "live" });

  // It is on the list, under "Live".
  await page.getByRole("link", { name: "Back to listings" }).click();
  await expect(page.getByRole("link", { name: "Live (1)" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Drafts (0)" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Electrical engineering placement" });
  await expect(row).toContainText("Live");
  await expect(row).toContainText("None yet");
});

test("an employer that has not been verified can save drafts but is not offered Publish", async ({ page }) => {
  const employer = await createEmployer("listing-unverified");
  await signIn(page, employer.email);
  await page.goto("/employer/listings/new");
  await page.getByLabel("Title").fill("Software testing placement");
  await page.getByLabel("Description").fill(DESCRIPTION);
  await page.getByLabel("Route").selectOption({ label: "Digital" });
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing has been saved as a draft.");

  // Everything about the listing is ready; only the organisation is not.
  await expect(page.getByRole("listitem").filter({ hasText: "To do" })).toHaveText([
    /Your organisation is verified.*We have not verified your organisation yet\./,
  ]);
  await expect(page.getByText("You cannot publish yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);
  await page.getByRole("link", { name: "See what we need from you" }).click();
  await expect(page).toHaveURL("/employer/organisation/verification");
});

test("pausing a live listing, publishing it again and closing it for good", async ({ page }) => {
  const employer = await verifiedEmployer("listing-status");
  const listingId = await publishListing(employer);
  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}`);

  // Live: it can be paused, changed or closed. There is nothing to publish or delete.
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Delete draft" })).toHaveCount(0);
  await page.getByRole("button", { name: "Pause listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is paused. Nobody can apply until you publish it again.");
  await expect(page.getByText("Nobody can apply while this listing is paused.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "paused" });

  // Paused: publish again or close.
  await expect(page.getByRole("heading", { name: "Before you can publish again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause listing" })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish listing again" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is live. Students can now apply.");
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });

  // Closing is final, so it is asked about on its own page. Backing out changes nothing.
  await page.getByRole("link", { name: "Close listing" }).click();
  await expect(page.getByRole("heading", { name: "Close this listing?" })).toBeVisible();
  await expect(page.getByText("Closing is final. A closed listing cannot be reopened or changed.")).toBeVisible();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(`/employer/listings/${listingId}`);
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });

  await page.getByRole("link", { name: "Close listing" }).click();
  await page.getByRole("button", { name: "Close listing" }).click();
  await expect(page.getByRole("status")).toContainText("Your listing is closed. Nobody else can apply.");
  expect(await listingRow(listingId)).toMatchObject({ status: "closed" });

  // Closed: there is nothing left to press, and its other pages lead back here.
  await expect(page.getByText("Nobody else can apply. A closed listing cannot be reopened or changed.")).toBeVisible();
  for (const name of ["Publish listing", "Pause listing", "Close listing", "Change listing", "Delete draft"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
    await expect(page.getByRole("link", { name })).toHaveCount(0);
  }
  for (const part of ["edit", "close", "delete"]) {
    await page.goto(`/employer/listings/${listingId}/${part}`);
    await expect(page).toHaveURL(`/employer/listings/${listingId}`);
  }

  // A form cannot reach it either. Each form carries its listing's id in a hidden field,
  // so here another listing's forms are pointed at the closed one.
  const draftId = await createListing(employer, { title: "Another placement" });
  await page.goto(`/employer/listings/${draftId}/edit`);
  await setHiddenField(page, "listing_id", listingId);
  await page.getByLabel("Title").fill("Changed after closing");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, "A closed listing cannot be changed.")).toBeVisible();

  await page.goto(`/employer/listings/${draftId}`);
  await setHiddenField(page, "listing_id", listingId);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(page, "A listing cannot go from closed to live.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "closed", title: "Electrical engineering placement" });
  expect(await listingRow(draftId)).toMatchObject({ status: "draft", title: "Another placement" });
});

test("deleting a draft, and only a draft", async ({ page }) => {
  const employer = await verifiedEmployer("listing-delete");
  const draftId = await createListing(employer, { title: "Draft to delete" });
  const liveId = await publishListing(employer, { title: "Live listing to keep" });
  await signIn(page, employer.email);

  // Deleting is asked about on its own page. Backing out changes nothing.
  await page.goto(`/employer/listings/${draftId}`);
  await page.getByRole("link", { name: "Delete draft" }).click();
  await expect(page.getByRole("heading", { name: "Delete this draft?" })).toBeVisible();
  await expect(page.getByText("This cannot be undone.")).toBeVisible();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(`/employer/listings/${draftId}`);
  expect(await listingRow(draftId)).not.toBeNull();

  // A live listing has no delete page, and the draft's delete form cannot be pointed at it.
  await page.goto(`/employer/listings/${liveId}/delete`);
  await expect(page).toHaveURL(`/employer/listings/${liveId}`);
  await page.goto(`/employer/listings/${draftId}/delete`);
  await setHiddenField(page, "listing_id", liveId);
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(alertSaying(page, "This listing could not be deleted. Only a draft can be deleted.")).toBeVisible();
  expect(await listingRow(liveId)).toMatchObject({ status: "live" });
  expect(await listingRow(draftId)).not.toBeNull();

  await page.goto(`/employer/listings/${draftId}/delete`);
  await page.getByRole("button", { name: "Delete draft" }).click();
  await expect(page).toHaveURL("/employer/listings?notice=listing-deleted");
  await expect(page.getByRole("status")).toContainText("The draft has been deleted.");
  expect(await listingRow(draftId)).toBeNull();
  await expect(page.getByRole("link", { name: "Draft to delete" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Live listing to keep" })).toBeVisible();
});

test("a live listing can be changed but has to stay complete", async ({ page }) => {
  const employer = await verifiedEmployer("listing-live-edit");
  const listingId = await publishListing(employer);
  const before = await listingRow(listingId);
  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}`);
  await page.getByRole("link", { name: "Change listing" }).click();
  await expect(page.getByText("This listing is live")).toBeVisible();

  // Taking out what a live listing needs is refused, with each problem beside its field.
  await page.getByLabel("Description").fill("Too short to publish.");
  await page.getByLabel("Route").selectOption("");
  await page.getByLabel("Postcode").fill("");
  await page.getByLabel("Start date").fill("");
  await page.getByLabel("End date").fill("");
  await page.getByLabel("Closing date for applications").fill(daysFromToday(-2));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("A live listing needs a description of at least 50 characters")).toBeVisible();
  await expect(page.getByText("A live listing needs a route")).toBeVisible();
  await expect(page.getByText("A live listing needs a postcode")).toBeVisible();
  await expect(page.getByText("A live listing needs a start date")).toBeVisible();
  await expect(page.getByText("Enter a closing date that has not passed, or leave it empty")).toBeVisible();
  await expect(page.getByLabel("Description")).toHaveValue("Too short to publish.");
  expect(await listingRow(listingId)).toEqual(before);

  // Dates have to make sense whatever the status.
  await page.goto(`/employer/listings/${listingId}/edit`);
  await page.getByLabel("Start date").fill(daysFromToday(30));
  await page.getByLabel("End date").fill(daysFromToday(10));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter an end date that is the same as or after the start date")).toBeVisible();
  expect(await listingRow(listingId)).toEqual(before);

  // A real change is saved, and the listing stays live.
  await page.getByLabel("End date").fill(daysFromToday(100));
  await page.getByLabel("Title").fill("Maintenance engineering placement");
  await page.getByLabel("Number of places").fill("3");
  await page.getByLabel("Closing date for applications").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  await expect(page.getByRole("heading", { name: "Maintenance engineering placement", level: 1 })).toBeVisible();
  await expect(page.getByText("No closing date")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({
    status: "live",
    title: "Maintenance engineering placement",
    places: 3,
    start_date: daysFromToday(30),
    end_date: daysFromToday(100),
    closing_date: null,
    published_at: before?.published_at,
  });
});

test("the database has the last word on publishing, and its answer is shown", async ({ page }) => {
  const employer = await verifiedEmployer("listing-refused");
  const listingId = await createListing(employer);
  await signIn(page, employer.email);

  // The page was opened while the draft was complete. In another window the description is
  // then emptied, so this page's "Publish" is out of date.
  await page.goto(`/employer/listings/${listingId}`);
  await expect(page.getByRole("button", { name: "Publish listing" })).toBeVisible();
  const client = await actingAs(employer);
  const emptied = await client.from("listings").update({ description: "" }).eq("id", listingId).select("id");
  expect(emptied.data).toHaveLength(1);
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(page, "Add a description of at least 50 characters before publishing.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "draft" });

  // The same when T-Placement suspends the organisation while the page is open.
  const restored = await client
    .from("listings")
    .update({ description: "Work alongside our engineers on wiring, testing and fault finding, with a named supervisor." })
    .eq("id", listingId)
    .select("id");
  expect(restored.data).toHaveLength(1);
  await page.reload();
  await expect(page.getByRole("button", { name: "Publish listing" })).toBeVisible();
  await setOrganisationStatus(await sharedAdmin(), employer.organisationId, "suspended", "Insurance has run out.");
  await page.getByRole("button", { name: "Publish listing" }).click();
  await expect(alertSaying(page, "Listings can only go live once your organisation is verified.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ status: "draft" });

  // Once the page is loaded again it says why, and no longer offers to publish.
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "To do" })).toHaveText([
    /Your organisation is verified.*Your organisation is suspended\./,
  ]);
  await expect(page.getByRole("button", { name: "Publish listing" })).toHaveCount(0);
});

test("a listing closes by itself when its last place is taken, and says so", async ({ page }) => {
  const employer = await verifiedEmployer("listing-filled");
  const college = await createCollege("listing-filled");
  const listingId = await publishListing(employer, { places: 2 });
  const first = await createStudent(college, "Alex Student");
  const second = await createStudent(college, "Billie Student");
  await placeStudent({ employer, college, student: first, listingId, start: false });
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });

  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}`);
  await expect(page.getByText("Students can see this listing and apply.")).toBeVisible();
  await expect(page.getByText("places are filled")).toHaveCount(0);

  await placeStudent({ employer, college, student: second, listingId, start: false });
  expect(await listingRow(listingId)).toMatchObject({ status: "closed" });
  await page.reload();
  await expect(page.getByText("All 2 places are filled.")).toBeVisible();
  await expect(
    page.getByText(
      "Every place is taken, so nobody else can apply. If a student gives up their place, the listing is paused so that you can fill it again.",
    ),
  ).toBeVisible();
  await expect(page.getByText("2 applications", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "See the applications for this listing" })).toHaveAttribute(
    "href",
    `/employer/applications?status=all&listing=${listingId}`,
  );
});

test("a live listing is hidden from students while its organisation is not verified, and the page says so", async ({ page }) => {
  const employer = await verifiedEmployer("listing-unverified-live");
  const listingId = await publishListing(employer);
  await signIn(page, employer.email);

  // The form to change it is open when T-Placement puts the organisation back to "waiting to
  // be verified". Unlike a suspension, that leaves its listings as they are.
  await page.goto(`/employer/listings/${listingId}/edit`);
  await page.getByLabel("Title").fill("Changed while not verified");
  await setOrganisationStatus(await sharedAdmin(), employer.organisationId, "pending");
  expect(await listingRow(listingId)).toMatchObject({ status: "live" });

  // Saving it is refused by the database, and its reason is shown.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, "Listings can only be live while your organisation is verified.")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Changed while not verified");
  expect(await listingRow(listingId)).toMatchObject({ status: "live", title: "Electrical engineering placement" });

  // Its page says that students cannot see it, and that it cannot be changed until the
  // organisation is verified again.
  await page.goto(`/employer/listings/${listingId}`);
  await expect(page.getByText("This listing is live, but students cannot see it until your organisation is verified.")).toBeVisible();
  await expect(page.getByText("Students can see this listing and apply.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See what we need from you" })).toHaveAttribute(
    "href",
    "/employer/organisation/verification",
  );
  await expect(
    page.getByText("Your listings cannot be changed while your organisation is not verified. Contact T-Placement."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Change listing" })).toHaveCount(0);
});

test("the number of places cannot drop below the students who have accepted one", async ({ page }) => {
  const employer = await verifiedEmployer("listing-places");
  const college = await createCollege("listing-places");
  const listingId = await publishListing(employer, { places: 3 });
  await placeStudent({ employer, college, student: await createStudent(college, "Alex Student"), listingId, start: false });
  await placeStudent({ employer, college, student: await createStudent(college, "Billie Student"), listingId, start: false });
  await signIn(page, employer.email);

  await page.goto(`/employer/listings/${listingId}/edit`);
  await page.getByLabel("Number of places").fill("1");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("2 students have already accepted a place. Enter 2 or more.")).toBeVisible();
  expect(await listingRow(listingId)).toMatchObject({ places: 3, status: "live" });

  // Down to the places already taken is allowed. Every place is then taken, so the listing
  // closes, as it does when a student accepts the last place.
  await page.getByLabel("Number of places").fill("2");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toContainText("Your changes have been saved.");
  expect(await listingRow(listingId)).toMatchObject({ places: 2, status: "closed" });
  await expect(cardCalled(page, "Status")).toContainText("Closed");
  await expect(cardCalled(page, "Status")).toContainText("All 2 places are filled.");
  await expect(page.getByRole("button", { name: "Publish listing again" })).toHaveCount(0);
});

test("a full listing closes, and comes back paused when a place comes free, unless it was closed for good", async ({ page }) => {
  test.setTimeout(90_000);
  const employer = await verifiedEmployer("listing-full");
  const college = await createCollege("listing-full");
  const listingId = await publishListing(employer, { places: 1 });
  // A student takes the only place; their college has not approved the placement yet.
  const takePlace = async (name: string) => {
    const student = await createStudent(college, name);
    const applicationId = await applyTo(student, listingId);
    await setApplicationStatus(employer, applicationId, "offered");
    return { student, placementId: await acceptOffer(student, applicationId) };
  };
  const first = await takePlace("Alex Student");
  expect(await listingRow(listingId)).toMatchObject({ status: "closed", closed_because_full: true });

  await signIn(page, employer.email);
  await page.goto(`/employer/listings/${listingId}`);
  const status = cardCalled(page, "Status");
  await expect(status).toContainText("The only place is filled.");
  await expect(status).toContainText(
    "Every place is taken, so nobody else can apply. If a student gives up their place, the listing is paused so that you can fill it again.",
  );

  // The student cancels before their college approves: the place is free again.
  await setPlacementStatus(first.student, first.placementId, "cancelled");
  expect(await listingRow(listingId)).toMatchObject({ status: "paused", closed_because_full: false });
  expect(await notificationsFor(employer.id, "listing_reopened")).toEqual({ total: 1, unread: 1 });
  await page.reload();
  await expect(status.getByText("Paused", { exact: true })).toBeVisible();
  await status.getByRole("button", { name: "Publish listing again" }).click();
  await expect(page.getByRole("status")).toContainText("live");

  // Full again, and this time closed for good.
  const second = await takePlace("Billie Student");
  await page.reload();
  await status.getByRole("link", { name: "Close for good" }).click();
  await expect(page.getByRole("heading", { name: "Close this listing for good?" })).toBeVisible();
  await expect(page.getByText("Closed for good, the listing stays closed even if a student gives up their place.")).toBeVisible();
  await page.getByRole("button", { name: "Close for good" }).click();
  await expect(page).toHaveURL(`/employer/listings/${listingId}?notice=listing-closed`);
  await expect(status).toContainText("Nobody else can apply. A closed listing cannot be reopened or changed.");
  await expect(status.getByRole("link", { name: "Close for good" })).toHaveCount(0);
  expect(await listingRow(listingId)).toMatchObject({ status: "closed", closed_because_full: false });

  await setPlacementStatus(second.student, second.placementId, "cancelled");
  expect(await listingRow(listingId)).toMatchObject({ status: "closed" });
  expect(await notificationsFor(employer.id, "listing_reopened")).toEqual({ total: 1, unread: 1 });
});
