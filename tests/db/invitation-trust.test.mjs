// Which invitations count, who can leave an organisation, and what an invitation to be a
// student can and cannot do.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, refused, daysFromToday,
  createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer,
  joinOrganisation, makeLiveListing, setOrganisationStatus, placeStudent, threadOf,
} from './helpers.mjs';

const id = {};
let n = 0;
const INVALID = /^This invitation is invalid or has expired\.$/;

const invite = (user, organisation, email, userRole = 'employer', membershipRole = 'member') =>
  rpc(user, 'invite_to_organisation', {
    p_organisation_id: organisation, p_email: email, p_user_role: userRole,
    ...(userRole === 'student' ? {} : { p_membership_role: membershipRole }),
  });
const tokenOf = async (invitation) =>
  (await ownerRows('select token from public.invitations where id = $1', [invitation]))[0]?.token;
const mine = (user) => rows(user, 'select * from public.my_invitations()');
const preview = (user, token) => rows(user, 'select * from public.invitation_preview($1)', [token]);
const accept = (user, token) => rpc(user, 'accept_invitation', { p_token: token });
const profileRole = async (user) => (await ownerRows('select role from public.profiles where id = $1', [user]))[0].role;
const membershipOf = async (user) =>
  (await ownerRows('select organisation_id, role from public.memberships where user_id = $1', [user]))[0] ?? null;
const studentRow = async (user) =>
  (await ownerRows('select college_id, college_link_status, college_email::text, date_of_birth from public.students where profile_id = $1', [user]))[0] ?? null;
const freshEmployer = () => {
  n += 1;
  return makeVerifiedEmployer(`trust-boss-${n}@example.test`, `Trust Works ${n} Ltd`, id.admin);
};

before(async () => {
  id.admin = await makeAdmin('trust-admin@example.test');
  ({ org: id.collegeA, staff: id.staffA } = await makeCollege('Trust College A', 'a.trust.example.test', 'tutor@a.trust.example.test'));
  ({ org: id.collegeB, staff: id.staffB } = await makeCollege('Trust College B', 'b.trust.example.test', 'tutor@b.trust.example.test'));
});

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

test('an organisation that is not verified cannot send invitations', async () => {
  const pending = await makeEmployer('trust-pending@example.test', 'Trust Pending Ltd');
  const NOT_VERIFIED = /^Your organisation cannot send invitations while it is not verified\.$/;
  await assert.rejects(invite(pending.user, pending.org, 'a-student@a.trust.example.test'), refused('P0001', NOT_VERIFIED));

  const employer = await freshEmployer();
  for (const status of ['suspended', 'rejected']) {
    await setOrganisationStatus(id.admin, employer.org, status, 'Under review.');
    await assert.rejects(invite(employer.user, employer.org, 'someone@example.test'), refused('P0001', NOT_VERIFIED));
  }
  // A suspended college cannot invite staff or students either.
  const college = await makeCollege('Trust Suspended College', 'suspended.trust.example.test', 'tutor@suspended.trust.example.test');
  await setOrganisationStatus(id.admin, college.org, 'suspended', 'Under review.');
  await assert.rejects(invite(college.staff, college.org, 'new-tutor@example.test', 'college'), refused('P0001', NOT_VERIFIED));
  await assert.rejects(invite(college.staff, college.org, 'new-student@example.test', 'student'), refused('P0001', NOT_VERIFIED));
  assert.deepEqual(await ownerRows('select id from public.invitations where organisation_id in ($1, $2, $3)', [pending.org, employer.org, college.org]), []);

  // T-Placement can add someone to an organisation it has not verified yet, and that invitation works.
  const byAdmin = await invite(id.admin, pending.org, 'trust-pending-colleague@example.test');
  const colleague = await createUser('trust-pending-colleague@example.test');
  assert.equal((await mine(colleague)).length, 1);
  assert.equal(await accept(colleague, await tokenOf(byAdmin)), 'employer');
});

