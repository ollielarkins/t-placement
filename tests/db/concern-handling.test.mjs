// Where a concern goes, who it may name, and how T-Placement deals with it.
//   * A concern on a placement or a listing can name only someone involved in it; one with
//     neither can name a T-Placement admin or someone the reporter deals with. The answer is
//     the same for a person who does not exist.
//   * Every T-Placement admin is told of every concern (but for the admin a concern is about,
//     who cannot read it), and so is the student's college whenever it may read it: at once,
//     or when it confirms the student later. Never twice.
//   * T-Placement admins mark a concern as being looked at, closed, or open again.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, ownerRows, rpc, refused, call, overlap, createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent,
  makeVerifiedEmployer, joinOrganisation, makeLiveListing, placeStudent, setOrganisationStatus, forgetLimits,
} from './helpers.mjs';

const id = {};
let n = 0;

const NAME_SOMEONE = /^Name someone involved in what you are reporting, or leave the name out\.$/;

const raise = async (userId, report) => {
  const columns = Object.keys(report);
  const [row] = await rows(userId,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(report));
  return row.id;
};
const concern = (extra = {}) => ({ category: 'safeguarding', body: `Concern ${++n}.`, ...extra });
const toldAbout = async (userId, report) =>
  (await ownerRows(
    "select count(*)::int as n from public.notifications where user_id = $1 and kind = 'report_raised' and payload ->> 'report_id' = $2",
    [userId, report]))[0].n;

// A placement that is over, whose student has since chosen another college that has not
// confirmed them yet. Returns { student, placement }.
async function endedThenMoved(newCollege) {
  const student = await makeStudent(`moved${++n}@routing.example.test`, id.college);
  const listing = await makeLiveListing(id.boss, id.employer);
  const { placement } = await placeStudent(student, id.boss, listing);
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'ended_early', p_reason: 'The site closed.' });
  await rpc(student, 'complete_student_onboarding', {
    p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: newCollege,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });
  const [link] = await ownerRows('select college_link_status from public.students where profile_id = $1', [student]);
  assert.equal(link.college_link_status, 'pending');
  return { student, placement };
}

