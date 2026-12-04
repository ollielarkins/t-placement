// What an employer may know about a student: college, route and subject for the students
// who applied to it or are placed with it, and never the students table itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, daysFromToday,
  makeAdmin, makeCollege, makeStudent, joinOrganisation, makeVerifiedEmployer, makeEmployer,
  makeLiveListing, setOrganisationStatus,
} from './helpers.mjs';

const id = {};

const summaries = (user) => rows(user, 'select * from public.employer_student_summaries()');
const summaryOf = async (user, student) => (await summaries(user)).find((s) => s.student_id === student);
const studentsSeenBy = async (user) => (await summaries(user)).map((s) => s.student_id).sort();

test('setup: two employers, two colleges, students who apply', async () => {
  id.admin = await makeAdmin('summary-admin@example.test');
  ({ user: id.boss, org: id.org } = await makeVerifiedEmployer('summary-boss@example.test', 'Summary Ltd', id.admin));
  id.colleague = await joinOrganisation('summary-colleague@example.test', id.org, 'member');
  ({ user: id.rival, org: id.rivalOrg } = await makeVerifiedEmployer('summary-rival@example.test', 'Summary Rival Ltd', id.admin));
  ({ org: id.collegeX, staff: id.staffX } = await makeCollege('Summary College', 'summary-college.example.test', 'staff@summary-college.example.test'));
  ({ org: id.collegeY, staff: id.staffY } = await makeCollege('Other Summary College', 'other-summary-college.example.test', 'staff@other-summary-college.example.test'));

  id.confirmed = await makeStudent('confirmed@summary-college.example.test', id.collegeX, 'Design and development for engineering');
  id.pending = await makeStudent('summary-pending@example.test', id.collegeX, 'Maintenance, installation and repair');
  id.elsewhere = await makeStudent('elsewhere@other-summary-college.example.test', id.collegeY, 'Engineering');
  id.stranger = await makeStudent('stranger@other-summary-college.example.test', id.collegeY, 'Engineering');

  id.listing = await makeLiveListing(id.boss, id.org, { places: 5 });
  id.rivalListing = await makeLiveListing(id.rival, id.rivalOrg, { places: 5 });
  id.application = await rpc(id.confirmed, 'apply_to_listing', { p_listing_id: id.listing });
  // A student has to be confirmed to apply. This one's college then says they are not theirs.
  await rpc(id.staffX, 'set_student_college_link', { p_student_id: id.pending, p_status: 'confirmed' });
  await rpc(id.pending, 'apply_to_listing', { p_listing_id: id.listing });
  await rpc(id.staffX, 'set_student_college_link', { p_student_id: id.pending, p_status: 'rejected' });
  await rpc(id.elsewhere, 'apply_to_listing', { p_listing_id: id.rivalListing });
});

test('an employer sees college, route and subject for its applicants, and nothing else', async () => {
  for (const member of [id.boss, id.colleague]) {
    assert.deepEqual(await studentsSeenBy(member), [id.confirmed, id.pending].sort());
    assert.deepEqual(await summaryOf(member, id.confirmed), {
      student_id: id.confirmed,
      college_name: 'Summary College',
      route_name: 'Engineering and manufacturing',
      t_level_subject: 'Design and development for engineering',
    });
  }
  assert.deepEqual(await studentsSeenBy(id.rival), [id.elsewhere]);
});

test('a college is only named once it has confirmed the student is theirs', async () => {
  assert.deepEqual(await summaryOf(id.boss, id.pending), {
    student_id: id.pending, college_name: null,
    route_name: 'Engineering and manufacturing', t_level_subject: 'Maintenance, installation and repair',
  });
  await rpc(id.staffX, 'set_student_college_link', { p_student_id: id.pending, p_status: 'confirmed' });
  assert.equal((await summaryOf(id.boss, id.pending)).college_name, 'Summary College');
  await rpc(id.staffX, 'set_student_college_link', { p_student_id: id.pending, p_status: 'rejected' });
  assert.equal((await summaryOf(id.boss, id.pending)).college_name, null);
});

test('nobody but the employer\'s members gets anything from it', async () => {
  for (const [who, user] of Object.entries({
    'a student': id.confirmed, 'college staff': id.staffX, 'a T-Placement admin': id.admin,
  })) {
    assert.deepEqual(await summaries(user), [], who);
  }
  await assert.rejects(summaries(null), /permission denied/);
  // An employer that has just signed up has nobody to see.
  const { user: newcomer } = await makeEmployer('summary-new@example.test', 'Summary Newcomer Ltd');
  assert.deepEqual(await summaries(newcomer), []);
});

test('employers still cannot read the students table', async () => {
  for (const user of [id.boss, id.colleague, id.rival]) {
    assert.equal((await rows(user, 'select * from public.students')).length, 0);
    assert.equal(await count(user, "update public.students set t_level_subject = 'Changed' where profile_id = $1", [id.confirmed]), 0);
  }
  // The summary can be filtered like a table, which is how the app asks about one student.
  const one = await rows(id.boss, 'select * from public.employer_student_summaries() where student_id = $1', [id.confirmed]);
  assert.equal(one.length, 1);
  assert.deepEqual(Object.keys(one[0]).sort(), ['college_name', 'route_name', 'student_id', 't_level_subject']);
});

test('a student with a placement is included, once, however they got there', async () => {
  // Offer accepted: the same student now has an application and a placement.
  await rpc(id.boss, 'set_application_status', { p_application_id: id.application, p_status: 'offered' });
  await rpc(id.confirmed, 'accept_offer', { p_application_id: id.application });
  assert.equal((await summaries(id.boss)).filter((s) => s.student_id === id.confirmed).length, 1);

  // A placement the student found themselves with this employer.
  assert.equal(await summaryOf(id.boss, id.stranger), undefined);
  await rpc(id.stranger, 'log_self_found_placement', {
    p_role_title: 'Workshop assistant', p_start_date: daysFromToday(200), p_end_date: daysFromToday(260), p_employer_id: id.org,
  });
  assert.deepEqual(await summaryOf(id.boss, id.stranger), {
    student_id: id.stranger, college_name: 'Other Summary College',
    route_name: 'Engineering and manufacturing', t_level_subject: 'Engineering',
  });
  assert.equal(await summaryOf(id.rival, id.stranger), undefined);
});

test('it follows what the employer can already see: withdrawn applicants stay, former colleagues lose access', async () => {
  const [application] = await ownerRows(
    'select id from public.applications where student_id = $1 and listing_id = $2', [id.elsewhere, id.rivalListing]);
  await rpc(id.elsewhere, 'withdraw_application', { p_application_id: application.id });
  assert.equal((await rows(id.rival, 'select id from public.applications where id = $1', [application.id])).length, 1);
  assert.deepEqual(await studentsSeenBy(id.rival), [id.elsewhere]);

  assert.equal(await count(id.boss, 'delete from public.memberships where user_id = $1', [id.colleague]), 1);
  assert.deepEqual(await summaries(id.colleague), []);

  // Suspending the employer does not change what it has already been shown.
  await setOrganisationStatus(id.admin, id.org, 'suspended', 'Under review');
  assert.deepEqual(await studentsSeenBy(id.boss), [id.confirmed, id.pending, id.stranger].sort());
});
