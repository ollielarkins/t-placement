import { expect, test } from "@playwright/test";
import { signIn } from "./support/people";
import { expectSentToSignIn, manyMessages, notificationsFor, sharedAdmin, verifiedEmployer } from "./support/pipeline";
import {
  addColleague,
  applyTo,
  createCollege,
  createStudent,
  placeStudent,
  publishListing,
  sendMessage,
  threadFor,
} from "./support/world";

// The messages page: the organisation's conversations, the most recently active first.

const SENT = String.raw`\d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2}`;
// The last cell of a row: who wrote the last message, when, and how it begins.
const last = (author: string, words: string) => new RegExp(`^${author} on ${SENT}\\s*${words}$`);

test("conversations are listed with the most recently active first, each leading to its thread", async ({ page }) => {
  test.setTimeout(90_000);
  const employer = await verifiedEmployer("inbox-story");
  const colleague = await addColleague(employer, "inbox-colleague");
  const college = await createCollege("inbox-story");
  const admin = await sharedAdmin();
  const [alex, billie, casey, dana, eli] = await Promise.all(
    ["Alex Student", "Billie Student", "Casey Student", "Dana Student", "Eli Student"].map((name) => createStudent(college, name)),
  );
  if (!alex || !billie || !casey || !dana || !eli) throw new Error("The students were not created");
  const workshop = await publishListing(employer, { title: "Workshop assistant", places: 5 });
  const alexApplication = await applyTo(alex, workshop);
  const danaApplication = await applyTo(dana, workshop);
  const eliApplication = await applyTo(eli, workshop);
  // Casey applies and nobody writes: no conversation to list.
  await applyTo(casey, workshop);
  const placed = await placeStudent({ employer, college, student: billie, listing: { title: "Site engineer placement" } });

  const alexThread = await threadFor({ applicationId: alexApplication });
  const billieApplicationThread = await threadFor({ applicationId: placed.applicationId });
  const billiePlacementThread = await threadFor({ placementId: placed.placementId });
  const long = `Please bring ${"your boots and ".repeat(12)}a pen.`;
  const markup = "<b>Bring</b> your boots & a pen <script>window.injected = true</script>";

  // One message on each of five threads, oldest first.
  await sendMessage(alex, alexThread, "What time should I arrive?\nAnd where can I leave my bike?");
  await sendMessage(employer, billieApplicationThread, markup);
  await sendMessage(college.staff, billiePlacementThread, "Thank you. I have seen Billie's hours too.");
  await sendMessage(colleague, await threadFor({ applicationId: danaApplication }), long);
  await sendMessage(admin, await threadFor({ applicationId: eliApplication }), "We are here if you need us.");
  const before = await notificationsFor(employer.id, "message_received");
  expect(before.unread).toBeGreaterThan(0);

  await signIn(page, employer.email);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Messages" }).click();
  await expect(page).toHaveURL("/employer/messages");
  await expect(page.getByRole("heading", { name: "Messages", level: 1 })).toBeVisible();

  const rows = page.getByRole("table", { name: "Conversations" }).locator("tbody tr");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0).locator("td")).toHaveText([
    "Eli Student (Application: Workshop assistant)",
    "Application: Workshop assistant",
    last("Pat Admin, T-Placement", String.raw`We are here if you need us\.`),
  ]);
  // A long line is cut at the end of a word.
  await expect(rows.nth(1).locator("td")).toHaveText([
    "Dana Student (Application: Workshop assistant)",
    "Application: Workshop assistant",
    last("Robin Colleague", `Please bring ${"your boots and ".repeat(6)}your boots and…`),
  ]);
  await expect(rows.nth(2).locator("td")).toHaveText([
    "Billie Student (Placement: Site engineer placement)",
    "Placement: Site engineer placement",
    last("Chris College, college staff", String.raw`Thank you\. I have seen Billie's hours too\.`),
  ]);
  // The reader's own message, and anything that looks like HTML shown as the text it is.
  await expect(rows.nth(3).locator("td").nth(0)).toHaveText("Billie Student (Application: Site engineer placement)");
  await expect(rows.nth(3).locator("td").nth(2)).toContainText("Sam Tester (you) on ");
  await expect(rows.nth(3).locator("td").nth(2)).toContainText(markup);
  await expect(page.locator("td b, td script")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { injected?: boolean }).injected)).toBeUndefined();
  // Only the first line of a message, with a sign that it goes on.
  await expect(rows.nth(4).locator("td")).toHaveText([
    "Alex Student (Application: Workshop assistant)",
    "Application: Workshop assistant",
    last("Alex Student, student", String.raw`What time should I arrive\? …`),
  ]);
  await expect(page.getByText("Casey Student")).toHaveCount(0);
  await expect(page.getByText(/Showing the \d+ conversations/)).toHaveCount(0);

  // Looking at the list marks nothing as read.
  expect(await notificationsFor(employer.id, "message_received")).toEqual(before);

  // Each row leads to the thread, on the application's page or the placement's.
  await page.getByRole("link", { name: "Billie Student (Placement: Site engineer placement)" }).click();
  await expect(page).toHaveURL(`/employer/placements/${placed.placementId}#messages`);
  await expect(page.getByRole("heading", { name: "Messages with Billie Student" })).toBeInViewport();
  await page.goBack();
  await page.getByRole("link", { name: "Alex Student (Application: Workshop assistant)" }).click();
  await expect(page).toHaveURL(`/employer/applications/${alexApplication}#messages`);
  await expect(page.getByRole("heading", { name: "Messages with Alex Student" })).toBeInViewport();
  expect(await notificationsFor(employer.id, "message_received")).toEqual(before);

  // A new message brings its conversation to the top.
  await sendMessage(alex, alexThread, "Thank you, see you on Monday.");
  await page.goto("/employer/messages");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0).locator("td").nth(2)).toHaveText(last("Alex Student, student", String.raw`Thank you, see you on Monday\.`));
  await expect(rows.nth(1).locator("td").nth(0)).toHaveText("Eli Student (Application: Workshop assistant)");
});

