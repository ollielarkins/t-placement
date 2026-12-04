// Notifications for new messages and for concerns: who is told, who is not, and that a
// thread never piles up more than one unread notification per person.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, overlap, daysFromToday, forgetLimits,
  makeAdmin, makeCollege, makeCollegeStaff, makeStudent, joinOrganisation, makeVerifiedEmployer,
  makeLiveListing, threadOf,
} from './helpers.mjs';

const id = {};

// Who is who, so a failed assertion reads as names rather than ids.
const nameOf = (userId) => Object.entries(id).find(([, value]) => value === userId)?.[0] ?? userId;

const SEND = 'insert into public.messages (thread_id, body) values ($1, $2)';
const send = (user, thread, body = 'Hello') => rows(user, SEND, [thread, body]);
const unreadFor = async (thread) => (await ownerRows(
  "select user_id from public.notifications where kind = 'message_received' and read_at is null and payload ->> 'thread_id' = $1",
  [thread])).map((r) => nameOf(r.user_id)).sort();
const everyoneReads = (thread) => ownerRows(
  "update public.notifications set read_at = now() where kind = 'message_received' and read_at is null and payload ->> 'thread_id' = $1",
  [thread]);
const mine = (user, thread) => rows(user,
  "select id, payload, read_at from public.notifications where kind = 'message_received' and payload ->> 'thread_id' = $1 order by created_at",
  [thread]);

const raise = async (user, fields) => {
  const report = { category: 'other', body: 'Something is not right.', ...fields };
  const columns = Object.keys(report);
  const [row] = await rows(user,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(report));
  return row.id;
};
const toldAbout = async (report) => (await ownerRows(
  "select user_id from public.notifications where kind = 'report_raised' and payload ->> 'report_id' = $1", [report],
)).map((r) => nameOf(r.user_id)).sort();

const selfFound = (student, extra = {}) => rpc(student, 'log_self_found_placement', {
  p_role_title: 'Garage assistant', p_start_date: daysFromToday(10), p_end_date: daysFromToday(60),
  p_employer_name: 'Corner Garage', p_employer_email: 'garage@example.test', ...extra,
});

// The same people send many messages here, faster than the limit on messages allows.
beforeEach(forgetLimits);

test('setup: an employer, two colleges, students, an application and its thread', async () => {
  id.admin = await makeAdmin('notify-admin@example.test');
  id.admin2 = await makeAdmin('notify-admin2@example.test');
  ({ user: id.boss, org: id.org } = await makeVerifiedEmployer('notify-boss@example.test', 'Notify Ltd', id.admin));
  id.colleague = await joinOrganisation('notify-colleague@example.test', id.org, 'member');
  ({ user: id.rival, org: id.rivalOrg } = await makeVerifiedEmployer('notify-rival@example.test', 'Notify Rival Ltd', id.admin));
  ({ org: id.college, staff: id.staff } = await makeCollege('Notify College', 'notify-college.example.test', 'staff@notify-college.example.test'));
  id.staff2 = await makeCollegeStaff('staff2@notify-college.example.test', id.college);
  ({ org: id.otherCollege, staff: id.otherStaff } = await makeCollege('Other Notify College', 'other-notify-college.example.test', 'staff@other-notify-college.example.test'));
  id.student = await makeStudent('student@notify-college.example.test', id.college);
  id.pendingStudent = await makeStudent('notify-pending@example.test', id.college);

  id.listing = await makeLiveListing(id.boss, id.org, { places: 5 });
  id.application = await rpc(id.student, 'apply_to_listing', { p_listing_id: id.listing });
  id.thread = await threadOf('application_id', id.application);
});

// ---------------------------------------------------------------------------
// New messages
// ---------------------------------------------------------------------------

test('a new message tells the other side, never the sender', async () => {
  await send(id.student, id.thread, 'Is the placement still open?');
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague']);
  const [note] = await mine(id.boss, id.thread);
  assert.deepEqual(note.payload, { thread_id: id.thread, application_id: id.application });

  await send(id.boss, id.thread, 'Yes, it is.');
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague', 'student']);
  assert.equal((await mine(id.student, id.thread)).length, 1);
});

