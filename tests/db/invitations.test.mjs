// Invitations (sending, previewing, cancelling), as each kind of user.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, ownerRows, rpc, call, overlap, refused,
  createUser, makeAdmin, makeCollege, makeStudent, makeEmployer, makeVerifiedEmployer, joinOrganisation as join,
} from './helpers.mjs';

const id = {};

const invite = (user, organisation, email, userRole = 'employer', membershipRole) =>
  rpc(user, 'invite_to_organisation', {
    p_organisation_id: organisation, p_email: email, p_user_role: userRole,
    ...(membershipRole === undefined ? {} : { p_membership_role: membershipRole }),
  });
const tokenOf = async (invitation) => (await ownerRows('select token from public.invitations where id = $1', [invitation]))[0]?.token;
const preview = (user, token) => rows(user, 'select * from public.invitation_preview($1)', [token]);
const openInvitations = async (organisation) =>
  (await ownerRows('select count(*)::int as n from public.invitations where organisation_id = $1 and accepted_at is null', [organisation]))[0].n;
const roleOf = async (user) => (await ownerRows('select role from public.memberships where user_id = $1', [user]))[0]?.role;

test('setup: two employers with a colleague each, a college, a student, DfE and a T-Placement admin', async () => {
  id.admin = await makeAdmin('inv-admin@example.test');
  // Only a verified organisation can send invitations.
  ({ user: id.userA, org: id.orgA } = await makeVerifiedEmployer('inv-a@example.test', 'Invites A Ltd', id.admin));
  ({ user: id.userB, org: id.orgB } = await makeVerifiedEmployer('inv-b@example.test', 'Invites B Ltd', id.admin));
  id.memberA = await join('inv-a-colleague@example.test', id.orgA, 'member');
  ({ org: id.college, staff: id.staff } = await makeCollege('Invites College', 'inv-college.example.test', 'staff@inv-college.example.test'));
  id.student = await makeStudent('student@inv-college.example.test', id.college);
  const [dfe] = await ownerRows("insert into public.organisations (type, name, status) values ('dfe', 'Department (test)', 'verified') returning id");
  id.dfe = dfe.id;
  id.dfeUser = await join('inv-dfe@example.test', id.dfe, 'admin', 'dfe');
});

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

test('an organisation admin invites someone; the address is tidied and stored in lower case', async () => {
  id.invitation = await invite(id.userA, id.orgA, '  New.Person@Example.Test \n');
  const [inv] = await rows(id.userA, 'select email::text, user_role, membership_role, invited_by, accepted_at, token from public.invitations where id = $1', [id.invitation]);
  assert.equal(inv.email, 'new.person@example.test');
  assert.deepEqual([inv.user_role, inv.membership_role, inv.invited_by, inv.accepted_at], ['employer', 'member', id.userA, null]);
  assert.ok(inv.token);
});

test('only organisation admins (and T-Placement admins) can send invitations', async () => {
  for (const [who, user] of Object.entries({ 'a plain member': id.memberA, 'another employer': id.userB, 'college staff': id.staff, 'a student': id.student, 'a DfE user': id.dfeUser })) {
    await assert.rejects(invite(user, id.orgA, 'x@example.test'), refused('42501', /Only organisation admins can send invitations/), who);
  }
  await assert.rejects(invite(null, id.orgA, 'x@example.test'), /permission denied/);
  // An organisation that does not exist gets the same answer as one the caller is not an admin of.
  await assert.rejects(invite(id.userA, randomUUID(), 'x@example.test'), refused('42501', /Only organisation admins can send invitations/));
  await assert.rejects(invite(id.admin, randomUUID(), 'x@example.test'), refused('P0001', /Organisation not found/));
  const byAdmin = await invite(id.admin, id.orgA, 'invited-by-tplacement@example.test');
  assert.ok(byAdmin);
  // Nobody can write to the table directly.
  await assert.rejects(rows(id.userA, "insert into public.invitations (email, organisation_id, user_role, membership_role) values ('y@example.test', $1, 'employer', 'admin')", [id.orgA]), /permission denied/);
  await assert.rejects(rows(id.userA, "update public.invitations set email = 'y@example.test'"), /permission denied/);
  await assert.rejects(rows(id.userA, 'delete from public.invitations'), /permission denied/);
});