test('a made-up employer cannot get an invitation in front of a student', async () => {
  // The address belongs to a student-to-be who has signed up but not yet set anything up.
  const child = await createUser('new-student@a.trust.example.test');
  const lure = await makeEmployer('trust-lure@example.test', 'Trust College A Admissions');
  await assert.rejects(invite(lure.user, lure.org, 'new-student@a.trust.example.test', 'employer', 'admin'), refused('P0001', /not verified/));
  assert.deepEqual(await mine(child), []);
});

// ---------------------------------------------------------------------------
// An invitation stands only while its sender could still send it
// ---------------------------------------------------------------------------

test('an invitation stops counting while its organisation is not verified', async () => {
  const employer = await freshEmployer();
  const invitation = await invite(employer.user, employer.org, 'trust-waiting@example.test');
  const token = await tokenOf(invitation);
  const invitee = await createUser('trust-waiting@example.test');
  assert.equal((await mine(invitee)).length, 1);

  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'Under review.');
  assert.deepEqual(await mine(invitee), []);
  assert.deepEqual(await preview(invitee, token), []);
  await assert.rejects(accept(invitee, token), refused('P0001', INVALID));
  assert.equal(await membershipOf(invitee), null);

  await setOrganisationStatus(id.admin, employer.org, 'verified');
  assert.equal((await mine(invitee)).length, 1);
  assert.equal((await preview(invitee, token)).length, 1);
  assert.equal(await accept(invitee, token), 'employer');
});

test('an invitation T-Placement sent stops working when the organisation goes on hold', async () => {
  // Suspended, and sent back to be checked once verified: both put an employer on hold.
  for (const [hold, note] of [['suspended', 'Under review.'], ['pending', 'Checking again.']]) {
    const employer = await freshEmployer();
    const email = `trust-from-us-${hold}@example.test`;
    const fromUs = await tokenOf(await invite(id.admin, employer.org, email, 'employer', 'admin'));
    const fromThem = await tokenOf(await invite(employer.user, employer.org, `trust-from-them-${hold}@example.test`));
    const invitee = await createUser(email);
    assert.equal((await mine(invitee)).length, 1);

    await setOrganisationStatus(id.admin, employer.org, hold, note);
    assert.deepEqual(await mine(invitee), [], hold);
    assert.deepEqual(await preview(invitee, fromUs), [], hold);
    await assert.rejects(accept(invitee, fromUs), refused('P0001', INVALID));
    assert.equal(await membershipOf(invitee), null, hold);

    // T-Placement can still invite someone on purpose while the hold lasts.
    await invite(id.admin, employer.org, email, 'employer', 'admin');
    assert.equal((await mine(invitee)).length, 1, hold);

    // The organisation's own invitation counts again once it is verified again, as before.
    await setOrganisationStatus(id.admin, employer.org, 'verified');
    const colleague = await createUser(`trust-from-them-${hold}@example.test`);
    assert.equal((await preview(colleague, fromThem)).length, 1, hold);
  }

  // A college too, when T-Placement suspends it.
  const { org: college } = await makeCollege('Trust College Held', 'held.trust.example.test', null);
  const staffToken = await tokenOf(await invite(id.admin, college, 'tutor@held.trust.example.test', 'college', 'admin'));
  const tutor = await createUser('tutor@held.trust.example.test');
  assert.equal((await mine(tutor)).length, 1);
  await setOrganisationStatus(id.admin, college, 'suspended', 'Under review.');
  assert.deepEqual(await mine(tutor), []);
  await assert.rejects(accept(tutor, staffToken), refused('P0001', INVALID));
});

