// The name beside a message is one its writer had while on the side they wrote for
// (confirmation round of #6). thread_participants() names everyone who has written on a
// thread, and the app shows that name beside their messages and in the inbox. Someone who has
// left the employer or the college they wrote for, or is no longer a T-Placement admin, can
// change their name as they like: the thread keeps the name they had when they left. While
// they are still on that side a new name shows, as before (and a member of an organisation on
// hold cannot change it at all: 20261204102100).

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, rpc, ownerRows, refused, overlap, forgetLimits,
  makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeVerifiedEmployer, joinOrganisation,
  makeLiveListing, placeStudent, threadOf, setOrganisationStatus,
} from './helpers.mjs';

const id = {};

const write = (user, thread, body) =>
  rows(user, 'insert into public.messages (thread_id, body) values ($1, $2)', [thread, body]);
// A person changing their own name, as the account page does.
const rename = (user, name) => count(user, 'update public.profiles set full_name = $2 where id = $1', [user, name]);
// A name set up for a test, with no one signed in.
const setName = (user, name) => ownerRows('update public.profiles set full_name = $2 where id = $1', [user, name]);
// How the reader is told this person is named on the thread: [name, side], or undefined.
const named = async (reader, thread, person) => {
  const found = (await rows(reader, 'select user_id, full_name, side from public.thread_participants($1)', [thread]))
    .find((p) => p.user_id === person);
  return found && [found.full_name, found.side];
};
const NEW_NAME = 'Sam - text me on 07700 900999, not your tutor';

// A verified employer with a live listing, a student placed with it (approved by the college)
// and another student who has applied, with both threads.
async function employerWithStudents(label, { colleague = true, college = id.college } = {}) {
  await forgetLimits();
  const { user: boss, org } = await makeVerifiedEmployer(`boss@${label}.example.test`, `${label} Ltd`, id.admin);
  const memberEmail = `member@${label}.example.test`;
  const member = colleague ? await joinOrganisation(memberEmail, org, 'member') : null;
  const listing = await makeLiveListing(boss, org, { places: 3 });
  const placed = await makeStudent(`placed-${label}@${college.domain}`, college.org);
  const { placement } = await placeStudent(placed, boss, listing);
  await rpc(college.approver, 'decide_placement', { p_placement_id: placement, p_approve: true });
  const applicant = await makeStudent(`applicant-${label}@${college.domain}`, college.org);
  const application = await rpc(applicant, 'apply_to_listing', { p_listing_id: listing });
  return {
    boss, org, member, memberEmail, placed, applicant,
    placementThread: await threadOf('placement_id', placement),
    applicationThread: await threadOf('application_id', application),
  };
}

before(async () => {
  id.admin = await makeAdmin('names-admin@example.test');
  const college = await makeCollege('Names College', 'names-college.example.test', 'admin@names-college.example.test');
  id.college = { org: college.org, domain: 'names-college.example.test', approver: college.staff };
  id.tutor = await makeCollegeStaff('tutor@names-college.example.test', college.org);
  await setName(id.tutor, 'Jo Tutor');
});

test('a member who wrote to two students leaves a suspended employer and changes their name: the students still read the name they wrote under', async () => {
  const s = await employerWithStudents('names-suspended');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.applicationThread, 'Thanks for applying. We will be in touch.');
  await write(s.member, s.placementThread, 'Welcome to your first week.');
  await setOrganisationStatus(id.admin, s.org, 'suspended', 'A concern is being looked into.');

  // While a member, the name is held (20261204102100).
  await assert.rejects(rename(s.member, NEW_NAME), refused('P0001', /cannot change your name while your organisation is not verified/));
  // A plain member can always leave, and their name is then their own business.
  await rpc(s.member, 'leave_organisation', { p_organisation_id: s.org });
  assert.equal(await rename(s.member, NEW_NAME), 1);

  for (const [who, reader, thread] of [
    ['the applicant', s.applicant, s.applicationThread],
    ['the placed student', s.placed, s.placementThread],
    ['college staff', id.tutor, s.placementThread],
    ['T-Placement', id.admin, s.placementThread],
  ]) {
    assert.deepEqual(await named(reader, thread, s.member), ['Robin Member', 'employer'], who);
  }
});