test("only the 50 most recently active conversations are listed, and the page says so", async ({ page }) => {
  test.setTimeout(240_000);
  const employer = await verifiedEmployer("inbox-many");
  const college = await createCollege("inbox-many");
  const students = await Promise.all(["Alex Student", "Billie Student", "Casey Student"].map((name) => createStudent(college, name)));

  // 51 conversations: three students apply to each of 17 listings, and the employer
  // writes to each of them in turn. Conversation 1 is the oldest.
  const threads: string[] = [];
  for (let listing = 1; listing <= 17; listing += 1) {
    const listingId = await publishListing(employer, { title: `Placement ${String(listing).padStart(2, "0")}`, places: 3 });
    const applications = await Promise.all(students.map((student) => applyTo(student, listingId)));
    for (const applicationId of applications) threads.push(await threadFor({ applicationId }));
  }
  expect(threads).toHaveLength(51);
  const numbered = (index: number) => `Message ${String(index + 1).padStart(2, "0")}.`;
  for (const [index, threadId] of threads.entries()) await sendMessage(employer, threadId, numbered(index));

  await signIn(page, employer.email);
  await page.goto("/employer/messages");
  const rows = page.getByRole("table", { name: "Conversations" }).locator("tbody tr");
  const lastWords = (row: number) => rows.nth(row).locator("td").nth(2);
  await expect(rows).toHaveCount(50);
  await expect(
    page.getByText(
      "Showing the 50 conversations with the most recent messages. An older conversation can be opened from its application or its placement.",
    ),
  ).toBeVisible();
  await expect(lastWords(0)).toContainText("Message 51.");
  await expect(lastWords(49)).toContainText("Message 02.");
  await expect(page.getByText("Message 01.")).toHaveCount(0);

  // One very long conversation does not crowd the others out: the list still has the last
  // word of each of the 50 most recent.
  const busiest = threads[50] as string;
  await manyMessages(busiest, employer.id, 100);
  await sendMessage(students[2] as (typeof students)[number], busiest, "The latest word.");
  await page.reload();
  await expect(rows).toHaveCount(50);
  await expect(lastWords(0)).toContainText("Casey Student, student on ");
  await expect(lastWords(0)).toContainText("The latest word.");
  await expect(lastWords(1)).toContainText("Message 50.");
  await expect(lastWords(49)).toContainText("Message 02.");
  await expect(page.getByText("An earlier word.")).toHaveCount(0);

  // The oldest conversation comes back to the top when someone writes on it, and the one
  // that was last drops off.
  await sendMessage(students[0] as (typeof students)[number], threads[0] as string, "Is the place still open?");
  await page.reload();
  await expect(rows).toHaveCount(50);
  await expect(lastWords(0)).toContainText("Is the place still open?");
  await expect(lastWords(49)).toContainText("Message 03.");
  await expect(page.getByText("Message 02.")).toHaveCount(0);
});

