// What a student account opens. A student applies, logs a placement and writes to an employer
// only while their college has confirmed them; naming an employer in a placement they arranged
// themselves shows them nothing of that employer until the college has approved it; one
// placement for a set of dates, even when two requests arrive together; and the college that
// oversees a placement cannot be swapped under it.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, ownerRows, rpc, call, overlap, refused, daysFromToday,
  createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer,
  joinOrganisation, makeLiveListing, setOrganisationStatus, threadOf,
} from './helpers.mjs';

const id = {};
let n = 0;

const CONFIRM_FIRST = refused('P0001', /^Your college needs to confirm you first\.$/);
const NOT_NOW = refused('P0001', /^This employer cannot take a placement at the moment\.$/);
const ALREADY_PLACED = /^You already have a placement for these dates\.$/;

// A student whose address is at the college's domain is confirmed straight away; any other
// address waits for the college's staff.
const confirmedStudent = (college = id.college, domain = 'accounts.example.test') => {
  n += 1;
  return makeStudent(`student-${n}@${domain}`, college);
};
const pendingStudent = (college = id.college) => {
  n += 1;
  return makeStudent(`student-${n}@elsewhere.example.test`, college);
};
const onboard = (student, college) => rpc(student, 'complete_student_onboarding', {
  p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: college,
  p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
});
const selfFoundArgs = (extra = {}) => ({
  p_role_title: 'Garage assistant', p_start_date: daysFromToday(10), p_end_date: daysFromToday(60),
  ...(extra.p_employer_id ? {} : { p_employer_name: 'Corner Garage', p_employer_email: 'garage@example.test' }),
  ...extra,
});
const selfFound = (student, extra) => rpc(student, 'log_self_found_placement', selfFoundArgs(extra));
const write = (who, thread, body = 'A message.') =>
  rows(who, 'insert into public.messages (thread_id, body) values ($1, $2) returning id', [thread, body]);
const namesSeen = async (who, people) =>
  (await rows(who, 'select id from public.profiles where id = any($1)', [people])).length;
const told = async (people, kind) =>
  (await ownerRows('select count(*)::int as n from public.notifications where user_id = any($1) and kind = $2', [people, kind]))[0].n;
const placementsOf = async (student) =>
  (await ownerRows("select status from public.placements where student_id = $1 and status not in ('cancelled', 'rejected')", [student])).length;
// A listing of the main employer with its own dates, and an offer on it for the student.
async function offer(student, overrides = {}) {
  const listing = await makeLiveListing(id.boss, id.employer, { places: 3, ...overrides });
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing });
  await rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'offered' });
  return { listing, application };
}

