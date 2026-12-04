// thread_participants(): who has written on a message thread, for whoever can read it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer,
  joinOrganisation as join, makeLiveListing, placeStudent, threadOf,
} from './helpers.mjs';

const id = {};

const SEND = 'insert into public.messages (thread_id, body) values ($1, $2)';
const participants = async (user, thread) =>
  (await rows(user, 'select * from public.thread_participants($1)', [thread]))
    .map((p) => [p.user_id, p.full_name, p.side])
    .sort((a, b) => a[0].localeCompare(b[0]));
const sorted = (list) => [...list].sort((a, b) => a[0].localeCompare(b[0]));

test('setup: a placement with its thread, and people who have nothing to do with it', async () => {
  id.admin = await makeAdmin('thread-admin@example.test');
  ({ user: id.employer, org: id.org } = await makeVerifiedEmployer('thread-employer@example.test', 'Thread Ltd', id.admin));
  id.colleague = await join('thread-colleague@example.test', id.org, 'member');
  ({ org: id.college, staff: id.staff } = await makeCollege('Thread College', 'thread-college.example.test', 'staff@thread-college.example.test'));
  id.otherStaff = await makeCollegeStaff('other-staff@thread-college.example.test', id.college);
  id.student = await makeStudent('student@thread-college.example.test', id.college);
  id.classmate = await makeStudent('classmate@thread-college.example.test', id.college);
  ({ user: id.outsider } = await makeEmployer('thread-outsider@example.test', 'Outside Ltd'));
  ({ org: id.otherCollege, staff: id.otherCollegeStaff } = await makeCollege('Elsewhere College', 'elsewhere.example.test', 'staff@elsewhere.example.test'));

  const listing = await makeLiveListing(id.employer, id.org);
  ({ placement: id.placement } = await placeStudent(id.student, id.employer, listing));
  id.thread = await threadOf('placement_id', id.placement);
});

test('nobody is listed until someone has written', async () => {
  assert.deepEqual(await participants(id.employer, id.thread), []);
});

test('everyone who can read the thread sees who has written on it, and which side they are on', async () => {
  await rows(id.student, SEND, [id.thread, 'What time should I arrive?']);
  await rows(id.employer, SEND, [id.thread, 'Half past eight, at reception.']);
  await rows(id.staff, SEND, [id.thread, 'Thank you both.']);
  await rows(id.admin, SEND, [id.thread, 'T-Placement here if you need us.']);
  // Writing twice does not list someone twice.
  await rows(id.student, SEND, [id.thread, 'See you then.']);

  const expected = sorted([
    [id.student, 'Test Student', 'student'],
    [id.employer, 'Test Employer', 'employer'],
    [id.staff, 'College Staff', 'college'],
    [id.admin, 'Platform Admin', 'tplacement'],
  ]);
  for (const [who, reader] of Object.entries({
    'the student': id.student, 'the employer': id.employer, 'a colleague who has not written': id.colleague,
    'the college': id.staff, 'another member of the college staff': id.otherStaff, 'T-Placement': id.admin,
  })) {
    assert.deepEqual(await participants(reader, id.thread), expected, who);
  }
  // The employer could not have read those two names any other way.
  assert.deepEqual(await rows(id.employer, 'select id from public.profiles where id = any($1)', [[id.staff, id.admin]]), []);
});

test('people who cannot read the thread are told nothing', async () => {
  for (const [who, reader] of Object.entries({
    'another employer': id.outsider, 'another student': id.classmate, 'staff at another college': id.otherCollegeStaff,
  })) {
    assert.deepEqual(await participants(reader, id.thread), [], who);
  }
  assert.deepEqual(await participants(id.employer, randomUUID()), []);
  await assert.rejects(participants(null, id.thread), /permission denied/);
});

test('someone who leaves the employer can no longer look', async () => {
  const leaver = await join('thread-leaver@example.test', id.org, 'member');
  assert.equal((await participants(leaver, id.thread)).length, 4);
  await rows(id.employer, 'delete from public.memberships where user_id = $1 and organisation_id = $2', [leaver, id.org]);
  assert.deepEqual(await participants(leaver, id.thread), []);
});
