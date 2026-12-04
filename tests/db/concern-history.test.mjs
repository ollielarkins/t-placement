// The history of a concern (its copies in the audit log) is T-Placement's to read, except for
// the admin the concern is about. Most concerns name nobody: their history is read by every
// admin, including the one who handled it.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc,
  makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, makeLiveListing, placeStudent,
} from './helpers.mjs';

const id = {};

const raise = async (userId, report) => {
  const columns = Object.keys(report);
  const [row] = await rows(userId,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(report));
  return row.id;
};
const history = async (userId, report) =>
  (await rows(userId,
    "select action, new_row ->> 'status' as status from public.audit_log where table_name = 'reports' and record_id = $1 order by id",
    [report]));
const stored = async (report) =>
  (await ownerRows("select count(*)::int as n from public.audit_log where table_name = 'reports' and record_id = $1", [report]))[0].n;
const moveOn = async (admin, report) => {
  await rpc(admin, 'admin_set_report_status', { p_report_id: report, p_status: 'investigating' });
  await rpc(admin, 'admin_set_report_status', { p_report_id: report, p_status: 'closed' });
};
const FULL = [
  { action: 'insert', status: 'open' },
  { action: 'update', status: 'investigating' },
  { action: 'update', status: 'closed' },
];

before(async () => {
  id.admin = await makeAdmin('history-admin@example.test');
  id.handler = await makeAdmin('history-handler@example.test');
  id.third = await makeAdmin('history-third@example.test');
  const college = await makeCollege('History College', 'history.example.test', 'tutor@history.example.test');
  id.tutor = college.staff;
  const employer = await makeVerifiedEmployer('history-employer@example.test', 'History Works Ltd', id.admin);
  id.employerUser = employer.user;
  id.student = await makeStudent('student@history.example.test', college.org);
  const listing = await makeLiveListing(employer.user, employer.org);
  id.placement = (await placeStudent(id.student, employer.user, listing)).placement;
});

test('every T-Placement admin reads the history of a concern that names nobody, including the one who handled it', async () => {
  const report = await raise(id.student, { placement_id: id.placement, category: 'safeguarding', body: 'Something on site worried me.' });
  await moveOn(id.handler, report);
  assert.equal(await stored(report), 3);
  for (const admin of [id.admin, id.handler, id.third]) {
    assert.deepEqual(await history(admin, report), FULL);
  }
});

test('the admin a concern is about reads none of its history, and the other admins read all of it', async () => {
  const report = await raise(id.employerUser, { about_user_id: id.admin, category: 'conduct', body: 'An admin was rude to us on the phone.' });
  await moveOn(id.handler, report);
  assert.deepEqual(await history(id.admin, report), []);
  for (const admin of [id.handler, id.third]) {
    assert.deepEqual(await history(admin, report), FULL);
  }
});

test('nobody else reads the history of a concern', async () => {
  const report = await raise(id.student, { placement_id: id.placement, category: 'other', body: 'The site had no first aider on Monday.' });
  await moveOn(id.handler, report);
  for (const user of [id.student, id.tutor, id.employerUser]) {
    assert.deepEqual(await history(user, report), []);
  }
});