before(async () => {
  id.admin = await makeAdmin('accounts-admin@example.test');
  const college = await makeCollege('Accounts College', 'accounts.example.test', 'tutor@accounts.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.secondTutor = await makeCollegeStaff('second-tutor@accounts.example.test', college.org);
  const other = await makeCollege('Other Accounts College', 'other-accounts.example.test', 'tutor@other-accounts.example.test');
  id.otherCollege = other.org;
  id.otherTutor = other.staff;

  const employer = await makeVerifiedEmployer('accounts-boss@example.test', 'Accounts Engineering Ltd', id.admin);
  id.boss = employer.user;
  id.employer = employer.org;
  id.member = await joinOrganisation('accounts-member@example.test', employer.org);
  id.staff = [id.boss, id.member];
  id.listing = await makeLiveListing(employer.user, employer.org, { places: 20 });
});

// ---------------------------------------------------------------------------
// Naming an employer in a placement the student arranged
// ---------------------------------------------------------------------------

test('a student can only name an employer that is verified and insured, and gets one answer otherwise', async () => {
  const student = await confirmedStudent();
  const waiting = await makeEmployer('accounts-waiting@example.test', 'Accounts Waiting Ltd');
  const suspended = await makeVerifiedEmployer('accounts-suspended@example.test', 'Accounts Suspended Ltd', id.admin);
  await setOrganisationStatus(id.admin, suspended.org, 'suspended', 'A concern is being looked into.');
  const uninsured = await makeVerifiedEmployer('accounts-uninsured@example.test', 'Accounts Uninsured Ltd', id.admin);
  await ownerRows("update public.documents set expires_on = current_date - 1 where organisation_id = $1 and kind = 'insurance'", [uninsured.org]);

  for (const employer of [waiting.org, suspended.org, uninsured.org, id.college, randomUUID()]) {
    await assert.rejects(selfFound(student, { p_employer_id: employer }), NOT_NOW);
  }
  assert.equal(await placementsOf(student), 0);
  assert.equal(await told([waiting.user, suspended.user, uninsured.user], 'self_found_placement_logged'), 0);
});

test('naming an employer shows the student nothing of it until the college approves', async () => {
  const student = await confirmedStudent();
  const placement = await selfFound(student, { p_employer_id: id.employer });
  const thread = await threadOf('placement_id', placement);

  // The employer is told, sees the placement and sees who the student is.
  assert.equal(await told(id.staff, 'self_found_placement_logged'), 2);
  assert.equal((await rows(id.member, 'select id from public.placements where id = $1', [placement])).length, 1);
  assert.equal(await namesSeen(id.member, [student]), 1);

  // The student does not see its people and cannot write to them.
  assert.equal(await namesSeen(student, id.staff), 0);
  const before = await told(id.staff, 'message_received');
  await assert.rejects(write(student, thread, 'Hello, can I start on Monday?'),
    refused('P0001', /^You can write here once your college has approved this placement\.$/));
  assert.equal(await told(id.staff, 'message_received'), before);
  // The college and the employer can talk about it meanwhile.
  await write(id.tutor, thread, 'Is this placement agreed with you?');
  await write(id.member, thread, 'Yes, we have agreed it.');

  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  assert.equal(await namesSeen(student, id.staff), 2);
  await write(student, thread, 'Thank you. See you on Monday.');
});

test('a placement the college refused, or the student cancelled, opens nothing either', async () => {
  const refusedStudent = await confirmedStudent();
  const refusedPlacement = await selfFound(refusedStudent, { p_employer_id: id.employer });
  await rpc(id.tutor, 'decide_placement', { p_placement_id: refusedPlacement, p_approve: false, p_reason: 'The employer did not agree to this.' });
  assert.equal(await namesSeen(refusedStudent, id.staff), 0);

  const cancelling = await confirmedStudent();
  const cancelled = await selfFound(cancelling, { p_employer_id: id.employer });
  await rpc(cancelling, 'set_placement_status', { p_placement_id: cancelled, p_status: 'cancelled' });
  assert.equal(await namesSeen(cancelling, id.staff), 0);
});

test('a student cannot read an employer that has been suspended by naming it', async () => {
  const employer = await makeVerifiedEmployer('accounts-named@example.test', 'Accounts Named Ltd', id.admin);
  const waiting = await confirmedStudent();
  const approved = await confirmedStudent();
  await selfFound(waiting, { p_employer_id: employer.org });
  const placement = await selfFound(approved, { p_employer_id: employer.org });
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'A concern is being looked into.');

  const seen = (who) => rows(who, 'select id from public.organisations where id = $1', [employer.org]);
  assert.equal((await seen(waiting)).length, 0, 'a student whose placement nobody has approved reads the suspended employer');
  // A student the college has placed there still sees who the placement is with.
  assert.equal((await seen(approved)).length, 1);
});

// ---------------------------------------------------------------------------
// No college watching
// ---------------------------------------------------------------------------

test('a student no college has confirmed cannot apply or log a placement', async () => {
  const pending = await pendingStudent();
  await assert.rejects(rpc(pending, 'apply_to_listing', { p_listing_id: id.listing }), CONFIRM_FIRST);
  await assert.rejects(selfFound(pending), CONFIRM_FIRST);
  await assert.rejects(selfFound(pending, { p_employer_id: id.employer }), CONFIRM_FIRST);

  const turnedAway = await pendingStudent();
  await rpc(id.tutor, 'set_student_college_link', { p_student_id: turnedAway, p_status: 'rejected' });
  await assert.rejects(rpc(turnedAway, 'apply_to_listing', { p_listing_id: id.listing }), CONFIRM_FIRST);
  await assert.rejects(selfFound(turnedAway), CONFIRM_FIRST);
  assert.equal((await ownerRows('select 1 from public.applications where student_id = any($1)', [[pending, turnedAway]])).length, 0);

  // Once the college says yes, both work.
  await rpc(id.tutor, 'set_student_college_link', { p_student_id: pending, p_status: 'confirmed' });
  await rpc(pending, 'apply_to_listing', { p_listing_id: id.listing });
  await selfFound(pending);
});

