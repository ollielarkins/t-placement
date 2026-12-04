// Concerns (the reports table): who can read one, and that the person it is about never can.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows,
  makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeVerifiedEmployer, makeLiveListing, placeStudent,
} from './helpers.mjs';

const id = {};

// Raise a concern as the app does, and get its id back.
const raise = async (userId, report) => {
  const columns = Object.keys(report);
  const [row] = await rows(userId,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(report));
  return row.id;
};
const canRead = async (userId, report) =>
  (await rows(userId, 'select body from public.reports where id = $1', [report])).length === 1;
const toldAbout = async (userId, report) =>
  (await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'report_raised' and payload ->> 'report_id' = $2",
    [userId, report])).length;
const auditCopies = async (userId, report) =>
  (await rows(userId, "select new_row from public.audit_log where table_name = 'reports' and record_id = $1", [report])).length;

before(async () => {
  id.admin = await makeAdmin('concerns-admin@example.test');
  id.otherAdmin = await makeAdmin('concerns-other-admin@example.test');
  const college = await makeCollege('Concerns College', 'concerns.example.test', 'tutor@concerns.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.otherTutor = await makeCollegeStaff('other-tutor@concerns.example.test', college.org);
  const employer = await makeVerifiedEmployer('concerns-employer@example.test', 'Concerns Engineering Ltd', id.admin);
  id.employerUser = employer.user;
  id.employer = employer.org;
  id.student = await makeStudent('student@concerns.example.test', college.org);
  const listing = await makeLiveListing(employer.user, employer.org);
  id.placement = (await placeStudent(id.student, employer.user, listing)).placement;

  // The student reports their tutor. The employer reports a T-Placement admin.
  id.aboutTutor = await raise(id.student, {
    placement_id: id.placement, about_user_id: id.tutor, category: 'safeguarding',
    body: 'My tutor keeps messaging me late at night.',
  });
  id.aboutAdmin = await raise(id.employerUser, {
    about_user_id: id.admin, category: 'conduct', body: 'This admin asked us for a payment to be verified.',
  });
});

test('college staff cannot read a concern that is about them', async () => {
  assert.equal(await canRead(id.tutor, id.aboutTutor), false);
  // Not through a count or a list either.
  assert.deepEqual(await rows(id.tutor, 'select id from public.reports'), []);
});

test('other staff at the college still read it', async () => {
  assert.equal(await canRead(id.otherTutor, id.aboutTutor), true);
});

test('a T-Placement admin cannot read a concern that is about them', async () => {
  assert.equal(await canRead(id.admin, id.aboutAdmin), false);
  // The admin still reads the concerns that are about other people.
  assert.equal(await canRead(id.admin, id.aboutTutor), true);
});

test('other T-Placement admins still read it', async () => {
  assert.equal(await canRead(id.otherAdmin, id.aboutAdmin), true);
  assert.equal(await canRead(id.otherAdmin, id.aboutTutor), true);
});

test('the person who raised a concern still reads their own', async () => {
  assert.equal(await canRead(id.student, id.aboutTutor), true);
  assert.equal(await canRead(id.employerUser, id.aboutAdmin), true);
  // Also when they named themselves as the person it is about.
  const aboutMyself = await raise(id.otherTutor, { about_user_id: id.otherTutor, category: 'other', body: 'I need to tell you about a mistake I made.' });
  assert.equal(await canRead(id.otherTutor, aboutMyself), true);
});

test('the person a concern is about is not notified of it, and everyone else who should be is', async () => {
  assert.equal(await toldAbout(id.tutor, id.aboutTutor), 0);
  assert.equal(await toldAbout(id.otherTutor, id.aboutTutor), 1);
  assert.equal(await toldAbout(id.admin, id.aboutTutor), 1);
  assert.equal(await toldAbout(id.otherAdmin, id.aboutTutor), 1);

  assert.equal(await toldAbout(id.admin, id.aboutAdmin), 0);
  assert.equal(await toldAbout(id.otherAdmin, id.aboutAdmin), 1);
  // Nothing in the subject's notifications names the report at all.
  assert.deepEqual(
    await ownerRows("select kind from public.notifications where user_id = $1 and payload::text like '%' || $2 || '%'", [id.admin, id.aboutAdmin]),
    []);
});

test('the audit log does not give an admin the concern that is about them', async () => {
  assert.equal(await auditCopies(id.admin, id.aboutAdmin), 0);
  assert.deepEqual(
    await rows(id.admin, "select id from public.audit_log where new_row::text like '%asked us for a payment%' or old_row::text like '%asked us for a payment%'"),
    []);
  // The other admin sees the copy, and both see the copies of other reports.
  assert.equal(await auditCopies(id.otherAdmin, id.aboutAdmin), 1);
  assert.equal(await auditCopies(id.admin, id.aboutTutor), 1);
  // The rest of the audit log is still there for the admin.
  assert.ok((await rows(id.admin, "select id from public.audit_log where table_name = 'organisations'")).length > 0);
});

test('nobody outside those people reads a concern', async () => {
  assert.equal(await canRead(id.employerUser, id.aboutTutor), false);
  assert.equal(await canRead(id.student, id.aboutAdmin), false);
  assert.equal(await canRead(id.tutor, id.aboutAdmin), false);
  assert.deepEqual(await rows(id.employerUser, "select id from public.audit_log where table_name = 'reports'"), []);
});