test('a thread never has two unread notifications for the same person', async () => {
  for (const body of ['One', 'Two', 'Three']) await send(id.student, id.thread, body);
  assert.equal((await mine(id.boss, id.thread)).length, 1);
  assert.equal((await mine(id.colleague, id.thread)).length, 1);

  // Once it has been read, the next message notifies again.
  assert.equal(await count(id.boss, "update public.notifications set read_at = now() where kind = 'message_received' and read_at is null"), 1);
  await send(id.student, id.thread, 'Four');
  const notes = await mine(id.boss, id.thread);
  assert.equal(notes.length, 2);
  assert.equal(notes.filter((n) => n.read_at === null).length, 1);
  assert.equal((await mine(id.colleague, id.thread)).length, 1);

  // Marking the old one unread again would make two, so the database refuses.
  await assert.rejects(
    rows(id.boss, 'update public.notifications set read_at = null where id = $1', [notes.find((n) => n.read_at).id]),
    (error) => error.code === '23505',
  );

  // A different thread is counted separately.
  const second = await makeLiveListing(id.boss, id.org);
  const application = await rpc(id.student, 'apply_to_listing', { p_listing_id: second });
  const thread = await threadOf('application_id', application);
  await send(id.student, thread, 'About the other placement');
  assert.deepEqual(await unreadFor(thread), ['boss', 'colleague']);
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague', 'student']);
});

test('college staff and T-Placement admins hear about an application thread only once they have joined in', async () => {
  await everyoneReads(id.thread);
  await send(id.student, id.thread, 'Any news?');
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague']);

  await everyoneReads(id.thread);
  await send(id.staff, id.thread, 'College here: the student is free on Tuesdays.');
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague', 'student']);

  await everyoneReads(id.thread);
  await send(id.admin, id.thread, 'T-Placement here, checking in.');
  assert.deepEqual(await unreadFor(id.thread), ['boss', 'colleague', 'staff', 'student']);

  // From now on those two are told; their colleagues who never wrote are not.
  await everyoneReads(id.thread);
  await send(id.student, id.thread, 'Thank you.');
  assert.deepEqual(await unreadFor(id.thread), ['admin', 'boss', 'colleague', 'staff']);
});

test('on a placement thread the student\'s college is told too', async () => {
  await rpc(id.boss, 'set_application_status', { p_application_id: id.application, p_status: 'offered' });
  id.placement = await rpc(id.student, 'accept_offer', { p_application_id: id.application });
  id.placementThread = await threadOf('placement_id', id.placement);

  await send(id.student, id.placementThread, 'Looking forward to starting.');
  assert.deepEqual(await unreadFor(id.placementThread), ['boss', 'colleague', 'staff', 'staff2']);
  const [note] = await mine(id.staff, id.placementThread);
  assert.deepEqual(note.payload, { thread_id: id.placementThread, placement_id: id.placement });

  await everyoneReads(id.placementThread);
  await send(id.staff2, id.placementThread, 'We will visit in week two.');
  assert.deepEqual(await unreadFor(id.placementThread), ['boss', 'colleague', 'staff', 'student']);
});

test('a self-found placement with an employer who is not on T-Placement: student and college', async () => {
  id.solo = await makeStudent('solo@notify-college.example.test', id.college);
  const placement = await selfFound(id.solo);
  const thread = await threadOf('placement_id', placement);
  await send(id.solo, thread, 'I have sent the employer the form.');
  assert.deepEqual(await unreadFor(thread), ['staff', 'staff2']);
  await send(id.staff, thread, 'Thanks, we will check it.');
  assert.deepEqual(await unreadFor(thread), ['solo', 'staff', 'staff2']);
});