test('an admin who is removed cannot come back through an invitation they sent themselves', async () => {
  const employer = await freshEmployer();
  const second = await joinOrganisation(`trust-second-${n}@example.test`, employer.org, 'admin');
  // The second admin quietly invites another address of their own, as an admin.
  const back = await invite(second, employer.org, `trust-second-other-address-${n}@example.test`, 'employer', 'admin');
  const token = await tokenOf(back);
  const kept = await invite(employer.user, employer.org, `trust-kept-${n}@example.test`);
  const otherAddress = await createUser(`trust-second-other-address-${n}@example.test`);
  assert.equal((await mine(otherAddress)).length, 1);

  assert.equal(await count(employer.user, 'delete from public.memberships where organisation_id = $1 and user_id = $2', [employer.org, second]), 1);

  // The invitation went with them. Invitations sent by the admins who remain are untouched.
  assert.equal(await tokenOf(back), undefined);
  assert.ok(await tokenOf(kept));
  assert.deepEqual(await mine(otherAddress), []);
  await assert.rejects(accept(otherAddress, token), refused('P0001', INVALID));
  assert.equal(await membershipOf(otherAddress), null);
  assert.deepEqual(await rows(second, 'select id from public.invitations'), []);

  // Even if such a row were still there, it would not count: its sender is no longer an admin.
  const [stale] = await ownerRows(
    `insert into public.invitations (email, organisation_id, user_role, membership_role, invited_by)
     values ($1, $2, 'employer', 'admin', $3) returning token`,
    [`trust-second-other-address-${n}@example.test`, employer.org, second]);
  assert.deepEqual(await mine(otherAddress), []);
  assert.deepEqual(await preview(otherAddress, stale.token), []);
  await assert.rejects(accept(otherAddress, stale.token), refused('P0001', INVALID));
});

test('an admin who is made a plain member loses their invitations and can no longer read any', async () => {
  const employer = await freshEmployer();
  const second = await joinOrganisation(`trust-demoted-${n}@example.test`, employer.org, 'admin');
  const sent = await invite(second, employer.org, `trust-demoted-friend-${n}@example.test`, 'employer', 'admin');
  const token = await tokenOf(sent);
  await invite(employer.user, employer.org, `trust-other-${n}@example.test`);
  assert.equal((await rows(second, 'select id from public.invitations where accepted_at is null')).length, 2);

  await rpc(employer.user, 'set_membership_role', { p_organisation_id: employer.org, p_user_id: second, p_role: 'member' });

  assert.equal(await tokenOf(sent), undefined);
  assert.deepEqual(await rows(second, 'select id, token from public.invitations'), []);
  const friend = await createUser(`trust-demoted-friend-${n}@example.test`);
  await assert.rejects(accept(friend, token), refused('P0001', INVALID));
  // The admin who is still an admin sees the one that is left.
  assert.equal((await rows(employer.user, 'select id from public.invitations where accepted_at is null')).length, 1);
});

// ---------------------------------------------------------------------------
// Leaving
// ---------------------------------------------------------------------------

test('a member can leave, and is then free to start again as a student', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`leaver-${n}@a.trust.example.test`, employer.org, 'member');
  assert.equal(await profileRole(member), 'employer');
  await assert.rejects(rpc(member, 'complete_student_onboarding', {
    p_full_name: 'Leaver', p_date_of_birth: '2009-05-01', p_college_id: id.collegeA,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  }), /already set up as employer/);

  await rpc(member, 'leave_organisation', { p_organisation_id: employer.org });
  assert.equal(await membershipOf(member), null);
  assert.equal(await profileRole(member), null);
  assert.deepEqual(await rows(member, 'select * from public.organisation_members($1)', [employer.org]), []);

  assert.equal(await rpc(member, 'complete_student_onboarding', {
    p_full_name: 'Leaver', p_date_of_birth: '2009-05-01', p_college_id: id.collegeA,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  }), 'confirmed');
  assert.equal(await profileRole(member), 'student');
});

test('the only admin cannot leave; an admin can once there is another', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`stays-${n}@example.test`, employer.org, 'member');
  await assert.rejects(rpc(employer.user, 'leave_organisation', { p_organisation_id: employer.org }),
    refused('P0001', /^An organisation needs at least one admin\.$/));
  assert.equal((await membershipOf(employer.user)).role, 'admin');

  await rpc(employer.user, 'set_membership_role', { p_organisation_id: employer.org, p_user_id: member, p_role: 'admin' });
  await rpc(employer.user, 'leave_organisation', { p_organisation_id: employer.org });
  assert.equal(await membershipOf(employer.user), null);
  assert.equal(await profileRole(employer.user), null);
  // Having left, they can set up a new organisation.
  assert.ok(await rpc(employer.user, 'create_employer_organisation', { p_name: 'Starting Again Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' }));
});

