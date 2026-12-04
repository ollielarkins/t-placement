import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { verifiedEmployer } from "./support/pipeline";
import { actingAs, applyTo, createCollege, createStudent, daysFromToday, sendMessage, setListingStatus, threadFor } from "./support/world";

// Applications are asked for by their listings' ids, a hundred listings to a request. An
// organisation with more listings than that has its applications read in more than one
// request, and the answers are put together again.

test("an organisation with more than a hundred listings sees all its applications and conversations", async ({ page }) => {
  test.setTimeout(90_000);
  const employer = await verifiedEmployer("many-listings");
  const college = await createCollege("many-listings", { name: "Riverside College" });
  const student = await createStudent(college, "Alex Student");

  const client = await actingAs(employer);
  const made = await client
    .from("listings")
    .insert(
      Array.from({ length: 104 }, (_, index) => ({
        employer_id: employer.organisationId,
        title: `Placement ${String(index + 1).padStart(3, "0")}`,
        description: "Work alongside our engineers on wiring, testing and fault finding, with a named supervisor.",
        route_id: 9,
        postcode: "MK40 1AB",
        start_date: daysFromToday(30),
        places: 2,
      })),
    )
    .select("id, title");
  expect(made.error).toBeNull();
  expect(made.data).toHaveLength(104);

  // The listings are asked about in the order of their ids, so the first hundred ids go in
  // one request and the last four in another. One listing is taken from each end of each.
  const inIdOrder = (made.data as { id: string; title: string }[]).sort((a, b) => (a.id < b.id ? -1 : 1));
  const [first, hundredth, hundredAndFirst, last] = [inIdOrder[0], inIdOrder[99], inIdOrder[100], inIdOrder[103]];
  if (!first || !hundredth || !hundredAndFirst || !last) throw new Error("The listings were not made");

  // The student applies to the four, going back and forth between the two requests.
  const appliedTo = [first, hundredAndFirst, hundredth, last];
  const applications: string[] = [];
  for (const listing of appliedTo) {
    await setListingStatus(employer, listing.id, "live");
    applications.push(await applyTo(student, listing.id));
  }
  const [firstApplication, , , lastApplication] = applications;
  if (!firstApplication || !lastApplication) throw new Error("The applications were not made");
  // A conversation on each side of the divide, the later one about the last listing.
  await sendMessage(student, await threadFor({ applicationId: firstApplication }), "Is there somewhere to leave my bike?");
  await sendMessage(student, await threadFor({ applicationId: lastApplication }), "What time should I arrive?");

  await signIn(page, employer.email);

  // The dashboard counts all four.
  await expect(page).toHaveURL("/employer");
  const waiting = page.getByRole("region", { name: "Waiting for you" }).getByRole("link");
  await expect(waiting.nth(0)).toHaveText(/^4\s*new applications\s*Applications waiting/);
  await expect(page.getByRole("region", { name: "Where things stand" }).getByRole("link").nth(1)).toHaveText(/^4\s*live listings/);

  // So does the list, newest first, whichever request each one came back in.
  await waiting.nth(0).click();
  await expect(page).toHaveURL("/employer/applications");
  const tabs = page.getByRole("navigation", { name: "Applications by status" });
  await expect(tabs.getByRole("link")).toHaveText([
    "New (4)",
    "Shortlisted (0)",
    "Offer made (0)",
    "Offer accepted (0)",
    "Not successful (0)",
    "Withdrawn (0)",
    "All (4)",
  ]);
  const rows = page.getByRole("table", { name: "Applications" }).locator("tbody tr");
  await expect(rows).toHaveCount(4);
  for (const [index, listing] of [...appliedTo].reverse().entries()) {
    await expect(rows.nth(index)).toContainText(listing.title);
  }

  // One listing from the second request, on its own.
  await page.goto(`/employer/applications?listing=${last.id}`);
  await expect(page.getByText(`Showing applications for ${last.title} only.`)).toBeVisible();
  await expect(tabs.getByRole("link", { name: "New (1)" })).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(1);

  // Both conversations are on the messages page, the later one first.
  await page.goto("/employer/messages");
  const conversations = page.getByRole("list", { name: "Conversations" }).getByRole("listitem");
  await expect(conversations).toHaveCount(2);
  await expect(conversations.nth(0)).toContainText(`Application: ${last.title}`);
  await expect(conversations.nth(0)).toContainText("What time should I arrive?");
  await expect(conversations.nth(1)).toContainText(`Application: ${first.title}`);
  await expect(conversations.nth(1)).toContainText("Is there somewhere to leave my bike?");
});