test('the address must look like an email address', async () => {
  const bad = [
    null, '', '   ', 'plain', 'no-at.example.test', '@example.test', 'someone@', 'someone@example', 'someone@.test',
    'someone@example.', 'some one@example.test', 'someone@exa mple.test', 'someone@@example.test',
    'a@b@example.test', 'someone@-example.test', 'someone@example-.test', 'someone,else@example.test',
    '<someone@example.test>', 'Someone <someone@example.test>', 'someone@example.test\nbcc: other@example.test',
    'someone@example.test, other@example.test', 'someone@example.test;other@example.test',
    `${'a'.repeat(65)}@example.test`, `someone@${'a'.repeat(250)}.test`, 'sömeone@example.test',
  ];
  for (const address of bad) {
    await assert.rejects(invite(id.userA, id.orgA, address), refused('P0001', /^Enter a valid email address\.$/), `accepted ${JSON.stringify(address)}`);
  }
  for (const address of ['first.last+tag@sub.example.test', 'o\'neil_x-y@example.test', 'A1@B2.EXAMPLE.TEST']) {
    assert.ok(await invite(id.userA, id.orgA, address), `refused ${address}`);
  }
});

test('someone already in the organisation cannot be invited to it again', async () => {
  await assert.rejects(invite(id.userA, id.orgA, 'inv-a-colleague@example.test'), refused('P0001', /already in your organisation/));
  await assert.rejects(invite(id.userA, id.orgA, ' INV-A-Colleague@Example.Test'), refused('P0001', /already in your organisation/));
  await assert.rejects(invite(id.userA, id.orgA, 'inv-a@example.test'), refused('P0001', /already in your organisation/));
  await assert.rejects(invite(id.staff, id.college, 'staff@inv-college.example.test', 'student'), refused('P0001', /already in your organisation/));
  // Someone in a different organisation can be invited (they can only accept once they have left it).
  assert.ok(await invite(id.userA, id.orgA, 'inv-b@example.test'));
});

test('who can invite whom depends on the kind of organisation', async () => {
  await assert.rejects(invite(id.userA, id.orgA, 'x@example.test', 'college'), refused('P0001', /employer organisation cannot invite a college/));
  await assert.rejects(invite(id.userA, id.orgA, 'x@example.test', 'student'), refused('P0001', /cannot invite a student/));
  await assert.rejects(invite(id.userA, id.orgA, 'x@example.test', 'admin'), refused('P0001', /cannot invite a admin/));
  await assert.rejects(invite(id.userA, id.orgA, 'x@example.test', null), refused('P0001', /Choose a role/));
  await assert.rejects(invite(id.staff, id.college, 'x@example.test', 'employer'), refused('P0001', /college organisation cannot invite a employer/));
  await assert.rejects(invite(id.dfeUser, id.dfe, 'x@example.test', 'dfe'), refused('42501', /Only T-Placement admins can invite DfE users/));
  assert.ok(await invite(id.admin, id.dfe, 'analyst@example.test', 'dfe'));

  const staffInvite = await invite(id.staff, id.college, 'tutor@inv-college.example.test', 'college', 'admin');
  const studentInvite = await invite(id.staff, id.college, 'learner@inv-college.example.test', 'student', 'admin');
  const made = await ownerRows('select id, user_role, membership_role from public.invitations where id = any($1)', [[staffInvite, studentInvite]]);
  assert.deepEqual(made.find((r) => r.id === staffInvite).membership_role, 'admin');
  // Students never become members, whatever membership role was asked for.
  assert.deepEqual(made.find((r) => r.id === studentInvite).membership_role, null);
});

