// What someone learns from being refused.
//   * Someone who cannot see a thing gets the same answer whether it exists or not: from every
//     function that takes an id, and from every table they may write to.
//   * A function called with a choice left out refuses in plain words, says nothing about the
//     row, and changes nothing.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BUCKET, rows, ownerRows, rpc, createUser, makeAdmin, makeCollege, makeStudent, makeEmployer, makeVerifiedEmployer,
  joinOrganisation, uploadDocument, setOrganisationStatus, makeListing, makeLiveListing, placeStudent, threadOf,
  forgetLimits, todayIso,
} from './helpers.mjs';

const id = {};

// What a refusal looked like, or what came back.
const answer = async (promise) => {
  try {
    return { value: await promise };
  } catch (error) {
    return { code: error.code, message: error.message, detail: error.detail };
  }
};

// For assert.rejects: refused with this code and exactly these words, and nothing about the row.
const plainly = (message, code = 'P0001') => (error) => {
  assert.equal(error.code, code, `wrong error code for: ${error.message}`);
  assert.equal(error.message, message);
  assert.equal(error.detail, undefined, `the refusal carries the row: ${error.detail}`);
  return true;
};

const resubmit = (user, org) => rpc(user, 'resubmit_organisation', { p_organisation_id: org });
const statusOf = async (org) => (await ownerRows('select status from public.organisations where id = $1', [org]))[0].status;

