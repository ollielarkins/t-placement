// Changes to a team made at the same moment take turns, and a change only counts if whoever
// makes it is still an admin when its turn comes.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  count, ownerRows, rpc, call, overlap,
  makeAdmin, makeVerifiedEmployer, joinOrganisation,
} from './helpers.mjs';

const id = {};
let n = 0;

const roles = async (org) => Object.fromEntries(
  (await ownerRows('select user_id, role from public.memberships where organisation_id = $1', [org])).map((r) => [r.user_id, r.role]));
const remove = (org, user) => ({
  text: 'delete from public.memberships where organisation_id = $1 and user_id = $2', params: [org, user],
});
const demote = (org, user) => call('set_membership_role', { p_organisation_id: org, p_user_id: user, p_role: 'member' });

// An organisation with three admins (a, b, c) and a plain member (d).
async function team() {
  n += 1;
  const { user: a, org } = await makeVerifiedEmployer(`turns-a-${n}@example.test`, `Turns ${n} Ltd`, id.admin);
  const b = await joinOrganisation(`turns-b-${n}@example.test`, org, 'admin');
  const c = await joinOrganisation(`turns-c-${n}@example.test`, org, 'admin');
  const d = await joinOrganisation(`turns-d-${n}@example.test`, org, 'member');
  return { org, a, b, c, d };
}

before(async () => {
  id.admin = await makeAdmin('turns-admin@example.test');
});

test('an admin who has just been made a plain member cannot remove the admin who did it', async () => {
  const { org, a, b, c } = await team();
  const second = await overlap({ user: a, ...demote(org, b) }, { user: b, ...remove(org, a) });
  assert.equal(second.error?.code, '42501');
  assert.match(second.error.message, /^Only organisation admins can remove members\.$/);
  const after = await roles(org);
  assert.deepEqual([after[a], after[b], after[c]], ['admin', 'member', 'admin']);
});

test('the other way round, the removal goes first and the removed admin\'s change is undone', async () => {
  const { org, a, b } = await team();
  const second = await overlap({ user: b, ...remove(org, a) }, { user: a, ...demote(org, b) });
  assert.equal(second.error?.code, '42501');
  assert.match(second.error.message, /^Only organisation admins can change roles\.$/);
  const after = await roles(org);
  assert.equal(after[a], undefined);
  assert.equal(after[b], 'admin');
});

test('nor can they remove a plain member', async () => {
  const { org, a, b, d } = await team();
  const second = await overlap({ user: a, ...demote(org, b) }, { user: b, ...remove(org, d) });
  assert.equal(second.error?.code, '42501');
  assert.match(second.error.message, /^Only organisation admins can remove members\.$/);
  assert.equal((await roles(org))[d], 'member');
});

test('ordinary removals and leaving still work', async () => {
  const { org, a, b, d } = await team();
  assert.equal(await count(a, remove(org, d).text, remove(org, d).params), 1);
  assert.equal(await count(a, remove(org, b).text, remove(org, b).params), 1);
  const after = await roles(org);
  assert.equal(after[d], undefined);
  assert.equal(after[b], undefined);
  // A plain member cannot remove anyone (the policy filters the row out), but can leave.
  const { org: other, a: boss, d: member } = await team();
  assert.equal(await count(member, remove(other, boss).text, remove(other, boss).params), 0);
  await rpc(member, 'leave_organisation', { p_organisation_id: other });
  assert.equal((await roles(other))[member], undefined);
});
