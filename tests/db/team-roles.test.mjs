// Team roles: organisation admins change a colleague's role, nobody changes their own, and
// an organisation always keeps an admin, even when two admins act at the same moment.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, call, overlap, refused,
  makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation,
} from './helpers.mjs';

const id = {};
let teams = 0;

// A fresh employer organisation: its first admin ("boss") and colleagues in the given roles.
async function makeTeam(...roles) {
  teams += 1;
  const { user: boss, org } = await makeEmployer(`team${teams}-boss@example.test`, `Team ${teams} Ltd`);
  const others = [];
  for (const [i, role] of roles.entries()) {
    others.push(await joinOrganisation(`team${teams}-colleague${i + 1}@example.test`, org, role));
  }
  return { org, boss, others };
}

const setRole = (user, organisation, target, role) =>
  rpc(user, 'set_membership_role', { p_organisation_id: organisation, p_user_id: target, p_role: role });
const demote = (by, organisation, target) =>
  ({ user: by, ...call('set_membership_role', { p_organisation_id: organisation, p_user_id: target, p_role: 'member' }) });
const remove = (by, target) =>
  ({ user: by, text: 'delete from public.memberships where user_id = $1', params: [target] });
const roleOf = async (user) => (await ownerRows('select role from public.memberships where user_id = $1', [user]))[0]?.role;
const rolesOf = (...users) => Promise.all(users.map(roleOf));

test('setup: outsiders of every kind', async () => {
  id.admin = await makeAdmin('roles-admin@example.test');
  ({ user: id.otherEmployer, org: id.otherOrg } = await makeEmployer('roles-other@example.test', 'Roles Other Ltd'));
  ({ org: id.college, staff: id.staff } = await makeCollege('Roles College', 'roles-college.example.test', 'staff@roles-college.example.test'));
  id.student = await makeStudent('student@roles-college.example.test', id.college);
});

test('an organisation admin changes a colleague\'s role', async () => {
  const { org, boss, others: [colleague] } = await makeTeam('member');
  await setRole(boss, org, colleague, 'admin');
  assert.equal(await roleOf(colleague), 'admin');
  // The new admin can do the same, including to the person who promoted them.
  await setRole(colleague, org, boss, 'member');
  assert.deepEqual(await rolesOf(boss, colleague), ['member', 'admin']);
  await setRole(colleague, org, boss, 'admin');
  await setRole(boss, org, colleague, 'member');
  assert.deepEqual(await rolesOf(boss, colleague), ['admin', 'member']);
});

test('nobody else can change roles, and nobody can change their own', async () => {
  const { org, boss, others: [colleague] } = await makeTeam('member');
  // T-Placement admins can, so that an organisation left with no admin can be given one of
  // its members (way-out.test.mjs).
  for (const [who, user] of Object.entries({
    'a plain member': colleague, 'another employer': id.otherEmployer, 'college staff': id.staff,
    'a student': id.student,
  })) {
    await assert.rejects(setRole(user, org, colleague, 'admin'), refused('42501', /^Only organisation admins can change roles\.$/), who);
  }
  await assert.rejects(setRole(null, org, colleague, 'admin'), /permission denied/);
  await assert.rejects(setRole(boss, org, boss, 'member'), refused('P0001', /^You cannot change your own role\.$/));
  await assert.rejects(setRole(boss, org, boss, 'admin'), refused('P0001', /^You cannot change your own role\.$/));
  await assert.rejects(setRole(boss, org, id.otherEmployer, 'admin'), refused('P0001', /^That person is not in your organisation\.$/));
  await assert.rejects(setRole(boss, org, colleague, null), refused('P0001', /^Choose a role\.$/));
  // An admin of one organisation has no say in another.
  await assert.rejects(setRole(boss, id.otherOrg, id.otherEmployer, 'member'), refused('42501', /Only organisation admins/));
  await assert.rejects(setRole(id.staff, org, colleague, 'admin'), refused('42501', /Only organisation admins/));
  // Roles cannot be written directly.
  await assert.rejects(rows(boss, "update public.memberships set role = 'admin' where user_id = $1", [colleague]), /permission denied/);
  await assert.rejects(rows(colleague, "update public.memberships set role = 'admin' where user_id = $1", [colleague]), /permission denied/);
  await assert.rejects(rows(colleague, "insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'admin')", [colleague, id.otherOrg]), /permission denied/);
  assert.deepEqual(await rolesOf(boss, colleague), ['admin', 'member']);
});