test('the only admin of a one-person employer leaves it while suspended and changes their name: the same', async () => {
  const s = await employerWithStudents('names-alone', { colleague: false });
  await setName(s.boss, 'Alex Owner');
  await write(s.boss, s.placementThread, 'See you on Monday at nine.');
  await setOrganisationStatus(id.admin, s.org, 'suspended', 'A concern is being looked into.');
  await rpc(s.boss, 'leave_organisation', { p_organisation_id: s.org }); // nobody else is in it
  assert.equal(await rename(s.boss, 'Sam, text me on 07700 900999 tonight'), 1);
  assert.deepEqual(await named(s.placed, s.placementThread, s.boss), ['Alex Owner', 'employer']);
});

test('a member of staff who leaves a suspended college and changes their name: the same', async () => {
  const other = await makeCollege('Second Names College', 'second-names.example.test', 'admin@second-names.example.test');
  const college = { org: other.org, domain: 'second-names.example.test', approver: other.staff };
  const tutor = await makeCollegeStaff('tutor@second-names.example.test', other.org);
  await setName(tutor, 'Chris Tutor');
  const s = await employerWithStudents('names-college-left', { colleague: false, college });
  await write(tutor, s.placementThread, 'I will visit in week two.');
  await setOrganisationStatus(id.admin, other.org, 'suspended', 'A concern is being looked into.');
  await assert.rejects(rename(tutor, NEW_NAME), refused('P0001', /cannot change your name/));
  await rpc(tutor, 'leave_organisation', { p_organisation_id: other.org });
  assert.equal(await rename(tutor, 'Sam, text your tutor on 07700 900999'), 1);
  assert.deepEqual(await named(s.placed, s.placementThread, tutor), ['Chris Tutor', 'college']);
  assert.deepEqual(await named(s.boss, s.placementThread, tutor), ['Chris Tutor', 'college']);
});

test('leaving an employer in good standing works the same way', async () => {
  const s = await employerWithStudents('names-left-verified');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.placementThread, 'Your badge is at reception.');
  await rpc(s.member, 'leave_organisation', { p_organisation_id: s.org });
  assert.equal(await rename(s.member, NEW_NAME), 1);
  for (const [who, reader] of [['the student', s.placed], ['a former colleague', s.boss], ['college staff', id.tutor], ['T-Placement', id.admin]]) {
    assert.deepEqual(await named(reader, s.placementThread, s.member), ['Robin Member', 'employer'], who);
  }
});

test('someone who left keeps the name they had when they left, which follows changes made while still a member', async () => {
  const s = await employerWithStudents('names-renamed-then-left');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.placementThread, 'Welcome.');
  // A change of name while still a member of an employer in good standing shows at once.
  assert.equal(await rename(s.member, 'Robin Married'), 1);
  assert.deepEqual(await named(s.placed, s.placementThread, s.member), ['Robin Married', 'employer']);
  await rpc(s.member, 'leave_organisation', { p_organisation_id: s.org });
  assert.equal(await rename(s.member, NEW_NAME), 1);
  assert.deepEqual(await named(s.placed, s.placementThread, s.member), ['Robin Married', 'employer']);
});

test('someone who is no longer a T-Placement admin keeps the name they had as one', async () => {
  const s = await employerWithStudents('names-former-admin', { colleague: false });
  const former = await makeAdmin('names-former-admin@example.test');
  await setName(former, 'Pat Admin');
  await write(former, s.placementThread, 'T-Placement here if you need us.');
  await ownerRows('update public.profiles set role = null where id = $1', [former]); // T-Placement takes the role away
  assert.equal(await rename(former, NEW_NAME), 1);
  assert.deepEqual(await named(s.placed, s.placementThread, former), ['Pat Admin', 'tplacement']);
});

test('a name changed while away does not reach the thread when they come back to the organisation on hold', async () => {
  const s = await employerWithStudents('names-rejoin');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.placementThread, 'Welcome.');
  await setOrganisationStatus(id.admin, s.org, 'suspended', 'A concern is being looked into.');
  await rpc(s.member, 'leave_organisation', { p_organisation_id: s.org });
  assert.equal(await rename(s.member, NEW_NAME), 1);

  // Only T-Placement can invite anyone into an organisation on hold.
  const invitation = await rpc(id.admin, 'invite_to_organisation', {
    p_organisation_id: s.org, p_email: s.memberEmail, p_user_role: 'employer',
  });
  const [{ token }] = await ownerRows('select token from public.invitations where id = $1', [invitation]);
  await rpc(s.member, 'accept_invitation', { p_token: token });

  assert.deepEqual(await named(s.placed, s.placementThread, s.member), ['Robin Member', 'employer']);
  await assert.rejects(rename(s.member, 'Robin Member Again'), refused('P0001', /cannot change your name/));
});

