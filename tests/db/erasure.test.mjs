// A person can be deleted. Deleting someone's account (as T-Placement does, through Auth, with
// no one signed in) removes them and what is only theirs, and keeps the records other people
// rely on with the link to the person taken out:
//   * a student's own record, applications, placements, hours and conversations go with them;
//   * concerns stay, whoever raised them, handled them or is named in them;
//   * an organisation, its documents (still checked) and its listings stay when the person
//     who made, uploaded, checked or verified them goes, also when the employer could not put
//     a listing live today;
//   * messages stay in the conversation, still marked with the side that wrote them;
//   * decisions and confirmed hours stay as they were made;
//   * invitations the person sent go with them, so none is left looking like one T-Placement
//     sent itself.
// A new message or concern still needs the person who wrote it.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeVerifiedEmployer,
  joinOrganisation, makeLiveListing, placeStudent, threadOf, forgetLimits, todayIso,
} from './helpers.mjs';

const id = {};

// What Auth does when T-Placement deletes an account.
const deleteAccount = (userId) => ownerRows('delete from auth.users where id = $1', [userId]);
const one = async (text, params) => (await ownerRows(text, params))[0];
const exists = async (table, rowId) => (await ownerRows(`select 1 from public.${table} where id = $1`, [rowId])).length === 1;
const say = async (userId, thread, body) =>
  (await rows(userId, 'insert into public.messages (thread_id, body) values ($1, $2) returning id', [thread, body]))[0].id;
const raise = async (userId, report) => {
  const columns = Object.keys(report);
  return (await rows(userId,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(report)))[0].id;
};