test('a student the college turns away after applying cannot accept an offer, and the conversation stops', async () => {
  const student = await confirmedStudent();
  const { application } = await offer(student);
  const thread = await threadOf('application_id', application);
  await write(student, thread, 'Thank you for the offer.');
  await write(id.member, thread, 'You are welcome.');

  await rpc(id.tutor, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' });
  const ON_HOLD = refused('P0001', /^This conversation is on hold until the student's college has confirmed them\.$/);
  await assert.rejects(rpc(student, 'accept_offer', { p_application_id: application }), CONFIRM_FIRST);
  await assert.rejects(write(student, thread), ON_HOLD);
  await assert.rejects(write(id.member, thread), ON_HOLD);
  await assert.rejects(write(id.boss, thread), ON_HOLD);
  // T-Placement still can, and everyone still reads what was written.
  await write(id.admin, thread, 'A note from T-Placement.');
  assert.equal((await rows(student, 'select id from public.messages where thread_id = $1', [thread])).length, 3);

  await rpc(id.tutor, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  await write(student, thread, 'I am back.');
  await write(id.member, thread, 'Good.');
  assert.ok(await rpc(student, 'accept_offer', { p_application_id: application }));
});

test('a student who moves to another college is on hold there until that college confirms them', async () => {
  const student = await confirmedStudent();
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: id.listing });
  const thread = await threadOf('application_id', application);
  assert.equal(await onboard(student, id.otherCollege), 'pending');
  await assert.rejects(write(student, thread), refused('P0001', /on hold/));
  await assert.rejects(write(id.member, thread), refused('P0001', /on hold/));
  await rpc(id.otherTutor, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  await write(student, thread, 'I have moved college.');
});

// ---------------------------------------------------------------------------
// One placement for a set of dates
// ---------------------------------------------------------------------------

test('two offers accepted at the same moment give one placement', async () => {
  const student = await confirmedStudent();
  const first = await offer(student);
  const second = await offer(student);
  const outcome = await overlap(
    { user: student, ...call('accept_offer', { p_application_id: first.application }) },
    { user: student, ...call('accept_offer', { p_application_id: second.application }) },
  );
  assert.match(outcome.error?.message ?? 'the second accept went through', ALREADY_PLACED);
  assert.equal(await placementsOf(student), 1);
  // The second listing keeps its place and stays open.
  const [left] = await ownerRows('select status from public.applications where id = $1', [second.application]);
  assert.equal(left.status, 'offered');
});

test('nor do two placements logged at the same moment, or one logged while an offer is accepted', async () => {
  const logger = await confirmedStudent();
  const twice = await overlap(
    { user: logger, ...call('log_self_found_placement', selfFoundArgs()) },
    { user: logger, ...call('log_self_found_placement', selfFoundArgs({ p_role_title: 'Second garage assistant' })) },
  );
  assert.match(twice.error?.message ?? 'the second placement was logged', ALREADY_PLACED);
  assert.equal(await placementsOf(logger), 1);

  const student = await confirmedStudent();
  const { application } = await offer(student, { start_date: daysFromToday(10), end_date: daysFromToday(60) });
  const mixed = await overlap(
    { user: student, ...call('log_self_found_placement', selfFoundArgs()) },
    { user: student, ...call('accept_offer', { p_application_id: application }) },
  );
  assert.match(mixed.error?.message ?? 'the offer was accepted as well', ALREADY_PLACED);
  assert.equal(await placementsOf(student), 1);
});

// ---------------------------------------------------------------------------
// The college that oversees a placement
// ---------------------------------------------------------------------------

test('a student with a placement cannot move it to another college', async () => {
  const student = await confirmedStudent();
  const placement = await selfFound(student);
  const MOVING = refused('P0001', /^You cannot change college while you have a placement\. Ask T-Placement to move you\.$/);
  const seenByCollege = async () => (await rows(id.tutor, 'select id from public.placements where id = $1', [placement])).length;

  for (const status of ['awaiting_approval', 'approved', 'in_progress', 'paused']) {
    await ownerRows('update public.placements set status = $2 where id = $1', [placement, status]);
    await assert.rejects(onboard(student, id.otherCollege), MOVING);
    assert.equal(await seenByCollege(), 1);
  }
  // Their other details can still be corrected.
  assert.equal(await onboard(student, id.college), 'confirmed');
  const [still] = await ownerRows('select college_id, college_link_status from public.students where profile_id = $1', [student]);
  assert.deepEqual(still, { college_id: id.college, college_link_status: 'confirmed' });

  // Once the placement is over they can move.
  await ownerRows("update public.placements set status = 'ended_early', status_reason = 'Ended for the test.' where id = $1", [placement]);
  assert.equal(await onboard(student, id.otherCollege), 'pending');
});

test('a move of college and an accepted offer at the same moment do not leave a placement nobody oversees', async () => {
  const student = await confirmedStudent();
  const { application } = await offer(student);
  const outcome = await overlap(
    { user: student, ...call('complete_student_onboarding', {
      p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: id.otherCollege,
      p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
    }) },
    { user: student, ...call('accept_offer', { p_application_id: application }) },
  );
  assert.match(outcome.error?.message ?? 'the offer was accepted', /Your college needs to confirm you first/);
  assert.equal(await placementsOf(student), 0);

  // The other way round: the offer is accepted first, so the move is refused.
  const second = await confirmedStudent();
  const other = await offer(second);
  const reverse = await overlap(
    { user: second, ...call('accept_offer', { p_application_id: other.application }) },
    { user: second, ...call('complete_student_onboarding', {
      p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: id.otherCollege,
      p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
    }) },
  );
  assert.match(reverse.error?.message ?? 'the student moved college', /You cannot change college while you have a placement/);
  const [kept] = await ownerRows('select college_id from public.students where profile_id = $1', [second]);
  assert.equal(kept.college_id, id.college);
});

// ---------------------------------------------------------------------------
// The names of a college's staff
// ---------------------------------------------------------------------------

test("a student reads the names of a college's staff only once that college has confirmed them", async () => {
  const staff = [id.tutor, id.secondTutor];
  const pending = await pendingStudent();
  assert.equal(await namesSeen(pending, staff), 0, 'a student the college has not confirmed reads its staff');
  await rpc(id.tutor, 'set_student_college_link', { p_student_id: pending, p_status: 'rejected' });
  assert.equal(await namesSeen(pending, staff), 0, 'a student the college turned away reads its staff');
  // Claiming the next college shows nothing of it either.
  assert.equal(await onboard(pending, id.otherCollege), 'pending');
  assert.equal(await namesSeen(pending, [id.otherTutor]), 0);

  const confirmed = await confirmedStudent();
  assert.equal(await namesSeen(confirmed, staff), 2);
  // The staff still see a student who is waiting for them, so that they can decide.
  const waiting = await pendingStudent();
  assert.equal(await namesSeen(id.tutor, [waiting]), 1);
});

// ---------------------------------------------------------------------------
// One kind of account
// ---------------------------------------------------------------------------

test('an account cannot become a student and an employer at the same moment', async () => {
  const state = async (user) => (await ownerRows(
    `select p.role,
            (select count(*)::int from public.memberships m where m.user_id = p.id) as memberships,
            (select count(*)::int from public.students s where s.profile_id = p.id) as student_rows
     from public.profiles p where p.id = $1`, [user]))[0];
  const onboarding = (user) => ({ user, ...call('complete_student_onboarding', {
    p_full_name: 'Two Roles', p_date_of_birth: '2009-05-01', p_college_id: id.college,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  }) });
  const founding = (user) => ({ user, ...call('create_employer_organisation', {
    p_name: 'Two Roles Ltd', p_postcode: 'MK42 9AA', p_region: 'east_of_england',
  }) });

  const first = await createUser('two-roles-1@example.test', 'Two Roles');
  const asStudent = await overlap(founding(first), onboarding(first));
  assert.match(asStudent.error?.message ?? 'the account became a student as well', /already set up as employer/);
  assert.deepEqual(await state(first), { role: 'employer', memberships: 1, student_rows: 0 });

  const second = await createUser('two-roles-2@example.test', 'Two Roles');
  const asEmployer = await overlap(onboarding(second), founding(second));
  assert.match(asEmployer.error?.message ?? 'the account became an employer as well', /already set up as student/);
  assert.deepEqual(await state(second), { role: 'student', memberships: 0, student_rows: 1 });
});

test('an account that belongs to an organisation cannot become a student', async () => {
  // A membership with no role on the profile should not happen, but if it does the account
  // still cannot be turned into a student.
  const member = await joinOrganisation('accounts-odd@example.test', id.employer);
  await ownerRows('update public.profiles set role = null where id = $1', [member]);
  await assert.rejects(onboard(member, id.college), refused('P0001', /^You already belong to an organisation\.$/));
});