test('leaving needs a membership, and a signed-in user', async () => {
  const employer = await freshEmployer();
  const stranger = await createUser(`trust-stranger-${n}@example.test`);
  const NOT_IN = /^You are not in that organisation\.$/;
  await assert.rejects(rpc(stranger, 'leave_organisation', { p_organisation_id: employer.org }), refused('P0001', NOT_IN));
  await assert.rejects(rpc(stranger, 'leave_organisation', { p_organisation_id: '00000000-0000-4000-8000-000000000000' }), refused('P0001', NOT_IN));
  await assert.rejects(rpc(null, 'leave_organisation', { p_organisation_id: employer.org }), /permission denied/);
});

test('someone an admin removes loses the role that came with the membership', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`removed-${n}@example.test`, employer.org, 'member');
  await count(employer.user, 'delete from public.memberships where organisation_id = $1 and user_id = $2', [employer.org, member]);
  assert.equal(await profileRole(member), null);

  const tutor = await makeCollegeStaff(`removed-tutor-${n}@a.trust.example.test`, id.collegeA);
  await count(id.staffA, 'delete from public.memberships where organisation_id = $1 and user_id = $2', [id.collegeA, tutor]);
  assert.equal(await profileRole(tutor), null);

  // Students and T-Placement admins have no membership and keep their role.
  const student = await makeStudent(`keeps-role-${n}@a.trust.example.test`, id.collegeA);
  assert.equal(await profileRole(student), 'student');
  assert.equal(await profileRole(id.admin), 'admin');
});

// ---------------------------------------------------------------------------
// Invitations to be a student
// ---------------------------------------------------------------------------

test('an invitation to be a student does not create the student record', async () => {
  const token = await tokenOf(await invite(id.staffA, id.collegeA, 'trust-newcomer@example.test', 'student'));
  const newcomer = await createUser('trust-newcomer@example.test');
  await assert.rejects(accept(newcomer, token), refused('P0001', /^Finish setting up your student account first\.$/));
  assert.equal(await studentRow(newcomer), null);
  assert.equal(await profileRole(newcomer), null);

  // They set up their account (which checks their age), then the invitation confirms them.
  await assert.rejects(rpc(newcomer, 'complete_student_onboarding', {
    p_full_name: 'Too Young', p_date_of_birth: daysFromToday(-365 * 12), p_college_id: id.collegeA,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  }), /at least 15/);
  assert.equal(await rpc(newcomer, 'complete_student_onboarding', {
    p_full_name: 'New Student', p_date_of_birth: '2009-05-01', p_college_id: id.collegeA,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  }), 'pending');
  assert.equal(await accept(newcomer, token), 'student');
  const after = await studentRow(newcomer);
  assert.equal(after.college_id, id.collegeA);
  assert.equal(after.college_link_status, 'confirmed');
  assert.equal(after.college_email, 'trust-newcomer@example.test');
  assert.ok(after.date_of_birth);
});

test('an invitation moves a student whose first choice of college had not confirmed them', async () => {
  const student = await makeStudent('trust-undecided@example.test', id.collegeA);
  assert.equal((await studentRow(student)).college_link_status, 'pending');
  const token = await tokenOf(await invite(id.staffB, id.collegeB, 'trust-undecided@example.test', 'student'));
  assert.equal(await accept(student, token), 'student');
  const after = await studentRow(student);
  assert.deepEqual([after.college_id, after.college_link_status], [id.collegeB, 'confirmed']);
});