test('a new invitation to the same address replaces the earlier one: only the newest link works', async () => {
  const first = await invite(id.userA, id.orgA, 'twice@example.test');
  const firstToken = await tokenOf(first);
  const second = await invite(id.userA, id.orgA, 'TWICE@example.test', 'employer', 'admin');
  const secondToken = await tokenOf(second);
  assert.notEqual(firstToken, secondToken);

  const left = await ownerRows("select id from public.invitations where organisation_id = $1 and email = 'twice@example.test'", [id.orgA]);
  assert.deepEqual(left.map((r) => r.id), [second]);

  const invitee = await createUser('twice@example.test');
  assert.deepEqual(await preview(invitee, firstToken), []);
  await assert.rejects(rpc(invitee, 'accept_invitation', { p_token: firstToken }), refused('P0001', /invalid or has expired/));
  assert.equal((await preview(invitee, secondToken)).length, 1);
  assert.equal(await rpc(invitee, 'accept_invitation', { p_token: secondToken }), 'employer');
  assert.equal(await roleOf(invitee), 'admin');
  // The same address at another organisation is a separate invitation.
  assert.ok(await invite(id.userB, id.orgB, 'new.person@example.test'));
  assert.ok(await tokenOf(id.invitation), 'organisation A\'s invitation to that address was removed');
});

test('two invitations to one address sent at the same moment leave one open link', async () => {
  const send = (role) => ({ user: id.userB, ...call('invite_to_organisation', { p_organisation_id: id.orgB, p_email: 'same-moment@example.test', p_user_role: 'employer', p_membership_role: role }) });
  const outcome = await overlap(send('member'), send('admin'));
  assert.equal(outcome.error, undefined, outcome.error?.message);
  const left = await ownerRows("select membership_role from public.invitations where organisation_id = $1 and email = 'same-moment@example.test' and accepted_at is null", [id.orgB]);
  assert.deepEqual(left, [{ membership_role: 'admin' }]);
});

test('an organisation can have at most 100 unaccepted invitations', async () => {
  const { user, org } = await makeVerifiedEmployer('inv-busy@example.test', 'Invites Busy Ltd', id.admin);
  await ownerRows(
    `insert into public.invitations (email, organisation_id, user_role, membership_role, expires_at)
     select 'waiting-' || n || '@example.test', $1, 'employer', 'member',
            case when n <= 10 then now() - interval '1 day' else now() + interval '14 days' end
     from generate_series(1, 99) n`, [org]);
  // Accepted invitations do not count.
  await ownerRows(
    `insert into public.invitations (email, organisation_id, user_role, membership_role, accepted_at)
     select 'joined-' || n || '@example.test', $1, 'employer', 'member', now() from generate_series(1, 20) n`, [org]);

  const hundredth = await invite(user, org, 'waiting-100@example.test');
  await assert.rejects(invite(user, org, 'waiting-101@example.test'), refused('P0001', /^You have 100 invitations waiting\. Cancel some before sending more\.$/));
  assert.equal(await openInvitations(org), 100);
  // Sending again to an address that is already waiting replaces it, so it still works.
  assert.ok(await invite(user, org, 'waiting-50@example.test'));
  assert.equal(await openInvitations(org), 100);
  // Expired invitations count until they are cancelled; cancelling one makes room.
  const [expired] = await ownerRows("select id from public.invitations where organisation_id = $1 and email = 'waiting-1@example.test'", [org]);
  await rpc(user, 'cancel_invitation', { p_invitation_id: expired.id });
  assert.ok(await invite(user, org, 'waiting-101@example.test'));
  await assert.rejects(invite(user, org, 'waiting-102@example.test'), refused('P0001', /100 invitations waiting/));
  // Another organisation is not affected.
  assert.ok(await invite(id.userB, id.orgB, 'waiting-102@example.test'));
  assert.ok(hundredth);
});

// ---------------------------------------------------------------------------
// Previewing
// ---------------------------------------------------------------------------

test('the preview shows what is on offer without showing the invited address', async () => {
  const token = await tokenOf(id.invitation);
  const invitee = await createUser('new.person@example.test');
  const [seen] = await preview(invitee, token);
  assert.deepEqual(Object.keys(seen).sort(), ['email_matches', 'expires_at', 'membership_role', 'organisation_name', 'organisation_type', 'user_role']);
  assert.deepEqual(
    { ...seen, expires_at: null },
    { organisation_name: 'Invites A Ltd', organisation_type: 'employer', user_role: 'employer', membership_role: 'member', email_matches: true, expires_at: null },
  );
  const [{ expires_at }] = await ownerRows('select expires_at from public.invitations where id = $1', [id.invitation]);
  assert.equal(seen.expires_at.getTime(), expires_at.getTime());

  // Anyone else holding the link sees the same offer, and only that it is not for them.
  for (const user of [id.userB, id.student, id.staff, id.admin]) {
    const [other] = await preview(user, token);
    assert.equal(other.email_matches, false);
    assert.ok(!JSON.stringify(other).includes('new.person'));
  }
  await assert.rejects(preview(null, token), /permission denied/);
  // The invitee cannot read the invitations table itself.
  assert.deepEqual(await rows(invitee, 'select * from public.invitations'), []);
});

