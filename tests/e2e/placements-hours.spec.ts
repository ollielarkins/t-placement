import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./support/people";
import {
  alertSaying,
  cardCalled,
  hoursOn,
  hoursRow,
  longDate,
  notificationsFor,
  reviewHours,
  verifiedEmployer,
} from "./support/pipeline";
import { addColleague, createCollege, createStudent, daysFromToday, logHours, placeStudent } from "./support/world";

// Confirming and querying the hours a student has logged against a placement.

const hoursCard = (page: Page) => cardCalled(page, /^Hours$/);

// The day an entry is for, as the site writes it.
const dayOf = async (entryId: string) => longDate((await hoursRow(entryId))?.work_date as string);

test("confirming every waiting day at once says exactly what was confirmed", async ({ page }) => {
  const employer = await verifiedEmployer("hours-all");
  const college = await createCollege("hours-all");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const earliest = await logHours(student, placementId, { hours: 7, daysAgo: 3 });
  await logHours(student, placementId, { hours: 7.5, daysAgo: 2 });
  const latest = await logHours(student, placementId, { hours: 6.25, daysAgo: 1 });
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);

  await expect(hours.getByText("0 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByText("20.75 hours over 3 days waiting for you to confirm.")).toBeVisible();
  // Earliest first, so the oldest day is dealt with first.
  const waiting = hours.getByRole("table", { name: "Hours waiting for you to confirm" }).locator("tbody tr");
  await expect(waiting).toHaveCount(3);
  await expect(waiting.nth(0)).toContainText(await dayOf(earliest));
  await expect(waiting.nth(2)).toContainText(await dayOf(latest));

  await hours.getByRole("button", { name: "Confirm all 3 days (20.75 hours)" }).click();
  await expect(page).toHaveURL(new RegExp(`/employer/placements/${placementId}\\?notice=hours-confirmed&since=\\d+&until=\\d+#hours$`));
  await expect(hours.getByRole("status")).toHaveText(
    "You confirmed 3 days of hours, 20.75 hours in total. The student has been told.",
  );
  await expect(hours.getByText("20.75 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByText(/waiting for you to confirm/)).toHaveCount(0);
  await expect(hours.getByRole("table", { name: "Hours waiting for you to confirm" })).toHaveCount(0);
  // Confirmed days are listed latest first.
  const confirmed = hours.getByRole("table", { name: "Confirmed hours" }).locator("tbody tr");
  await expect(confirmed).toHaveCount(3);
  await expect(confirmed.nth(0)).toContainText(await dayOf(latest));
  await expect(confirmed.nth(0)).toContainText("6.25");
  await expect(confirmed.nth(0)).toContainText("Confirmed");

  for (const row of await hoursOn(placementId)) {
    expect(row).toMatchObject({ status: "confirmed", reviewed_by: employer.id });
  }
  expect(await notificationsFor(student.id, "hours_confirmed")).toEqual({ total: 3, unread: 3 });

  // The message is read from the database, so an address cannot make the page claim more.
  await page.goto(`/employer/placements/${placementId}?notice=hours-confirmed#hours`);
  await expect(hours.getByText("20.75 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByRole("status")).toHaveCount(0);
  await page.goto(`/employer/placements/${placementId}?notice=hours-confirmed&since=1000000000000&until=1000000000001#hours`);
  await expect(hours.getByText("20.75 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByRole("status")).toHaveCount(0);
});

test("a day's hours can be queried with a note, and confirmed after all", async ({ page }) => {
  const employer = await verifiedEmployer("hours-query");
  const college = await createCollege("hours-query");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const tooMany = await logHours(student, placementId, { hours: 11, daysAgo: 2, note: "Stayed late to finish the panel." });
  const fine = await logHours(student, placementId, { hours: 8, daysAgo: 1 });
  const tooManyDay = await dayOf(tooMany);
  const fineDay = await dayOf(fine);
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);

  // Querying has a page of its own: the student reads the note.
  await hours.getByRole("link", { name: `Query the hours for ${tooManyDay}` }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}/hours/${tooMany}/query`);
  await expect(page.getByRole("heading", { name: "Query these hours?", level: 1 })).toBeVisible();
  await expect(page.getByText(tooManyDay)).toBeVisible();
  await expect(page.getByText("11 hours", { exact: true })).toBeVisible();
  await expect(page.getByText("Stayed late to finish the panel.")).toBeVisible();
  await expect(page.getByText("The student will read this, so write it for them.")).toBeVisible();
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(alertSaying(page, "There is a problem")).toBeVisible();
  await expect(page.getByText("Say what needs checking")).toBeVisible();
  expect(await hoursRow(tooMany)).toMatchObject({ status: "submitted", review_note: null });

  await page.getByLabel("What needs checking?").fill("The site closed at 5pm that day.\nCould you check the hours?");
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=hours-queried#hours`);
  await expect(hours.getByRole("status")).toHaveText("You have asked the student to check those hours. They have been told.");
  await expect(hours.getByText("11 hours on 1 day queried with the student.")).toBeVisible();
  await expect(hours.getByText("8 hours on 1 day waiting for you to confirm.")).toBeVisible();
  const queried = hours.getByRole("table", { name: "Hours queried with the student" }).locator("tbody tr");
  await expect(queried).toHaveCount(1);
  await expect(queried).toContainText(tooManyDay);
  await expect(queried).toContainText("Queried");
  await expect(queried).toContainText("The site closed at 5pm that day.");
  expect(await hoursRow(tooMany)).toMatchObject({
    status: "queried",
    reviewed_by: employer.id,
    review_note: "The site closed at 5pm that day.\nCould you check the hours?",
  });
  expect(await notificationsFor(student.id, "hours_queried")).toEqual({ total: 1, unread: 1 });
  // Queried hours do not count towards the target, and cannot be queried a second time.
  await expect(hours.getByText("0 of 315 hours confirmed")).toBeVisible();
  await page.goto(`/employer/placements/${placementId}/hours/${tooMany}/query`);
  await expect(page).toHaveURL(`/employer/placements/${placementId}#hours`);

  // The student sends the day again with different hours: it comes back to be confirmed.
  await logHours(student, placementId, { hours: 9, daysAgo: 2, note: "Sorry, it was 9 hours." });
  await page.reload();
  await expect(hours.getByRole("table", { name: "Hours queried with the student" })).toHaveCount(0);
  const waiting = hours.getByRole("table", { name: "Hours waiting for you to confirm" }).locator("tbody tr");
  await expect(waiting).toHaveCount(2);
  await expect(waiting.first()).toContainText("Sorry, it was 9 hours.");
  await hours.getByRole("button", { name: `Confirm 9 hours for ${tooManyDay}` }).click();
  await expect(hours.getByRole("status")).toHaveText(`You confirmed 9 hours for ${tooManyDay}. The student has been told.`);

  // A queried day can also be confirmed as it stands, if it turns out to be right.
  await reviewHours(employer, fine, "Were you in that day?");
  await page.goto(`/employer/placements/${placementId}`);
  await expect(queried).toHaveCount(1);
  await expect(queried).toContainText("Were you in that day?");
  await queried.getByRole("button", { name: `Confirm 8 hours for ${fineDay}` }).click();
  await expect(hours.getByRole("status")).toHaveText(`You confirmed 8 hours for ${fineDay}. The student has been told.`);
  await expect(hours.getByText("17 of 315 hours confirmed")).toBeVisible();
  expect(await hoursRow(fine)).toMatchObject({ status: "confirmed", review_note: null });
});

test("hours the student changed after the page was opened are not confirmed", async ({ page }) => {
  const employer = await verifiedEmployer("hours-changed");
  const college = await createCollege("hours-changed");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const first = await logHours(student, placementId, { hours: 7, daysAgo: 2 });
  const second = await logHours(student, placementId, { hours: 7, daysAgo: 1 });
  const firstDay = await dayOf(first);
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);
  await expect(hours.getByRole("button", { name: `Confirm 7 hours for ${firstDay}` })).toBeVisible();

  // The student changes the first day while the employer is looking at the old number.
  await logHours(student, placementId, { hours: 9, daysAgo: 2 });
  await hours.getByRole("button", { name: `Confirm 7 hours for ${firstDay}` }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=hours-changed#hours`);
  await expect(
    hours.getByText("Those hours were not confirmed, because the student changed them after you opened this page. Check them below."),
  ).toBeVisible();
  await expect(hours.getByRole("status")).toHaveCount(0);
  await expect(hours.getByRole("button", { name: `Confirm 9 hours for ${firstDay}` })).toBeVisible();
  expect(await hoursRow(first)).toMatchObject({ status: "submitted", hours: 9, reviewed_by: null });

  // The same when confirming several: the unchanged day is confirmed, the changed one is left.
  await logHours(student, placementId, { hours: 8, daysAgo: 1 });
  await hours.getByRole("button", { name: "Confirm all 2 days (16 hours)" }).click();
  await expect(page).toHaveURL(new RegExp(`\\?notice=hours-some-changed&since=\\d+&until=\\d+#hours$`));
  await expect(hours.getByRole("status")).toHaveText(`You confirmed 9 hours for ${firstDay}. The student has been told.`);
  await expect(
    hours.getByText("Some days were not confirmed, because the student changed them after you opened this page. Check them below."),
  ).toBeVisible();
  await expect(hours.getByText("9 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByText("8 hours on 1 day waiting for you to confirm.")).toBeVisible();
  expect(await hoursRow(first)).toMatchObject({ status: "confirmed", hours: 9 });
  expect(await hoursRow(second)).toMatchObject({ status: "submitted", hours: 8, reviewed_by: null });
  expect(await notificationsFor(student.id, "hours_confirmed")).toEqual({ total: 1, unread: 1 });
});

test("hours a colleague dealt with a moment ago are left as they are", async ({ page }) => {
  const employer = await verifiedEmployer("hours-colleague");
  const colleague = await addColleague(employer, "hours-colleague");
  const college = await createCollege("hours-colleague");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const first = await logHours(student, placementId, { hours: 7, daysAgo: 2 });
  const second = await logHours(student, placementId, { hours: 6, daysAgo: 1 });
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);

  // Confirmed by a colleague in the meantime.
  await reviewHours(colleague, first);
  await hours.getByRole("button", { name: `Confirm 7 hours for ${await dayOf(first)}` }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?notice=hours-already-confirmed#hours`);
  await expect(hours.getByRole("status")).toHaveText("Those hours had already been confirmed.");
  expect(await hoursRow(first)).toMatchObject({ status: "confirmed", reviewed_by: colleague.id });

  // Confirmed by a colleague while the query page was open.
  await page.goto(`/employer/placements/${placementId}/hours/${second}/query`);
  await expect(page.getByRole("heading", { name: "Query these hours?", level: 1 })).toBeVisible();
  await reviewHours(colleague, second);
  await page.getByLabel("What needs checking?").fill("Was this a full day?");
  await page.getByRole("button", { name: "Query these hours" }).click();
  await expect(alertSaying(page, "These hours are already confirmed.")).toBeVisible();
  await expect(page.getByLabel("What needs checking?")).toHaveValue("Was this a full day?");
  expect(await hoursRow(second)).toMatchObject({ status: "confirmed", reviewed_by: colleague.id, review_note: null });
  expect(await notificationsFor(student.id, "hours_queried")).toEqual({ total: 0, unread: 0 });
});

test("many waiting days are confirmed a screenful at a time", async ({ page }) => {
  test.setTimeout(90_000);
  const employer = await verifiedEmployer("hours-many");
  const college = await createCollege("hours-many");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  for (let day = 27; day >= 1; day -= 1) {
    await logHours(student, placementId, { hours: 7, daysAgo: day });
  }
  const earliestDay = longDate((await hoursOn(placementId))[0]?.work_date as string);
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);

  await expect(hours.getByText("189 hours over 27 days waiting for you to confirm.")).toBeVisible();
  await expect(hours.getByText("Showing the earliest 25 of 27 days. Confirm or query these to see the rest.")).toBeVisible();
  const waiting = hours.getByRole("table", { name: "Hours waiting for you to confirm" }).locator("tbody tr");
  await expect(waiting).toHaveCount(25);
  await expect(waiting.first()).toContainText(earliestDay);

  // The button says what it will do: these 25, not all 27.
  await hours.getByRole("button", { name: "Confirm these 25 days (175 hours)" }).click();
  await expect(hours.getByRole("status")).toHaveText(
    "You confirmed 25 days of hours, 175 hours in total. The student has been told.",
  );
  await expect(hours.getByText("175 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByText("14 hours over 2 days waiting for you to confirm.")).toBeVisible();
  await expect(waiting).toHaveCount(2);
  await expect(hours.getByRole("table", { name: "Confirmed hours" }).locator("tbody tr")).toHaveCount(25);
  const rows = await hoursOn(placementId);
  expect(rows.filter((row) => row.status === "confirmed")).toHaveLength(25);
  expect(rows.filter((row) => row.status === "submitted")).toHaveLength(2);

  await hours.getByRole("button", { name: "Confirm all 2 days (14 hours)" }).click();
  await expect(hours.getByRole("status")).toHaveText(
    "You confirmed 2 days of hours, 14 hours in total. The student has been told.",
  );
  await expect(hours.getByText("189 of 315 hours confirmed")).toBeVisible();
});

test("a long record of confirmed hours shows the latest days, with the rest one link away", async ({ page }) => {
  test.setTimeout(120_000);
  const employer = await verifiedEmployer("hours-long");
  const college = await createCollege("hours-long");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({
    employer,
    college,
    student,
    listing: { start_date: daysFromToday(-70), hours_total: 400 },
  });
  for (let day = 53; day >= 1; day -= 1) {
    await reviewHours(employer, await logHours(student, placementId, { hours: 7.5, daysAgo: day }));
  }
  const logged = await hoursOn(placementId);
  const earliestDay = longDate(logged.at(0)?.work_date as string);
  const latestDay = longDate(logged.at(-1)?.work_date as string);
  await signIn(page, employer.email);
  await page.goto(`/employer/placements/${placementId}`);
  const hours = hoursCard(page);

  // The total counts every day, not only the days listed.
  await expect(hours.getByText("397.5 of 400 hours confirmed")).toBeVisible();
  await expect(hours.getByText("Showing the latest 50 of 53 confirmed days.")).toBeVisible();
  const confirmed = hours.getByRole("table", { name: "Confirmed hours" }).locator("tbody tr");
  await expect(confirmed).toHaveCount(50);
  await expect(confirmed.first()).toContainText(latestDay);

  await hours.getByRole("link", { name: "Show all confirmed days" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}?hours=all#hours`);
  await expect(confirmed).toHaveCount(53);
  await expect(confirmed.last()).toContainText(earliestDay);
  await expect(hours.getByText("Showing the latest")).toHaveCount(0);
  await expect(
    cardCalled(page, /^Status$/).getByText("2.5 more hours need to be confirmed before this placement can be marked as complete."),
  ).toBeVisible();
});

test("going back after confirming hours does not show them as still waiting", async ({ page }) => {
  const employer = await verifiedEmployer("hours-back");
  const college = await createCollege("hours-back");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  await logHours(student, placementId, { hours: 7, daysAgo: 1 });
  await signIn(page, employer.email);

  await page.goto("/employer/placements?status=hours-to-confirm");
  await expect(page.getByRole("link", { name: "Hours to confirm (1)" })).toBeVisible();
  await page.getByRole("link", { name: "Alex Student" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  const hours = cardCalled(page, /^Hours$/);
  await hours.getByRole("button", { name: /^Confirm 7 hours for/ }).click();
  await expect(page).toHaveURL(/notice=hours-confirmed/);
  await expect(hours.getByText("7 of 315 hours confirmed")).toBeVisible();

  // The browser's back button: the placement as it now is, not as it was when first opened.
  await page.goBack();
  await expect(page).toHaveURL(`/employer/placements/${placementId}`);
  await expect(hours.getByText("7 of 315 hours confirmed")).toBeVisible();
  await expect(hours.getByRole("button", { name: /^Confirm/ })).toHaveCount(0);
  // And the list no longer counts it among the placements with hours to confirm.
  await page.goBack();
  await expect(page).toHaveURL("/employer/placements?status=hours-to-confirm");
  await expect(page.getByRole("link", { name: "Hours to confirm (0)" })).toBeVisible();
  await expect(page.getByText("There are no hours waiting for you to confirm.")).toBeVisible();
});

test("a day sent again after a query waits for the employer once more, in the list and on the dashboard", async ({ page }) => {
  const employer = await verifiedEmployer("hours-resent");
  const college = await createCollege("hours-resent");
  const student = await createStudent(college, "Alex Student");
  const { placementId } = await placeStudent({ employer, college, student });
  const day = await logHours(student, placementId, { hours: 11, daysAgo: 2 });
  await signIn(page, employer.email);

  // The list and the dashboard find waiting days by their status and by their having no
  // review. This follows one day through every state, to show the two always agree.
  const tile = page.getByRole("region", { name: "Waiting for you" }).getByRole("link").nth(2);
  const tab = (count: number) => page.getByRole("link", { name: `Hours to confirm (${count})`, exact: true });
  const rows = page.getByRole("table", { name: "Placements" }).locator("tbody tr");

  // Sent for the first time: it waits for the employer.
  await expect(page).toHaveURL("/employer");
  await expect(tile).toHaveText(/^1\s*placement with hours to confirm/);
  await tile.click();
  await expect(page).toHaveURL("/employer/placements?status=hours-to-confirm");
  await expect(tab(1)).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Alex Student");

  // Queried: the day is with the student, and nothing waits for the employer.
  await reviewHours(employer, day, "Could you check the hours?");
  expect(await hoursRow(day)).toMatchObject({ status: "queried", reviewed_by: employer.id });
  await page.reload();
  await expect(tab(0)).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("There are no hours waiting for you to confirm.")).toBeVisible();
  await page.goto("/employer");
  await expect(tile).toHaveText(/^0\s*placements with hours to confirm/);

  // Sent again: it waits for the employer once more, with the old review gone.
  expect(await logHours(student, placementId, { hours: 9, daysAgo: 2 })).toBe(day);
  expect(await hoursRow(day)).toMatchObject({ status: "submitted", reviewed_by: null, reviewed_at: null, review_note: null });
  await page.reload();
  await expect(tile).toHaveText(/^1\s*placement with hours to confirm/);
  await tile.click();
  await expect(tab(1)).toHaveAttribute("aria-current", "page");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Alex Student");

  // Confirmed: nothing waits any longer.
  await reviewHours(employer, day);
  expect(await hoursRow(day)).toMatchObject({ status: "confirmed", reviewed_by: employer.id });
  await page.reload();
  await expect(tab(0)).toHaveAttribute("aria-current", "page");
  await page.goto("/employer");
  await expect(tile).toHaveText(/^0\s*placements with hours to confirm/);
});