test('a college cannot take a student who is confirmed at another college', async () => {
  const employer = await freshEmployer();
  const listing = await makeLiveListing(employer.user, employer.org);
  const student = await makeStudent('settled@a.trust.example.test', id.collegeA);
  const { placement } = await placeStudent(student, employer.user, listing);
  const before = await studentRow(student);
  assert.equal(before.college_link_status, 'confirmed');

  const token = await tokenOf(await invite(id.staffB, id.collegeB, 'settled@a.trust.example.test', 'student'));
  await assert.rejects(accept(student, token),
    refused('P0001', /^You are already with another college\. Ask T-Placement to move you\.$/));

  assert.deepEqual(await studentRow(student), before);
  assert.equal((await rows(id.staffA, 'select id from public.placements where id = $1', [placement])).length, 1);
  assert.deepEqual(await rows(id.staffB, 'select profile_id from public.students where profile_id = $1', [student]), []);
  assert.deepEqual(await rows(id.staffB, 'select id from public.placements where id = $1', [placement]), []);
  await assert.rejects(rpc(id.staffB, 'decide_placement', { p_placement_id: placement, p_approve: true }), refused('P0001', /Placement not found/));
});

test('a student with a placement under way is not moved by an invitation', async () => {
  const employer = await freshEmployer();
  const listing = await makeLiveListing(employer.user, employer.org);
  const student = await makeStudent('mid-placement@a.trust.example.test', id.collegeA);
  await placeStudent(student, employer.user, listing);
  // The first college has since said the student is not theirs.
  await ownerRows("update public.students set college_link_status = 'rejected' where profile_id = $1", [student]);
  const token = await tokenOf(await invite(id.staffB, id.collegeB, 'mid-placement@a.trust.example.test', 'student'));
  await assert.rejects(accept(student, token),
    refused('P0001', /^You cannot change college while you have a placement\. Ask T-Placement to move you\.$/));
  assert.equal((await studentRow(student)).college_id, id.collegeA);
});

test('an address that has not been confirmed cannot accept an invitation', async () => {
  const employer = await freshEmployer();
  const token = await tokenOf(await invite(employer.user, employer.org, 'trust-unconfirmed@example.test'));
  const [{ id: user }] = await ownerRows(
    "insert into auth.users (email, raw_user_meta_data) values ('trust-unconfirmed@example.test', '{}') returning id");
  assert.equal((await preview(user, token))[0].email_matches, false);
  await assert.rejects(accept(user, token), refused('P0001', /^Confirm your email address before you accept an invitation\.$/));
  assert.equal(await membershipOf(user), null);
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [user]);
  assert.equal((await preview(user, token))[0].email_matches, true);
  assert.equal(await accept(user, token), 'employer');
});

// ---------------------------------------------------------------------------
// Which side a message came from
// ---------------------------------------------------------------------------

test('a message keeps the side it was written from after its writer leaves the employer', async () => {
  const employer = await freshEmployer();
  const member = await joinOrganisation(`writes-then-leaves-${n}@a.trust.example.test`, employer.org, 'member');
  const listing = await makeLiveListing(employer.user, employer.org);
  const student = await makeStudent('writes-back@a.trust.example.test', id.collegeA);
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing });
  const thread = await threadOf('application_id', application);
  const write = (who) => rows(who, "insert into public.messages (thread_id, body) values ($1, 'A message.')", [thread]);
  for (const who of [member, student, id.staffA, id.admin]) await write(who);
  const sides = async (reader) => Object.fromEntries(
    (await rows(reader, 'select user_id, side from public.thread_participants($1)', [thread])).map((r) => [r.user_id, r.side]));
  const expected = { [member]: 'employer', [student]: 'student', [id.staffA]: 'college', [id.admin]: 'tplacement' };
  assert.deepEqual(await sides(student), expected);

  await rpc(member, 'leave_organisation', { p_organisation_id: employer.org });
  assert.deepEqual(await sides(student), expected);
  // Even once the former member has set up as a student themselves.
  await rpc(member, 'complete_student_onboarding', {
    p_full_name: 'Former Member', p_date_of_birth: '2009-05-01', p_college_id: id.collegeA,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });
  assert.deepEqual(await sides(id.staffA), expected);
  // Nobody can write the side themselves.
  await assert.rejects(
    rows(student, "insert into public.messages (thread_id, body, sender_side) values ($1, 'x', 'college')", [thread]),
    /permission denied/);
});