test("an organisation sees only its own conversations, and each member sees which words are theirs", async ({ page }) => {
  const employer = await verifiedEmployer("inbox-owner");
  const colleague = await addColleague(employer, "inbox-member");
  const outsider = await verifiedEmployer("inbox-outsider", "Other Engineering Ltd");
  const college = await createCollege("inbox-owner");
  const student = await createStudent(college, "Alex Student");
  const applicationId = await applyTo(student, await publishListing(employer, { title: "Workshop assistant" }));
  await sendMessage(employer, await threadFor({ applicationId }), "Please come to reception for 9 o'clock.");
  const rows = page.getByRole("table", { name: "Conversations" }).locator("tbody tr");

  // Another employer has nothing to see, and is told where conversations come from.
  await signIn(page, outsider.email);
  await page.goto("/employer/messages");
  await expect(page.getByText("No messages yet")).toBeVisible();
  await expect(page.getByText("A conversation appears here once someone has sent a message.")).toBeVisible();
  await expect(page.getByRole("link", { name: "See your applications" })).toHaveAttribute("href", "/employer/applications");
  await expect(page.getByRole("link", { name: "See your placements" })).toHaveAttribute("href", "/employer/placements");
  await expect(page.getByText("Alex Student")).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  // A plain member of the organisation sees its conversations. The words are a colleague's, not theirs.
  await signIn(page, colleague.email);
  await page.goto("/employer/messages");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator("td").nth(2)).toHaveText(last("Sam Tester", String.raw`Please come to reception for 9 o'clock\.`));
  await page.getByRole("link", { name: "Alex Student (Application: Workshop assistant)" }).click();
  await expect(page).toHaveURL(`/employer/applications/${applicationId}#messages`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  // The person who wrote them sees "(you)".
  await signIn(page, employer.email);
  await page.goto("/employer/messages");
  await expect(rows.locator("td").nth(2)).toHaveText(last(String.raw`Sam Tester \(you\)`, String.raw`Please come to reception for 9 o'clock\.`));
});

test("the messages page is for signed-in employers only", async ({ page }) => {
  await expectSentToSignIn(page, "/employer/messages");

  const employer = await verifiedEmployer("inbox-not-for");
  const college = await createCollege("inbox-not-for");
  const student = await createStudent(college);
  const applicationId = await applyTo(student, await publishListing(employer));
  await sendMessage(student, await threadFor({ applicationId }), "Is there a canteen?");

  // The student and their college can read the thread in the database. This page is still not theirs.
  await signIn(page, student.email);
  await page.goto("/employer/messages");
  await expect(page).toHaveURL("/coming-soon");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, college.staff.email);
  await page.goto("/employer/messages");
  await expect(page).toHaveURL("/coming-soon");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await signIn(page, (await sharedAdmin()).email);
  await page.goto("/employer/messages");
  await expect(page).toHaveURL("/admin");
});