before(async () => {
  id.admin = await makeAdmin('answer-admin@example.test');
  const college = await makeCollege('Answer College', 'answer.example.test', 'tutor@answer.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  const elsewhere = await makeCollege('Answer Other College', 'answer-other.example.test', 'tutor@answer-other.example.test');
  id.otherTutor = elsewhere.staff;
  id.student = await makeStudent('student@answer.example.test', id.college);
  id.secondStudent = await makeStudent('second@answer.example.test', id.college);
  id.thirdStudent = await makeStudent('third@answer.example.test', id.college);
  id.pendingStudent = await makeStudent('pending-student@answer-home.example.test', id.college);
  id.otherStudent = await makeStudent('student@answer-other.example.test', elsewhere.org);

  const employer = await makeVerifiedEmployer('boss@answer-employer.example.test', 'Answer Employer Ltd', id.admin);
  id.boss = employer.user;
  id.employer = employer.org;
  id.colleague = await joinOrganisation('colleague@answer-employer.example.test', id.employer, 'member');
  const outsider = await makeVerifiedEmployer('boss@answer-outsider.example.test', 'Answer Outsider Ltd', id.admin);
  id.outsider = outsider.user;
  id.outsiderOrg = outsider.org;
  id.nobody = await createUser('nobody@answer.example.test', 'No Role');

  const rejected = await makeEmployer('boss@answer-rejected.example.test', 'Answer Rejected Ltd');
  await setOrganisationStatus(id.admin, rejected.org, 'rejected', 'The company number does not match the name.');
  id.rejected = rejected.org;
  id.rejectedBoss = rejected.user;
  const pending = await makeEmployer('boss@answer-pending.example.test', 'Answer Pending Ltd');
  id.pending = pending.org;
  id.document = (await uploadDocument(pending.user, pending.org, 'risk_assessment')).id;

  // A placement in progress with a day of hours logged, one waiting for the college, an
  // application nobody has answered yet and a draft listing.
  id.listing = await makeLiveListing(id.boss, id.employer, { places: 3 });
  id.draft = await makeListing(id.boss, id.employer);
  const placed = await placeStudent(id.student, id.boss, id.listing);
  id.placement = placed.placement;
  await rpc(id.tutor, 'decide_placement', { p_placement_id: id.placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: id.placement, p_status: 'in_progress' });
  id.hours = await rpc(id.student, 'log_hours', { p_placement_id: id.placement, p_work_date: todayIso(), p_hours: 7 });
  id.waiting = (await placeStudent(id.thirdStudent, id.boss, id.listing)).placement;
  id.application = await rpc(id.secondStudent, 'apply_to_listing', { p_listing_id: id.listing });
  id.thread = await threadOf('placement_id', id.placement);
  id.invitation = await rpc(id.boss, 'invite_to_organisation', {
    p_organisation_id: id.employer, p_email: 'invited@answer.example.test', p_user_role: 'employer',
  });
  [{ id: id.report }] = await rows(id.student,
    "insert into public.reports (placement_id, category, body) values ($1, 'other', 'A question about my placement.') returning id",
    [id.placement]);
});

beforeEach(forgetLimits);

// ---------------------------------------------------------------------------
// Resubmitting an organisation
// ---------------------------------------------------------------------------

test('only people in an organisation learn from resubmitting it that it exists', async () => {
  const notFound = plainly('Organisation not found.');
  const outsiders = {
    'an employer elsewhere': id.outsider, 'an account with no role': id.nobody,
    'a student': id.student, 'college staff': id.tutor,
  };
  for (const [who, user] of Object.entries(outsiders)) {
    for (const [what, org] of Object.entries({ rejected: id.rejected, pending: id.pending, verified: id.employer, 'made up': randomUUID() })) {
      await assert.rejects(resubmit(user, org), notFound, `${who}, ${what}`);
    }
  }
  // Someone in it is told why not; so is a T-Placement admin, who can read every organisation.
  const member = await joinOrganisation('member@answer-rejected.example.test', id.rejected, 'member');
  await assert.rejects(resubmit(member, id.rejected), plainly('Only organisation admins can do that.', '42501'));
  await assert.rejects(resubmit(id.admin, id.rejected), plainly('Only organisation admins can do that.', '42501'));
  await assert.rejects(resubmit(id.admin, randomUUID()), notFound);
  await assert.rejects(resubmit(id.rejectedBoss, null), notFound);
  assert.equal(await statusOf(id.rejected), 'rejected');

  await resubmit(id.rejectedBoss, id.rejected);
  assert.equal(await statusOf(id.rejected), 'pending');
});

// ---------------------------------------------------------------------------
// Every way in, as someone who cannot see the thing
// ---------------------------------------------------------------------------

test('someone who cannot see a thing gets the same answer whether it exists or not', async () => {
  const [{ token }] = await ownerRows('select token from public.invitations where id = $1', [id.invitation]);
  void token; // an invitation's link is its own secret: see the note at the end of this test
  const insert = (table, values) => (u) => {
    const columns = Object.keys(values);
    return rows(u, `insert into ${table} (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(values));
  };
  // [what, the real id, how it is used]
  const ways = [
    ['resubmit_organisation', id.pending, (u, x) => resubmit(u, x)],
    ['leave_organisation', id.employer, (u, x) => rpc(u, 'leave_organisation', { p_organisation_id: x })],
    ['invite_to_organisation', id.employer, (u, x) => rpc(u, 'invite_to_organisation', { p_organisation_id: x, p_email: 'someone@answer.example.test', p_user_role: 'employer' })],
    ['cancel_invitation', id.invitation, (u, x) => rpc(u, 'cancel_invitation', { p_invitation_id: x })],
    ['set_membership_role', id.employer, (u, x) => rpc(u, 'set_membership_role', { p_organisation_id: x, p_user_id: id.colleague, p_role: 'admin' })],
    ['organisation_members', id.employer, (u, x) => rows(u, 'select * from public.organisation_members($1)', [x])],
    ['college_settings', id.college, (u, x) => rows(u, 'select * from public.college_settings($1)', [x])],
    ['set_listing_status', id.draft, (u, x) => rpc(u, 'set_listing_status', { p_listing_id: x, p_status: 'live' })],
    ['apply_to_listing', id.draft, (u, x) => rpc(u, 'apply_to_listing', { p_listing_id: x })],
    ['set_application_status', id.application, (u, x) => rpc(u, 'set_application_status', { p_application_id: x, p_status: 'rejected', p_reason: 'Not this time.' })],
    ['withdraw_application', id.application, (u, x) => rpc(u, 'withdraw_application', { p_application_id: x })],
    ['accept_offer', id.application, (u, x) => rpc(u, 'accept_offer', { p_application_id: x })],
    ['decide_placement', id.waiting, (u, x) => rpc(u, 'decide_placement', { p_placement_id: x, p_approve: false, p_reason: 'Not suitable.' })],
    ['set_placement_status', id.placement, (u, x) => rpc(u, 'set_placement_status', { p_placement_id: x, p_status: 'paused', p_reason: 'A break.' })],
    ['log_hours', id.placement, (u, x) => rpc(u, 'log_hours', { p_placement_id: x, p_work_date: todayIso(), p_hours: 7 })],
    ['review_hours', id.hours, (u, x) => rpc(u, 'review_hours', { p_hours_log_id: x, p_confirm: false, p_note: 'Check the day.' })],
    ['set_student_college_link', id.pendingStudent, (u, x) => rpc(u, 'set_student_college_link', { p_student_id: x, p_status: 'rejected' })],
    ['thread_participants', id.thread, (u, x) => rows(u, 'select * from public.thread_participants($1)', [x])],
    ['admin_check_document', id.document, (u, x) => rpc(u, 'admin_check_document', { p_document_id: x })],
    ['admin_set_organisation_status', id.pending, (u, x) => rpc(u, 'admin_set_organisation_status', { p_organisation_id: x, p_status: 'suspended', p_note: 'Checking.' })],
    ['admin_verify_employer', id.pending, (u, x) => rpc(u, 'admin_verify_employer', { p_organisation_id: x, p_organisation_version: '2026-01-01', p_employer_version: '2026-01-01' })],
    ['admin_set_report_status', id.report, (u, x) => rpc(u, 'admin_set_report_status', { p_report_id: x, p_status: 'closed' })],
    ['a message in a conversation', id.thread, (u, x) => insert('public.messages', { thread_id: x, body: 'Hello.' })(u)],
    ['a concern about a placement', id.placement, (u, x) => insert('public.reports', { placement_id: x, category: 'other', body: 'Something.' })(u)],
    // (A live listing is there for anyone signed in to see and report; a draft is not.)
    ['a concern about a listing', id.draft, (u, x) => insert('public.reports', { listing_id: x, category: 'other', body: 'Something.' })(u)],
    ['a listing for an employer', id.employer, (u, x) => insert('public.listings', { employer_id: x, title: 'A listing', description: 'A description.' })(u)],
    ['a document for an organisation', id.employer, (u, x) => insert('public.documents', { organisation_id: x, kind: 'insurance', storage_path: `${x}/${randomUUID()}.pdf`, file_name: 'insurance.pdf' })(u)],
    ['a file in an organisation\'s folder', id.employer, (u, x) => rows(u, 'insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [BUCKET, `${x}/${randomUUID()}.pdf`, u])],
  ];
  const outsiders = {
    'an employer elsewhere': id.outsider, 'an account with no role': id.nobody,
    'a student at another college': id.otherStudent, 'staff at another college': id.otherTutor,
  };
  const differences = [];
  for (const [who, user] of Object.entries(outsiders)) {
    for (const [what, real, use] of ways) {
      const told = await answer(use(user, real));
      const madeUp = await answer(use(user, randomUUID()));
      if (JSON.stringify(told) !== JSON.stringify(madeUp) || told.detail !== undefined) {
        differences.push({ what, who, real: told, madeUp });
      }
    }
  }
  assert.deepEqual(differences, []);

  // Someone who can see a placement names a person in a concern about it: someone who is not
  // involved and someone who does not exist get the same answer.
  const naming = (person) => answer(insert('public.reports', {
    placement_id: id.placement, about_user_id: person, category: 'conduct', body: 'About someone.',
  })(id.student));
  assert.deepEqual(await naming(id.outsider), await naming(randomUUID()));

  // Kept on purpose: an invitation's token is the secret in its link, so whoever holds a real
  // one already knows the invitation exists, and is told when it was meant for another address.
});

// ---------------------------------------------------------------------------
// A choice left out
// ---------------------------------------------------------------------------

test('a function called with a choice left out refuses in plain words and changes nothing', async () => {
  const snapshot = () => ownerRows(
    `select
       (select status from public.placements where id = $1) as placement,
       (select status_reason from public.placements where id = $1) as placement_reason,
       (select status from public.placements where id = $2) as waiting,
       (select status_reason from public.placements where id = $2) as waiting_reason,
       (select status from public.applications where id = $3) as application,
       (select status_reason from public.applications where id = $3) as application_reason,
       (select college_link_status from public.students where profile_id = $4) as link,
       (select status from public.listings where id = $5) as draft,
       (select role from public.memberships where organisation_id = $6 and user_id = $7) as role,
       (select status from public.organisations where id = $8) as outsider,
       (select status from public.reports where id = $9) as report,
       (select status from public.hours_logs where id = $10) as hours,
       (select review_note from public.hours_logs where id = $10) as hours_note,
       (select count(*)::int from public.hours_logs where placement_id = $1) as days,
       (select count(*)::int from public.invitations where organisation_id = $6) as invitations`,
    [id.placement, id.waiting, id.application, id.pendingStudent, id.draft, id.employer, id.colleague,
      id.outsiderOrg, id.report, id.hours]);
  const before = await snapshot();
  const cases = [
    [id.tutor, 'decide_placement', { p_placement_id: id.waiting, p_approve: null }, 'Choose whether to approve the placement.'],
    [id.boss, 'review_hours', { p_hours_log_id: id.hours, p_confirm: null }, 'Choose whether to confirm the hours or ask the student to check them.'],
    [id.boss, 'set_application_status', { p_application_id: id.application, p_status: null }, 'Choose a status.'],
    [id.tutor, 'set_student_college_link', { p_student_id: id.pendingStudent, p_status: null }, 'Choose confirmed or rejected.'],
    [id.boss, 'set_placement_status', { p_placement_id: id.placement, p_status: null }, 'Choose a status.'],
    [id.boss, 'set_listing_status', { p_listing_id: id.draft, p_status: null }, 'Choose a status.'],
    [id.boss, 'set_membership_role', { p_organisation_id: id.employer, p_user_id: id.colleague, p_role: null }, 'Choose a role.'],
    [id.boss, 'invite_to_organisation', { p_organisation_id: id.employer, p_email: 'left-out@answer.example.test', p_user_role: null }, 'Choose a role for the person you are inviting.'],
    [id.admin, 'admin_set_organisation_status', { p_organisation_id: id.outsiderOrg, p_status: null, p_note: 'Checking.' }, 'Choose a status.'],
    [id.admin, 'admin_set_report_status', { p_report_id: id.report, p_status: null }, 'Choose a status.'],
    [id.student, 'log_hours', { p_placement_id: id.placement, p_work_date: null, p_hours: 7 }, 'Give the date and the number of hours.'],
    [id.student, 'log_hours', { p_placement_id: id.placement, p_work_date: todayIso(), p_hours: null }, 'Give the date and the number of hours.'],
  ];
  for (const [user, fn, args, message] of cases) {
    await assert.rejects(rpc(user, fn, args), plainly(message), `${fn}(${Object.keys(args).find((k) => args[k] === null)} => null)`);
  }
  assert.deepEqual(await snapshot(), before);
});
