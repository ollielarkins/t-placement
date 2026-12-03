// organisation_members(): who is in an organisation, with their sign-in addresses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, ownerRows, makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation as join,
} from './helpers.mjs';

const id = {};

const members = (user, organisation) =>
  rows(user, 'select * from public.organisation_members($1)', [organisation]);

test('setup: two employers, one with a colleague, a college with a student, and a T-Placement admin', async () => {
  id.admin = await makeAdmin('members-admin@example.test');
  ({ user: id.userA, org: id.orgA } = await makeEmployer('members-a@example.test', 'Members A Ltd'));
  ({ user: id.userB, org: id.orgB } = await makeEmployer('members-b@example.test', 'Members B Ltd'));
  id.colleagueA = await join('members-a-colleague@example.test', id.orgA, 'member');
  ({ org: id.college, staff: id.staff } = await makeCollege('Members College', 'members-college.example.test', 'staff@members-college.example.test'));
  id.student = await makeStudent('student@members-college.example.test', id.college);
});

test('members see everyone in their own organisation, with address and role, in the order they joined', async () => {
  for (const viewer of [id.userA, id.colleagueA]) {
    const found = await members(viewer, id.orgA);
    assert.deepEqual(
      found.map((m) => [m.user_id, m.full_name, m.email, m.role]),
      [
        [id.userA, 'Test Employer', 'members-a@example.test', 'admin'],
        [id.colleagueA, 'Test Person', 'members-a-colleague@example.test', 'member'],
      ],
    );
    assert.ok(found[0].joined_at <= found[1].joined_at);
    assert.deepEqual(Object.keys(found[0]).sort(), ['email', 'full_name', 'joined_at', 'role', 'user_id']);
  }
});

test('a T-Placement admin sees the members of any organisation', async () => {
  assert.deepEqual((await members(id.admin, id.orgA)).map((m) => m.email), ['members-a@example.test', 'members-a-colleague@example.test']);
  assert.deepEqual((await members(id.admin, id.orgB)).map((m) => m.email), ['members-b@example.test']);
});

test('nobody outside the organisation is told anything', async () => {
  for (const [who, user] of Object.entries({
    'another employer': id.userB, 'college staff': id.staff, 'a student': id.student,
  })) {
    assert.deepEqual(await members(user, id.orgA), [], who);
  }
  // College staff see their own colleagues, but an employer does not see the college's staff.
  assert.deepEqual((await members(id.staff, id.college)).map((m) => m.email), ['staff@members-college.example.test']);
  assert.deepEqual(await members(id.userA, id.college), []);
  // An organisation that does not exist looks the same as one you are not in.
  assert.deepEqual(await members(id.userA, randomUUID()), []);
});

test('someone removed from the organisation no longer sees its members, and is no longer listed', async () => {
  await ownerRows('delete from public.memberships where user_id = $1', [id.colleagueA]);
  assert.deepEqual(await members(id.colleagueA, id.orgA), []);
  assert.deepEqual((await members(id.userA, id.orgA)).map((m) => m.email), ['members-a@example.test']);
});

test('it cannot be called signed out', async () => {
  await assert.rejects(members(null, id.orgA), /permission denied/);
});