before(async () => {
  id.adminA = await makeAdmin('routing-admin-a@example.test');
  id.adminB = await makeAdmin('routing-admin-b@example.test');
  const college = await makeCollege('Routing College', 'routing.example.test', 'tutor@routing.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.otherTutor = await makeCollegeStaff('other-tutor@routing.example.test', college.org);
  const later = await makeCollege('Routing Later College', 'routing-later.example.test', 'tutor@routing-later.example.test');
  id.laterCollege = later.org;
  id.laterTutor = later.staff;
  id.laterOtherTutor = await makeCollegeStaff('other-tutor@routing-later.example.test', later.org);
  const employer = await makeVerifiedEmployer('routing-boss@example.test', 'Routing Garage Ltd', id.adminA);
  id.employer = employer.org;
  id.boss = employer.user;
  id.member = await joinOrganisation('routing-member@example.test', employer.org);
  id.outsider = (await makeVerifiedEmployer('routing-outsider@example.test', 'Routing Elsewhere Ltd', id.adminA)).user;
  id.student = await makeStudent('student@routing.example.test', college.org);
  id.listing = await makeLiveListing(employer.user, employer.org, { places: 3 });
  id.placement = (await placeStudent(id.student, employer.user, id.listing)).placement;
  id.bystander = await createUser('routing-bystander@example.test', 'Unrelated Person');
});

test('a concern on a placement names only someone involved in it', async () => {
  const onPlacement = (about) => concern({ placement_id: id.placement, about_user_id: about });
  for (const about of [id.adminB, id.bystander, id.laterTutor, randomUUID()]) {
    await assert.rejects(raise(id.boss, onPlacement(about)), refused('P0001', NAME_SOMEONE));
  }
  for (const about of [id.student, id.member, id.otherTutor]) {
    assert.ok(await raise(id.boss, onPlacement(about)));
  }
  // Someone who cannot see the placement gets the same answer whoever they name.
  const notVisible = /new row violates row-level security policy for table "reports"/;
  for (const about of [id.student, id.bystander, randomUUID()]) {
    await assert.rejects(raise(id.outsider, onPlacement(about)), refused('42501', notVisible));
  }
});

test('a concern on a listing names someone at the employer, or an applicant the reporter can see', async () => {
  const other = await makeStudent(`other${++n}@routing.example.test`, id.college);
  const onListing = (about) => concern({ listing_id: id.listing, about_user_id: about, category: 'listing' });
  assert.ok(await raise(other, onListing(id.member)));
  // Another student cannot find out who applied.
  await assert.rejects(raise(other, onListing(id.student)), refused('P0001', NAME_SOMEONE));
  await assert.rejects(raise(other, onListing(id.adminA)), refused('P0001', NAME_SOMEONE));
  assert.ok(await raise(id.boss, onListing(id.student)));
});

test('a concern about nothing in particular names T-Placement or someone the reporter deals with', async () => {
  assert.ok(await raise(id.student, concern({ about_user_id: id.adminA, category: 'conduct' })));
  assert.ok(await raise(id.student, concern({ about_user_id: id.tutor })));
  assert.ok(await raise(id.tutor, concern({ about_user_id: id.tutor, category: 'other' })));
  for (const about of [id.bystander, id.laterTutor, randomUUID()]) {
    await assert.rejects(raise(id.student, concern({ about_user_id: about })), refused('P0001', NAME_SOMEONE));
  }
});

test('every admin and the college are told of a concern on a placement, but not the person it names', async () => {
  const report = await raise(id.boss, concern({ placement_id: id.placement, about_user_id: id.otherTutor }));
  for (const told of [id.adminA, id.adminB, id.tutor]) assert.equal(await toldAbout(told, report), 1);
  for (const notTold of [id.otherTutor, id.boss, id.member, id.student]) assert.equal(await toldAbout(notTold, report), 0);

  // An admin who raises one is not told of their own.
  const byAdmin = await raise(id.adminA, concern({ placement_id: id.placement }));
  assert.equal(await toldAbout(id.adminA, byAdmin), 0);
  assert.equal(await toldAbout(id.adminB, byAdmin), 1);

  // The admin a concern is about is not told of it; the others are.
  const aboutAdmin = await raise(id.boss, concern({ about_user_id: id.adminB, category: 'conduct' }));
  assert.equal(await toldAbout(id.adminA, aboutAdmin), 1);
  assert.equal(await toldAbout(id.adminB, aboutAdmin), 0);
});

test('a suspended college is not told of a concern it may not read', async () => {
  const suspended = await makeCollege('Routing Suspended College', 'routing-suspended.example.test', 'tutor@routing-suspended.example.test');
  const student = await makeStudent(`s${++n}@routing-suspended.example.test`, suspended.org);
  const listing = await makeLiveListing(id.boss, id.employer);
  const { placement } = await placeStudent(student, id.boss, listing);
  await setOrganisationStatus(id.adminA, suspended.org, 'suspended', 'Staff logins are being misused.');
  const report = await raise(id.boss, concern({ placement_id: placement }));
  assert.equal(await toldAbout(suspended.staff, report), 0);
  assert.equal(await toldAbout(id.adminA, report), 1);
});

test('a college that confirms a student later is told of the concerns raised before, once', async () => {
  const { student, placement } = await endedThenMoved(id.laterCollege);
  const report = await raise(id.boss, concern({ placement_id: placement, about_user_id: id.laterOtherTutor }));
  assert.equal(await toldAbout(id.adminA, report), 1);
  for (const tutor of [id.laterTutor, id.laterOtherTutor, id.tutor]) assert.equal(await toldAbout(tutor, report), 0);

  await rpc(id.laterTutor, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  assert.equal(await toldAbout(id.laterTutor, report), 1);
  // Still not the person it names, and not the college the student left.
  assert.equal(await toldAbout(id.laterOtherTutor, report), 0);
  assert.equal(await toldAbout(id.tutor, report), 0);

  // Read or not, it is not repeated when the student is confirmed again.
  await ownerRows("update public.notifications set read_at = now() where user_id = $1 and kind = 'report_raised'", [id.laterTutor]);
  await rpc(id.laterTutor, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' });
  await rpc(id.laterTutor, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  assert.equal(await toldAbout(id.laterTutor, report), 1);
});

test('a concern raised at the moment the student is confirmed reaches the college once', async () => {
  await forgetLimits();
  // The confirmation first, the concern while it is still open.
  const first = await endedThenMoved(id.laterCollege);
  const raiseOn = (placement) => ({
    user: id.boss, params: [placement],
    text: "insert into public.reports (placement_id, category, body) values ($1, 'safeguarding', 'At the same moment.') returning id",
  });
  const confirm = (student) => ({ user: id.laterTutor, ...call('set_student_college_link', { p_student_id: student, p_status: 'confirmed' }) });
  const raised = await overlap(confirm(first.student), raiseOn(first.placement));
  assert.equal(raised.error, undefined);
  assert.equal(await toldAbout(id.laterTutor, raised.rows[0].id), 1);

  // The concern first, the confirmation while it is still open.
  const second = await endedThenMoved(id.laterCollege);
  const confirmed = await overlap(raiseOn(second.placement), confirm(second.student));
  assert.equal(confirmed.error, undefined);
  const [report] = await ownerRows('select id from public.reports where placement_id = $1', [second.placement]);
  assert.equal(await toldAbout(id.laterTutor, report.id), 1);
});

test('T-Placement admins mark a concern as being looked at, closed or open again', async () => {
  const report = await raise(id.boss, concern({ placement_id: id.placement }));
  const setStatus = (user, status, reportId = report) => rpc(user, 'admin_set_report_status', { p_report_id: reportId, p_status: status });
  const state = async () => (await ownerRows(
    'select status, handled_by, handled_at is not null as handled from public.reports where id = $1', [report]))[0];

  const onlyAdmins = refused('42501', /^Only T-Placement admins can do that\.$/);
  for (const user of [id.boss, id.tutor, id.student]) {
    for (const reportId of [report, randomUUID()]) await assert.rejects(setStatus(user, 'closed', reportId), onlyAdmins);
  }
  await assert.rejects(setStatus(id.adminA, null), refused('P0001', /^Choose a status\.$/));
  await assert.rejects(setStatus(id.adminA, 'closed', randomUUID()), refused('P0001', /^Concern not found\.$/));

  await setStatus(id.adminA, 'investigating');
  assert.deepEqual(await state(), { status: 'investigating', handled_by: id.adminA, handled: true });
  await setStatus(id.adminB, 'closed');
  assert.deepEqual(await state(), { status: 'closed', handled_by: id.adminB, handled: true });
  // The same again changes nothing.
  const [before] = await ownerRows('select handled_at from public.reports where id = $1', [report]);
  await setStatus(id.adminA, 'closed');
  assert.deepEqual(await ownerRows('select handled_by, handled_at from public.reports where id = $1', [report]),
    [{ handled_by: id.adminB, handled_at: before.handled_at }]);
  await setStatus(id.adminA, 'open');
  assert.deepEqual(await state(), { status: 'open', handled_by: null, handled: false });
  // Whoever raised it sees where it has got to.
  assert.deepEqual(await rows(id.boss, 'select status from public.reports where id = $1', [report]), [{ status: 'open' }]);

  // The admin a concern is about cannot deal with it: to them it is not there.
  const aboutAdmin = await raise(id.boss, concern({ about_user_id: id.adminB, category: 'conduct' }));
  await assert.rejects(setStatus(id.adminB, 'closed', aboutAdmin), refused('P0001', /^Concern not found\.$/));
  await setStatus(id.adminA, 'closed', aboutAdmin);

  // Still no way round the function.
  await assert.rejects(rows(id.adminA, "update public.reports set status = 'closed' where id = $1", [report]),
    refused('42501', /permission denied for table reports/));
});