test('college staff are not told while the college has not confirmed the student', async () => {
  // A student has to be confirmed to log a placement, and the college cannot drop a student
  // who has one. So the placement is logged while the student is confirmed and the link is
  // then taken back as the database owner.
  await rpc(id.staff, 'set_student_college_link', { p_student_id: id.pendingStudent, p_status: 'confirmed' });
  id.pendingPlacement = await selfFound(id.pendingStudent);
  await ownerRows("update public.students set college_link_status = 'pending' where profile_id = $1", [id.pendingStudent]);
  const thread = await threadOf('placement_id', id.pendingPlacement);
  await send(id.pendingStudent, thread, 'Hello?');
  assert.deepEqual(await unreadFor(thread), []);
  // They cannot read or write on it either.
  assert.equal((await rows(id.staff, 'select 1 from public.messages where thread_id = $1', [thread])).length, 0);
  await assert.rejects(send(id.staff, thread, 'Hello'), /row-level security/);

  // Once the college confirms the student, they are told like anyone else's college.
  await rpc(id.staff, 'set_student_college_link', { p_student_id: id.pendingStudent, p_status: 'confirmed' });
  await send(id.pendingStudent, thread, 'Hello again');
  assert.deepEqual(await unreadFor(thread), ['staff', 'staff2']);
  // Back to unconfirmed for the tests below, again as the database owner.
  await ownerRows("update public.students set college_link_status = 'pending' where profile_id = $1", [id.pendingStudent]);
});

test('people who have lost access to a thread are no longer told about it', async () => {
  id.leaver = await joinOrganisation('notify-leaver@example.test', id.org, 'member');
  id.second = await makeStudent('second@notify-college.example.test', id.college);
  const application = await rpc(id.second, 'apply_to_listing', { p_listing_id: id.listing });
  const thread = await threadOf('application_id', application);
  await send(id.staff, thread, 'College here.');
  await everyoneReads(thread);
  await send(id.second, thread, 'Hello');
  assert.deepEqual(await unreadFor(thread), ['boss', 'colleague', 'leaver', 'staff']);

  await everyoneReads(thread);
  assert.equal(await count(id.boss, 'delete from public.memberships where user_id = $1', [id.leaver]), 1);
  await rpc(id.staff, 'set_student_college_link', { p_student_id: id.second, p_status: 'rejected' });
  // With no college watching, the student and the employer cannot write. T-Placement can.
  await assert.rejects(send(id.second, thread, 'Hello again'), /on hold/);
  await send(id.admin, thread, 'A note from T-Placement.');
  assert.deepEqual(await unreadFor(thread), ['boss', 'colleague', 'second']);
});

test('two messages at the same moment still leave one unread notification each', async () => {
  await everyoneReads(id.thread);
  const outcome = await overlap(
    { user: id.student, text: SEND, params: [id.thread, 'At the same moment'] },
    { user: id.colleague, text: SEND, params: [id.thread, 'So am I'] },
  );
  assert.equal(outcome.error, undefined);
  const perPerson = await ownerRows(
    `select user_id, count(*)::int as n from public.notifications
     where kind = 'message_received' and read_at is null and payload ->> 'thread_id' = $1 group by user_id`, [id.thread]);
  assert.deepEqual(perPerson.map((r) => nameOf(r.user_id)).sort(), ['admin', 'boss', 'colleague', 'staff', 'student']);
  assert.ok(perPerson.every((r) => r.n === 1));
});

test('outsiders cannot post on a thread, and nobody writes notifications themselves', async () => {
  await everyoneReads(id.thread);
  for (const [who, user] of Object.entries({ 'another employer': id.rival, 'another college': id.otherStaff, 'another student': id.solo })) {
    await assert.rejects(send(user, id.thread, 'Let me in'), /row-level security/, who);
  }
  await assert.rejects(send(null, id.thread, 'Let me in'), /permission denied/);
  assert.deepEqual(await unreadFor(id.thread), []);

  await assert.rejects(rows(id.student,
    "insert into public.notifications (user_id, kind, payload) values ($1, 'message_received', '{}')", [id.boss]), /permission denied/);
  await assert.rejects(rows(id.student, "update public.notifications set payload = '{}'"), /permission denied/);
  await assert.rejects(rows(id.student, 'delete from public.notifications'), /permission denied/);
  assert.equal(await count(id.rival, "update public.notifications set read_at = now() where kind = 'message_received'"), 0);
});