test('while still on their side, a new name shows as before: the student, a colleague, college staff and T-Placement', async () => {
  const s = await employerWithStudents('names-current');
  const admin = await makeAdmin('names-current-admin@example.test');
  const tutor = await makeCollegeStaff('current-tutor@names-college.example.test', id.college.org);
  for (const person of [s.placed, s.member, tutor, admin]) await write(person, s.placementThread, 'Hello.');

  assert.equal(await rename(s.placed, 'Sky Student'), 1);
  assert.equal(await rename(s.member, 'Robin New'), 1);
  assert.equal(await rename(tutor, 'Jo New'), 1);
  assert.equal(await rename(admin, 'Pat New'), 1);

  const expected = [[s.placed, ['Sky Student', 'student']], [s.member, ['Robin New', 'employer']],
    [tutor, ['Jo New', 'college']], [admin, ['Pat New', 'tplacement']]];
  for (const reader of [s.boss, s.placed, tutor, admin]) {
    for (const [person, name] of expected) assert.deepEqual(await named(reader, s.placementThread, person), name);
  }
  // The student's new name also shows on the thread of another employer they applied to.
  const elsewhere = await employerWithStudents('names-current-2', { colleague: false });
  const application = await rpc(s.placed, 'apply_to_listing', {
    p_listing_id: (await ownerRows('select id from public.listings where employer_id = $1', [elsewhere.org]))[0].id,
  });
  const thread = await threadOf('application_id', application);
  await write(s.placed, thread, 'Hello, I would like to apply.');
  assert.equal(await rename(s.placed, 'Sky Student-Smith'), 1);
  assert.deepEqual(await named(elsewhere.boss, thread, s.placed), ['Sky Student-Smith', 'student']);
  assert.deepEqual(await named(s.boss, s.placementThread, s.placed), ['Sky Student-Smith', 'student']);
});

test('a change of name and a message at the same moment: the thread ends with the new name, in either order', async () => {
  const s = await employerWithStudents('names-overlap');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.placementThread, 'First.');

  const renameTo = (name) => ({ user: s.member, text: 'update public.profiles set full_name = $2 where id = $1', params: [s.member, name] });
  const message = (body) => ({ user: s.member, text: 'insert into public.messages (thread_id, body) values ($1, $2)', params: [s.placementThread, body] });

  const second = await overlap(renameTo('Robin Before'), message('Second.'));
  assert.equal(second.error, undefined);
  assert.deepEqual(await named(s.placed, s.placementThread, s.member), ['Robin Before', 'employer']);

  const third = await overlap(message('Third.'), renameTo('Robin After'));
  assert.equal(third.error, undefined);
  assert.deepEqual(await named(s.placed, s.placementThread, s.member), ['Robin After', 'employer']);
});

test('the names kept for threads are for the database only: nobody signed in reads or writes them', async () => {
  const s = await employerWithStudents('names-closed-table', { colleague: false });
  await write(s.boss, s.placementThread, 'Hello.');
  for (const [who, user] of [['signed out', null], ['the student', s.placed], ['the employer', s.boss], ['T-Placement', id.admin]]) {
    for (const sql of [
      'select * from public.thread_writers',
      "update public.thread_writers set full_name = 'Someone Else'",
      'delete from public.thread_writers',
    ]) {
      await assert.rejects(rows(user, sql), refused('42501', /permission denied/), `${who}: ${sql}`);
    }
    await assert.rejects(
      rows(user, 'insert into public.thread_writers (thread_id, user_id, full_name) values ($1, $2, $3)', [s.placementThread, s.placed, 'Made Up']),
      refused('42501', /permission denied/), `${who}: insert`);
  }
  const [{ n }] = await ownerRows('select count(*)::int as n from public.thread_writers where thread_id = $1', [s.placementThread]);
  assert.equal(n, 1);
});

test('a deleted account takes the names kept for it with it', async () => {
  const s = await employerWithStudents('names-deleted');
  await setName(s.member, 'Robin Member');
  await write(s.member, s.placementThread, 'Hello.');
  await ownerRows('delete from auth.users where id = $1', [s.member]);
  assert.deepEqual(await ownerRows('select 1 from public.thread_writers where user_id = $1', [s.member]), []);
  assert.equal(await named(s.placed, s.placementThread, s.member), undefined);
});