before(async () => {
  id.admin = await makeAdmin('erase-admin@example.test');
  id.otherAdmin = await makeAdmin('erase-admin-2@example.test'); // T-Placement keeps an admin
  const college = await makeCollege('Erase College', 'erase.example.test', 'tutor@erase.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.secondTutor = await makeCollegeStaff('second-tutor@erase.example.test', id.college);

  // An employer whose only admin did everything an employer admin can do.
  const employer = await makeVerifiedEmployer('boss@erase-employer.example.test', 'Erase Employer Ltd', id.admin);
  id.boss = employer.user;
  id.employer = employer.org;
  [id.document] = (await ownerRows('select id from public.documents where organisation_id = $1 order by created_at limit 1', [id.employer])).map((d) => d.id);
  id.member = await joinOrganisation('member@erase-employer.example.test', id.employer, 'member');
  await ownerRows('update public.invitations set invited_by = $1 where organisation_id = $2', [id.boss, id.employer]);
  id.waitingInvitation = await rpc(id.boss, 'invite_to_organisation', {
    p_organisation_id: id.employer, p_email: 'later@erase-employer.example.test', p_user_role: 'employer',
  });
  id.listing = await makeLiveListing(id.boss, id.employer, { places: 3 });

  // A student who did everything a student can do, placed with that employer.
  id.student = await makeStudent('student@erase.example.test', id.college);
  const placed = await placeStudent(id.student, id.boss, id.listing);
  id.application = placed.application;
  id.placement = placed.placement;
  await rpc(id.tutor, 'decide_placement', { p_placement_id: id.placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: id.placement, p_status: 'in_progress' });
  id.hours = await rpc(id.student, 'log_hours', { p_placement_id: id.placement, p_work_date: todayIso(), p_hours: 7 });
  await rpc(id.boss, 'review_hours', { p_hours_log_id: id.hours, p_confirm: true, p_expected_hours: 7 });
  id.thread = await threadOf('placement_id', id.placement);
  id.studentMessage = await say(id.student, id.thread, 'Hello, I start on Monday.');
  id.bossMessage = await say(id.boss, id.thread, 'See you at nine.');
  id.tutorMessage = await say(id.tutor, id.thread, 'I will visit in week two.');
  id.studentConcern = await raise(id.student, { placement_id: id.placement, category: 'other', body: 'A question about my placement.' });
  id.bossConcern = await raise(id.boss, { placement_id: id.placement, about_user_id: id.student, category: 'conduct', body: 'Late twice.' });
  await rpc(id.admin, 'admin_set_report_status', { p_report_id: id.bossConcern, p_status: 'investigating' });

  // A second student on the same listing, whose conversation the boss also wrote in.
  id.secondStudent = await makeStudent('second@erase.example.test', id.college);
  id.secondApplication = await rpc(id.secondStudent, 'apply_to_listing', { p_listing_id: id.listing });
  id.secondThread = await threadOf('application_id', id.secondApplication);
  id.bossToSecond = await say(id.boss, id.secondThread, 'Thanks for applying.');
  await say(id.secondStudent, id.secondThread, 'Thank you.');

  // A third student, whose placement the tutor approved and whose hours the boss confirmed.
  id.thirdStudent = await makeStudent('third@erase.example.test', id.college);
  id.thirdPlacement = (await placeStudent(id.thirdStudent, id.boss, id.listing)).placement;
  await rpc(id.tutor, 'decide_placement', { p_placement_id: id.thirdPlacement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: id.thirdPlacement, p_status: 'in_progress' });
  id.thirdHours = await rpc(id.thirdStudent, 'log_hours', { p_placement_id: id.thirdPlacement, p_work_date: todayIso(), p_hours: 6 });
  await rpc(id.boss, 'review_hours', { p_hours_log_id: id.thirdHours, p_confirm: true, p_expected_hours: 6 });

  // An employer whose insurance has just run out while its listing is still live (until the
  // daily check suspends it, which pauses the listing).
  const lapsed = await makeVerifiedEmployer('boss@erase-lapsed.example.test', 'Erase Lapsed Ltd', id.admin);
  id.lapsedBoss = lapsed.user;
  id.lapsedListing = await makeLiveListing(lapsed.user, lapsed.org);
  id.lapsedEmployer = lapsed.org;
  await ownerRows("update public.documents set expires_on = current_date - 1 where organisation_id = $1 and kind = 'insurance'", [lapsed.org]);
  await forgetLimits();
});

test('a student can be deleted: what is theirs goes, the concerns stay', async () => {
  await deleteAccount(id.student);

  assert.equal((await ownerRows('select 1 from public.profiles where id = $1', [id.student])).length, 0);
  assert.equal((await ownerRows('select 1 from public.students where profile_id = $1', [id.student])).length, 0);
  for (const [table, rowId] of [['applications', id.application], ['placements', id.placement], ['hours_logs', id.hours],
    ['message_threads', id.thread], ['messages', id.studentMessage], ['messages', id.bossMessage]]) {
    assert.equal(await exists(table, rowId), false, table);
  }
  assert.equal((await ownerRows('select 1 from public.notifications where user_id = $1', [id.student])).length, 0);

  // Both concerns stay for T-Placement, without the student or the placement.
  assert.deepEqual(await one('select raised_by, placement_id, about_user_id from public.reports where id = $1', [id.studentConcern]),
    { raised_by: null, placement_id: null, about_user_id: null });
  assert.deepEqual(await one('select raised_by, about_user_id, status from public.reports where id = $1', [id.bossConcern]),
    { raised_by: id.boss, about_user_id: null, status: 'investigating' });
  const seen = await rows(id.admin, 'select id from public.reports where id = any($1) order by id', [[id.studentConcern, id.bossConcern]]);
  assert.equal(seen.length, 2);
});

test('an employer\'s only admin can be deleted: the organisation and what it holds stay', async () => {
  await deleteAccount(id.boss);

  assert.deepEqual(await one('select status, created_by from public.organisations where id = $1', [id.employer]),
    { status: 'verified', created_by: null });
  const doc = await one('select uploaded_by, checked_by is not null as checked_by_someone, checked_at is not null as checked from public.documents where id = $1', [id.document]);
  assert.deepEqual(doc, { uploaded_by: null, checked_by_someone: true, checked: true });
  assert.deepEqual(await one('select status, created_by from public.listings where id = $1', [id.listing]),
    { status: 'live', created_by: null });

  // Their messages stay in the other student's conversation, still from the employer's side.
  assert.deepEqual(await one('select sender_id, sender_side, body from public.messages where id = $1', [id.bossToSecond]),
    { sender_id: null, sender_side: 'employer', body: 'Thanks for applying.' });
  const read = await rows(id.secondStudent, 'select body from public.messages where thread_id = $1 order by created_at', [id.secondThread]);
  assert.deepEqual(read.map((m) => m.body), ['Thanks for applying.', 'Thank you.']);
  const people = await rows(id.secondStudent, 'select user_id from public.thread_participants($1)', [id.secondThread]);
  assert.deepEqual(people.map((p) => p.user_id), [id.secondStudent]);

  // Hours they confirmed stay confirmed.
  assert.deepEqual(await one('select status, reviewed_by from public.hours_logs where id = $1', [id.thirdHours]),
    { status: 'confirmed', reviewed_by: null });

  // The concern they raised stays, still being looked at.
  assert.deepEqual(await one('select raised_by, status from public.reports where id = $1', [id.bossConcern]),
    { raised_by: null, status: 'investigating' });

  // The colleague stays. The invitation still waiting is gone with its sender: it does not
  // stay behind looking like one T-Placement sent.
  assert.equal((await ownerRows('select 1 from public.memberships where user_id = $1 and organisation_id = $2', [id.member, id.employer])).length, 1);
  assert.equal(await exists('invitations', id.waitingInvitation), false);
  assert.equal((await ownerRows('select 1 from public.invitations where invited_by is null and organisation_id = $1', [id.employer])).length, 0);
});

test('the person who made a live listing can be deleted after their employer\'s insurance has run out', async () => {
  // A live listing is checked again on every change, and this one would fail the check.
  assert.equal((await one('select private.employer_is_active($1) as active', [id.lapsedEmployer])).active, false);
  await deleteAccount(id.lapsedBoss);
  assert.deepEqual(await one('select status, created_by from public.listings where id = $1', [id.lapsedListing]),
    { status: 'live', created_by: null });
});

test('college staff and T-Placement admins can be deleted: their decisions and checks stand', async () => {
  await deleteAccount(id.tutor);
  await deleteAccount(id.admin);

  assert.deepEqual(await one('select status from public.placements where id = $1', [id.thirdPlacement]), { status: 'in_progress' });
  const decisions = await ownerRows('select decided_by from public.placement_decisions where placement_id = $1', [id.thirdPlacement]);
  assert.ok(decisions.length > 0 && decisions.every((d) => d.decided_by === null));
  assert.deepEqual(await one('select status, verified_by from public.organisations where id = $1', [id.employer]),
    { status: 'verified', verified_by: null });
  assert.deepEqual(await one('select checked_by, checked_at is not null as checked from public.documents where id = $1', [id.document]),
    { checked_by: null, checked: true });
  assert.deepEqual(await one('select status, handled_by from public.reports where id = $1', [id.bossConcern]),
    { status: 'investigating', handled_by: null });
  // The college's other staff carry on, and still see the placement the tutor approved.
  assert.equal((await rows(id.secondTutor, 'select 1 from public.placements where id = $1', [id.thirdPlacement])).length, 1);
});

test('a new message or concern still needs the person who wrote it', async () => {
  const [{ id: thread }] = await ownerRows('select id from public.message_threads where application_id = $1', [id.secondApplication]);
  await assert.rejects(
    ownerRows('insert into public.messages (thread_id, sender_id, body) values ($1, null, $2)', [thread, 'From nobody.']),
    (error) => error.code === 'P0001' && error.message === 'A message needs the person who wrote it.' && !error.detail);
  await assert.rejects(
    ownerRows("insert into public.reports (raised_by, category, body) values (null, 'other', 'From nobody.')"),
    (error) => error.code === 'P0001' && error.message === 'A concern needs the person who raised it.' && !error.detail);
});