test('the only admin cannot leave, be removed by a member, or step down', async () => {
  const { org, boss, others: [colleague] } = await makeTeam('member');
  assert.equal(await count(boss, 'delete from public.memberships where user_id = $1', [boss]), 0);
  assert.equal(await count(colleague, 'delete from public.memberships where user_id = $1', [boss]), 0);
  await assert.rejects(setRole(boss, org, boss, 'member'), refused('P0001', /cannot change your own role/));
  assert.equal(await roleOf(boss), 'admin');
});

test('two admins demoting each other at the same moment: one change is refused', async () => {
  const { org, boss, others: [deputy] } = await makeTeam('admin');
  const second = await overlap(demote(boss, org, deputy), demote(deputy, org, boss));
  assert.equal(second.error?.code, 'P0001');
  assert.match(second.error.message, /^An organisation needs at least one admin\.$/);
  assert.deepEqual(await rolesOf(boss, deputy), ['admin', 'member']);
});

test('two admins removing each other at the same moment: one removal is refused', async () => {
  // With someone else still in the organisation, the second removal would leave it without an admin.
  const team = await makeTeam('admin', 'member');
  const [deputy] = team.others;
  const second = await overlap(remove(team.boss, deputy), remove(deputy, team.boss));
  assert.equal(second.error?.code, 'P0001');
  assert.match(second.error.message, /^An organisation needs at least one admin\.$/);
  assert.deepEqual(await rolesOf(team.boss, deputy), ['admin', undefined]);

  // With nobody else, the organisation would not be left without an admin for anyone: the
  // second removal is refused because the person making it was removed a moment before.
  const { boss, others: [other] } = await makeTeam('admin');
  const late = await overlap(remove(boss, other), remove(other, boss));
  assert.equal(late.error?.code, '42501');
  assert.match(late.error.message, /^Only organisation admins can remove members\.$/);
  assert.deepEqual(await rolesOf(boss, other), ['admin', undefined]);
});

test('one admin removes another while being demoted by them: the organisation keeps an admin', async () => {
  const { org, boss, others: [deputy] } = await makeTeam('admin');
  const second = await overlap(demote(deputy, org, boss), remove(boss, deputy));
  assert.equal(second.error?.code, 'P0001');
  assert.match(second.error.message, /^An organisation needs at least one admin\.$/);
  assert.deepEqual(await rolesOf(boss, deputy), ['member', 'admin']);

  // And the other way round: the removal goes first, so the demotion is refused.
  const again = await makeTeam('admin');
  const late = await overlap(remove(again.boss, again.others[0]), demote(again.others[0], again.org, again.boss));
  assert.ok(late.error, 'someone removed a moment ago demoted the last admin');
  assert.deepEqual(await rolesOf(again.boss, again.others[0]), ['admin', undefined]);
});

test('an admin demoted a moment ago cannot push through a change of their own', async () => {
  const { org, boss, others: [deputy, third] } = await makeTeam('admin', 'admin');
  const second = await overlap(demote(boss, org, deputy), demote(deputy, org, third));
  assert.equal(second.error?.code, '42501');
  assert.match(second.error.message, /^Only organisation admins can change roles\.$/);
  assert.deepEqual(await rolesOf(boss, deputy, third), ['admin', 'member', 'admin']);
});

test('with other admins left, removing or demoting an admin is fine', async () => {
  const { org, boss, others: [deputy, third] } = await makeTeam('admin', 'admin');
  await setRole(boss, org, deputy, 'member');
  assert.equal(await count(boss, 'delete from public.memberships where user_id = $1', [third]), 1);
  assert.deepEqual(await rolesOf(boss, deputy, third), ['admin', 'member', undefined]);
});

test('a trusted database role can still close accounts and delete organisations', async () => {
  const { org, boss, others: [colleague] } = await makeTeam('member');
  await ownerRows('delete from public.memberships where user_id = $1', [boss]);
  assert.deepEqual(await rolesOf(boss, colleague), [undefined, 'member']);
  await ownerRows("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'admin')", [boss, org]);
  await ownerRows('delete from public.organisations where id = $1', [org]);
  assert.deepEqual(await rolesOf(boss, colleague), [undefined, undefined]);
});
