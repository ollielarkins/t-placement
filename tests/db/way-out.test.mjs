// Nobody is kept in an organisation (re-check new problems new-01 and new-03).
//
// new-01: once an organisation's only admin was deleted (through Auth), its other members could
// not leave ("An organisation needs at least one admin."), nobody inside could invite or change
// roles, and T-Placement could not make one of them an admin or invite their address again.
// new-03: a verified employer's admin invited a student's address as an admin and left. The
// student, the only admin and the only member, could not leave, could not set up as a student
// and could not step down, and once the organisation was suspended could not invite anyone to
// hand over to.
//
// Now a plain member can always leave; the only admin can leave when nobody else is left (and
// otherwise makes someone an admin first, which works while suspended too); T-Placement admins
// can change roles in any organisation but cannot leave one with members and no admin; and
// T-Placement's admins are told when an organisation is left without an admin.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  ownerRows, rpc, refused, overlap, call, createUser, makeAdmin, makeCollege, makeVerifiedEmployer,
  joinOrganisation, setOrganisationStatus, forgetLimits,
} from './helpers.mjs';

const id = {};
let n = 0;

const NEEDS_ADMIN = /^An organisation needs at least one admin\.$/;
const ONLY_ADMINS = /^Only organisation admins can change roles\.$/;

const deleteAccount = (userId) => ownerRows('delete from auth.users where id = $1', [userId]);
const membership = async (user, org) =>
  (await ownerRows('select role from public.memberships where user_id = $1 and organisation_id = $2', [user, org]))[0]?.role ?? null;
const accountRole = async (user) => (await ownerRows('select role from public.profiles where id = $1', [user]))[0].role;
const leave = (user, org) => rpc(user, 'leave_organisation', { p_organisation_id: org });
const setRole = (user, org, target, role) =>
  rpc(user, 'set_membership_role', { p_organisation_id: org, p_user_id: target, p_role: role });
const onboard = (user) => rpc(user, 'complete_student_onboarding', {
  p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: id.college,
  p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
});

// The T-Placement admins told that this organisation has no admin (unread notices).
const told = async (org) => (await ownerRows(
  `select user_id from public.notifications
   where kind = 'organisation_without_admin' and payload = jsonb_build_object('organisation_id', $1::uuid) and read_at is null
   order by user_id`, [org])).map((row) => row.user_id);
const everyAdmin = () => [id.admin, id.otherAdmin].sort();

const freshEmployer = async () => {
  await forgetLimits();
  n += 1;
  return makeVerifiedEmployer(`way-out-boss-${n}@example.test`, `Way Out ${n} Ltd`, id.admin);
};

before(async () => {
  id.admin = await makeAdmin('way-out-admin@example.test');
  id.otherAdmin = await makeAdmin('way-out-admin-2@example.test');
  const college = await makeCollege('Way Out College', 'way-out-college.example.test', 'staff@way-out-college.example.test');
  id.college = college.org;
});

test('the members of an organisation whose only admin was deleted can leave it', async () => {
  const employer = await freshEmployer();
  const first = await joinOrganisation(`way-out-first-${n}@example.test`, employer.org, 'member');
  const second = await joinOrganisation(`way-out-second-${n}@example.test`, employer.org, 'member');
  assert.deepEqual(await told(employer.org), []);

  await deleteAccount(employer.user);
  assert.deepEqual(await told(employer.org), everyAdmin(), 'T-Placement is told it has no admin');

  await leave(first, employer.org);
  assert.equal(await membership(first, employer.org), null);
  assert.equal(await accountRole(first), null, 'free to start again');
  await leave(second, employer.org);
  assert.equal(await membership(second, employer.org), null);
});

test('T-Placement can make a member of an organisation with no admin its admin', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`way-out-member-${n}@example.test`, employer.org, 'member');
  await deleteAccount(employer.user);

  await assert.rejects(setRole(member, employer.org, member, 'admin'), refused('42501', ONLY_ADMINS));
  await setRole(id.admin, employer.org, member, 'admin');
  assert.equal(await membership(member, employer.org), 'admin');
  // The organisation is run again from inside: its new admin can invite.
  assert.ok(await rpc(member, 'invite_to_organisation', {
    p_organisation_id: employer.org, p_email: `way-out-new-${n}@example.test`, p_user_role: 'employer',
  }));
});

test('T-Placement can change roles in any organisation, but cannot leave one with members and no admin', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`way-out-deputy-${n}@example.test`, employer.org, 'member');
  await setRole(id.admin, employer.org, member, 'admin');
  await setRole(id.admin, employer.org, employer.user, 'member');
  assert.deepEqual([await membership(employer.user, employer.org), await membership(member, employer.org)], ['member', 'admin']);
  await assert.rejects(setRole(id.admin, employer.org, member, 'member'), refused('P0001', NEEDS_ADMIN));
  assert.equal(await membership(member, employer.org), 'admin');

  // Nobody else outside the organisation's admins can: a plain member of it, an admin of
  // another organisation, a student.
  const other = await freshEmployer();
  const student = await createUser(`way-out-student-${n}@way-out-college.example.test`);
  await onboard(student);
  for (const who of [employer.user, other.user, student]) {
    await assert.rejects(setRole(who, employer.org, employer.user, 'admin'), refused('42501', ONLY_ADMINS));
  }
  assert.deepEqual(await told(employer.org), []);
});

test("a student left as the only admin of a stranger's organisation can leave it and set up as a student", async () => {
  const stranger = await freshEmployer();
  const address = `kid-${n}@way-out-college.example.test`;
  const kid = await createUser(address, 'Kid');
  const invitation = await rpc(stranger.user, 'invite_to_organisation', {
    p_organisation_id: stranger.org, p_email: address, p_user_role: 'employer', p_membership_role: 'admin',
  });
  const [{ token }] = await ownerRows('select token from public.invitations where id = $1', [invitation]);
  await rpc(kid, 'accept_invitation', { p_token: token });
  await leave(stranger.user, stranger.org);
  assert.deepEqual(await told(stranger.org), []);
  await setOrganisationStatus(id.admin, stranger.org, 'suspended', 'Reported.');

  await leave(kid, stranger.org);
  assert.equal(await membership(kid, stranger.org), null);
  assert.equal(await accountRole(kid), null);
  assert.equal(await onboard(kid), 'confirmed');
  assert.equal(await accountRole(kid), 'student');
  assert.deepEqual(await told(stranger.org), everyAdmin(), 'T-Placement is told nobody runs it now');
});

test('the only admin still cannot leave others without an admin, and can hand over while suspended', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`way-out-stays-${n}@example.test`, employer.org, 'member');
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'Checking.');

  await assert.rejects(leave(employer.user, employer.org), refused('P0001', NEEDS_ADMIN));
  assert.equal(await membership(employer.user, employer.org), 'admin');
  await setRole(employer.user, employer.org, member, 'admin');
  await leave(employer.user, employer.org);
  assert.equal(await membership(employer.user, employer.org), null);
  assert.deepEqual(await told(employer.org), []);
});

test('the only admin leaving as the last other member leaves: the admin waits, then goes', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`way-out-race-${n}@example.test`, employer.org, 'member');
  const second = await overlap(
    { user: member, ...call('leave_organisation', { p_organisation_id: employer.org }) },
    { user: employer.user, ...call('leave_organisation', { p_organisation_id: employer.org }) },
  );
  assert.equal(second.error, undefined, second.error?.message);
  assert.equal(await membership(member, employer.org), null);
  assert.equal(await membership(employer.user, employer.org), null);
  assert.deepEqual(await told(employer.org), everyAdmin());
});
