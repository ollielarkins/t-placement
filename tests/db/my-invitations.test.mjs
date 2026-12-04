// my_invitations(): the invitations waiting for whoever is signed in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rows, ownerRows, rpc, createUser, makeAdmin, makeVerifiedEmployer } from './helpers.mjs';

const id = {};

const invite = (user, organisation, email, membershipRole = 'member') =>
  rpc(user, 'invite_to_organisation', {
    p_organisation_id: organisation, p_email: email, p_user_role: 'employer', p_membership_role: membershipRole,
  });
const mine = (user) => rows(user, 'select * from public.my_invitations()');
const tokenOf = async (invitation) =>
  (await ownerRows('select token from public.invitations where id = $1', [invitation]))[0].token;

test('setup: two verified employers', async () => {
  id.admin = await makeAdmin('mine-admin@example.test');
  ({ user: id.userA, org: id.orgA } = await makeVerifiedEmployer('mine-a@example.test', 'Mine A Ltd', id.admin));
  ({ user: id.userB, org: id.orgB } = await makeVerifiedEmployer('mine-b@example.test', 'Mine B Ltd', id.admin));
});

test('someone invited before they had an account finds the invitation once they have signed up', async () => {
  id.invitationA = await invite(id.userA, id.orgA, 'newcomer@example.test');
  id.newcomer = await createUser('newcomer@example.test');

  const found = await mine(id.newcomer);
  assert.equal(found.length, 1);
  assert.deepEqual(
    [found[0].organisation_name, found[0].organisation_type, found[0].user_role, found[0].membership_role],
    ['Mine A Ltd', 'employer', 'employer', 'member'],
  );
  assert.equal(found[0].token, await tokenOf(id.invitationA));
  assert.ok(found[0].expires_at > new Date());
  // Nothing more than that is given away: no invited address, no ids.
  assert.deepEqual(Object.keys(found[0]).sort(), [
    'expires_at', 'membership_role', 'organisation_name', 'organisation_type', 'token', 'user_role',
  ]);
});

test('invitations from more than one organisation are all listed, newest first', async () => {
  id.invitationB = await invite(id.userB, id.orgB, 'newcomer@example.test', 'admin');
  const found = await mine(id.newcomer);
  assert.deepEqual(found.map((i) => [i.organisation_name, i.membership_role]), [['Mine B Ltd', 'admin'], ['Mine A Ltd', 'member']]);
});

test('nobody else is shown them, not even the person who sent one', async () => {
  const stranger = await createUser('mine-stranger@example.test');
  assert.deepEqual(await mine(stranger), []);
  assert.deepEqual(await mine(id.userA), []);
  assert.deepEqual(await mine(id.userB), []);
});

test('capital letters in the sign-in address make no difference', async () => {
  await invite(id.userA, id.orgA, 'mixed.case@example.test');
  const user = await createUser('Mixed.Case@Example.Test');
  assert.deepEqual((await mine(user)).map((i) => i.organisation_name), ['Mine A Ltd']);
});

test('an address that has not been confirmed is shown nothing', async () => {
  await invite(id.userA, id.orgA, 'unconfirmed@example.test');
  const [user] = await ownerRows(
    "insert into auth.users (email, raw_user_meta_data) values ('unconfirmed@example.test', '{}') returning id");
  assert.deepEqual(await mine(user.id), []);
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [user.id]);
  assert.equal((await mine(user.id)).length, 1);
});

test('the listed token is the one that joins the organisation, and a used invitation is no longer listed', async () => {
  const [first] = (await mine(id.newcomer)).filter((i) => i.organisation_name === 'Mine A Ltd');
  assert.equal(await rpc(id.newcomer, 'accept_invitation', { p_token: first.token }), 'employer');
  const [membership] = await ownerRows('select organisation_id, role from public.memberships where user_id = $1', [id.newcomer]);
  assert.deepEqual([membership.organisation_id, membership.role], [id.orgA, 'member']);
  assert.deepEqual((await mine(id.newcomer)).map((i) => i.organisation_name), ['Mine B Ltd']);
});

test('a cancelled invitation is no longer listed', async () => {
  await rpc(id.userB, 'cancel_invitation', { p_invitation_id: id.invitationB });
  assert.deepEqual(await mine(id.newcomer), []);
});

test('an expired invitation is not listed', async () => {
  const invitation = await invite(id.userA, id.orgA, 'too-late@example.test');
  const user = await createUser('too-late@example.test');
  assert.equal((await mine(user)).length, 1);
  await ownerRows("update public.invitations set expires_at = now() - interval '1 minute' where id = $1", [invitation]);
  assert.deepEqual(await mine(user), []);
});

test('a new invitation to the same address replaces the old one in the list', async () => {
  const user = await createUser('asked-twice@example.test');
  const first = await tokenOf(await invite(id.userA, id.orgA, 'asked-twice@example.test', 'member'));
  const second = await tokenOf(await invite(id.userA, id.orgA, 'asked-twice@example.test', 'admin'));
  const found = await mine(user);
  assert.deepEqual(found.map((i) => [i.token, i.membership_role]), [[second, 'admin']]);
  assert.notEqual(first, second);
});

test('it cannot be called signed out', async () => {
  await assert.rejects(mine(null), /permission denied/);
});