// ---------------------------------------------------------------------------
// Concerns
// ---------------------------------------------------------------------------

test('a concern about a listing reaches every T-Placement admin, without its text', async () => {
  const report = await raise(id.student, {
    listing_id: id.listing, category: 'listing', body: 'This advert asks for money up front. PRIVATE-WORDS',
  });
  assert.deepEqual(await toldAbout(report), ['admin', 'admin2']);
  const [note] = await rows(id.admin, "select payload from public.notifications where kind = 'report_raised'");
  assert.deepEqual(note.payload, { report_id: report, category: 'listing' });
  const [leak] = await ownerRows("select count(*)::int as n from public.notifications where payload::text like '%PRIVATE-WORDS%'");
  assert.equal(leak.n, 0);
});

test('a concern about a placement also reaches the student\'s college staff', async () => {
  const fromStudent = await raise(id.student, { placement_id: id.placement, category: 'safeguarding' });
  assert.deepEqual(await toldAbout(fromStudent), ['admin', 'admin2', 'staff', 'staff2']);
  const fromEmployer = await raise(id.boss, { placement_id: id.placement, category: 'conduct' });
  assert.deepEqual(await toldAbout(fromEmployer), ['admin', 'admin2', 'staff', 'staff2']);
  const [note] = await rows(id.staff2, "select payload from public.notifications where kind = 'report_raised' and payload ->> 'report_id' = $1", [fromStudent]);
  assert.deepEqual(note.payload, { report_id: fromStudent, category: 'safeguarding' });
});

test('a concern that is not about a placement or listing goes to T-Placement admins only', async () => {
  const report = await raise(id.student, { category: 'other' });
  assert.deepEqual(await toldAbout(report), ['admin', 'admin2']);
});

test('the person who raised a concern is not notified about it', async () => {
  const fromStaff = await raise(id.staff, { placement_id: id.placement, category: 'health_and_safety' });
  assert.deepEqual(await toldAbout(fromStaff), ['admin', 'admin2', 'staff2']);
  const fromAdmin = await raise(id.admin, { placement_id: id.placement, category: 'other' });
  assert.deepEqual(await toldAbout(fromAdmin), ['admin2', 'staff', 'staff2']);
});

test('the person a concern is about is not notified about it', async () => {
  const aboutStaff = await raise(id.student, { placement_id: id.placement, about_user_id: id.staff2, category: 'conduct' });
  assert.deepEqual(await toldAbout(aboutStaff), ['admin', 'admin2', 'staff']);
  const aboutAdmin = await raise(id.student, { about_user_id: id.admin2, category: 'conduct' });
  assert.deepEqual(await toldAbout(aboutAdmin), ['admin']);
  const aboutEmployer = await raise(id.student, { placement_id: id.placement, about_user_id: id.boss, category: 'safeguarding' });
  assert.deepEqual(await toldAbout(aboutEmployer), ['admin', 'admin2', 'staff', 'staff2']);
});

test('a college that has not confirmed the student is not told about a concern', async () => {
  const report = await raise(id.pendingStudent, { placement_id: id.pendingPlacement, category: 'safeguarding' });
  assert.deepEqual(await toldAbout(report), ['admin', 'admin2']);
  assert.equal((await rows(id.staff, 'select 1 from public.reports where id = $1', [report])).length, 0);
});

test('a concern cannot be raised about a placement the reporter cannot see, so nobody is notified', async () => {
  const [before] = await ownerRows("select count(*)::int as n from public.notifications where kind = 'report_raised'");
  for (const [who, user] of Object.entries({ 'another employer': id.rival, 'another college': id.otherStaff, 'another student': id.solo })) {
    await assert.rejects(raise(user, { placement_id: id.placement, category: 'other' }), /row-level security/, who);
  }
  await assert.rejects(raise(null, { category: 'other' }), /permission denied/);
  const [after] = await ownerRows("select count(*)::int as n from public.notifications where kind = 'report_raised'");
  assert.equal(after.n, before.n);
});