test('no preview for an unknown, expired, used or cancelled invitation', async () => {
  const invitee = await createUser('preview-states@example.test');
  assert.deepEqual(await preview(invitee, randomUUID()), []);

  const expired = await invite(id.userA, id.orgA, 'preview-states@example.test');
  const token = await tokenOf(expired);
  assert.equal((await preview(invitee, token)).length, 1);
  await ownerRows("update public.invitations set expires_at = now() - interval '1 second' where id = $1", [expired]);
  assert.deepEqual(await preview(invitee, token), []);
  await assert.rejects(rpc(invitee, 'accept_invitation', { p_token: token }), refused('P0001', /invalid or has expired/));

  const used = await invite(id.userA, id.orgA, 'preview-states@example.test');
  const usedToken = await tokenOf(used);
  await rpc(invitee, 'accept_invitation', { p_token: usedToken });
  assert.deepEqual(await preview(invitee, usedToken), []);

  const cancelled = await invite(id.userA, id.orgA, 'preview-cancelled@example.test');
  const cancelledToken = await tokenOf(cancelled);
  await rpc(id.userA, 'cancel_invitation', { p_invitation_id: cancelled });
  assert.deepEqual(await preview(await createUser('preview-cancelled@example.test'), cancelledToken), []);
});

// ---------------------------------------------------------------------------
// Cancelling
// ---------------------------------------------------------------------------

test('organisation admins and T-Placement admins cancel invitations that have not been accepted', async () => {
  const invitation = await invite(id.userA, id.orgA, 'to-cancel@example.test');
  const token = await tokenOf(invitation);
  for (const [who, user] of Object.entries({ 'a plain member': id.memberA, 'another employer': id.userB, 'college staff': id.staff, 'a student': id.student })) {
    // The same answer as for an invitation that does not exist: they cannot see invitations at all.
    await assert.rejects(rpc(user, 'cancel_invitation', { p_invitation_id: invitation }), refused('P0001', /^Invitation not found\.$/), who);
  }
  assert.ok(await tokenOf(invitation));
  await assert.rejects(rpc(null, 'cancel_invitation', { p_invitation_id: invitation }), /permission denied/);
  await assert.rejects(rpc(id.userA, 'cancel_invitation', { p_invitation_id: randomUUID() }), refused('P0001', /Invitation not found/));

  await rpc(id.userA, 'cancel_invitation', { p_invitation_id: invitation });
  assert.equal(await tokenOf(invitation), undefined);
  const invitee = await createUser('to-cancel@example.test');
  await assert.rejects(rpc(invitee, 'accept_invitation', { p_token: token }), refused('P0001', /invalid or has expired/));
  await assert.rejects(rpc(id.userA, 'cancel_invitation', { p_invitation_id: invitation }), refused('P0001', /Invitation not found/));

  // A T-Placement admin can cancel any organisation's invitation.
  const another = await invite(id.userA, id.orgA, 'to-cancel@example.test');
  await rpc(id.admin, 'cancel_invitation', { p_invitation_id: another });
  assert.equal(await tokenOf(another), undefined);
});

test('an accepted invitation cannot be cancelled', async () => {
  const [accepted] = await ownerRows("select id from public.invitations where organisation_id = $1 and email = 'inv-a-colleague@example.test'", [id.orgA]);
  await assert.rejects(rpc(id.userA, 'cancel_invitation', { p_invitation_id: accepted.id }), refused('P0001', /already been accepted/));
  assert.equal(await roleOf(id.memberA), 'member');
});

test('cancelled invitations stay in the audit log, without their tokens', async () => {
  const entries = await rows(id.admin, "select old_row from public.audit_log where table_name = 'invitations' and action = 'delete' and old_row ->> 'email' = 'to-cancel@example.test'");
  assert.equal(entries.length, 2);
  assert.ok(entries.every((e) => !('token' in e.old_row)));
});
