// Words written for one side are read by that side only.
//   * What T-Placement writes when it suspends or turns down an organisation is for that
//     organisation. The row itself is read by colleges, by students placed there and, once
//     verified, by everybody.
//   * What a college writes when it decides on a placement, and what a student writes when
//     cancelling one, is between the student and the college. The employer reads the
//     placement.
//   * How a college approves placements and which email domains it trusts is for the
//     college's own staff.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, refused,
  createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer,
  makeLiveListing, joinOrganisation, placeStudent, setOrganisationStatus, verifyEmployer,
} from './helpers.mjs';

const id = {};
const NOTE = 'Suspended while we look into what a named supervisor is said to have done.';
const REFUSAL = 'The journey is too long for this student, who has a health condition we know about.';

// The note as it used to be kept, on the organisation's own row, and where it is kept now.
const noteOnRow = async (user, org) =>
  (await rows(user, 'select status_note from public.organisations where id = $1', [org]))[0]?.status_note ?? null;
const notes = async (user, org) =>
  (await rows(user, 'select note from public.organisation_status_notes where organisation_id = $1', [org])).map((r) => r.note);
const reasonOnRow = async (user, placement) =>
  (await rows(user, 'select status, status_reason from public.placements where id = $1', [placement]))[0];
// What the student's side said at each step, oldest first.
const decisions = (user, placement) =>
  rows(user, 'select status, decided_by, reason from public.placement_decisions where placement_id = $1 order by decided_at, status', [placement]);
const settings = (user, college) => rows(user, 'select * from public.college_settings($1)', [college]);

// A student of the college with an offer accepted on a new listing of an employer's (A's
// unless another is given): a placement waiting for the college.
const waiting = async (email, employer = { user: id.a, org: id.orgA }) => {
  const student = await makeStudent(email, id.college);
  const listing = await makeLiveListing(employer.user, employer.org, { title: `Placement for ${email}` });
  const { placement } = await placeStudent(student, employer.user, listing);
  return { student, placement };
};

before(async () => {
  id.admin = await makeAdmin('oneside-admin@example.test');
  const college = await makeCollege('One Side College', 'oneside.example.test', 'tutor@oneside.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.colleague = await makeCollegeStaff('colleague@oneside.example.test', id.college);
  const other = await makeCollege('Other Side College', 'otherside.example.test', 'tutor@otherside.example.test');
  id.otherCollege = other.org;
  id.otherTutor = other.staff;

  const a = await makeVerifiedEmployer('oneside-a@example.test', 'One Side A Ltd', id.admin);
  id.a = a.user;
  id.orgA = a.org;
  id.memberOfA = await joinOrganisation('oneside-a-member@example.test', id.orgA);
  const b = await makeVerifiedEmployer('oneside-b@example.test', 'One Side B Ltd', id.admin);
  id.b = b.user;
  id.orgB = b.org;

  id.nobody = await createUser('oneside-nobody@example.test', 'No Role');
  id.otherStudent = await makeStudent('other@oneside.example.test', id.college);
});

test('the reason an employer was suspended is read by its members and T-Placement, and nobody else', async () => {
  // A student with an approved placement at the employer, who goes on seeing it when it is
  // suspended.
  const s = await makeVerifiedEmployer('oneside-s@example.test', 'One Side S Ltd', id.admin);
  const member = await joinOrganisation('oneside-s-member@example.test', s.org);
  const { student, placement } = await waiting('placed@oneside.example.test', s);
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await setOrganisationStatus(id.admin, s.org, 'suspended', NOTE);

  const outsiders = { 'the student placed there': student, 'staff at the student\'s college': id.tutor,
    'staff at another college': id.otherTutor, 'another employer': id.b, 'an account with no role': id.nobody };
  for (const [who, user] of Object.entries(outsiders)) {
    assert.equal(await noteOnRow(user, s.org), null, `${who} read the note on the organisation`);
  }
  for (const [who, user] of Object.entries(outsiders)) assert.deepEqual(await notes(user, s.org), [], `${who} read the note`);
  // The student and both colleges still see the employer itself, and that it is suspended.
  for (const user of [student, id.tutor, id.otherTutor]) {
    assert.deepEqual(await rows(user, 'select name, status from public.organisations where id = $1', [s.org]),
      [{ name: 'One Side S Ltd', status: 'suspended' }]);
  }

  for (const user of [s.user, member, id.admin]) assert.deepEqual(await notes(user, s.org), [NOTE]);

  await setOrganisationStatus(id.admin, s.org, 'verified');
  assert.deepEqual(await notes(s.user, s.org), [], 'the note went when the employer was verified again');
});

test('a note given when a college is verified is not shown to everyone', async () => {
  await rpc(id.admin, 'admin_set_organisation_status', {
    p_organisation_id: id.otherCollege, p_status: 'verified', p_note: 'Checked by phone with the principal.',
  });
  for (const user of [id.nobody, id.b, id.otherStudent, id.tutor]) {
    assert.equal(await noteOnRow(user, id.otherCollege), null);
    assert.deepEqual(await notes(user, id.otherCollege), []);
  }
  assert.deepEqual(await notes(id.otherTutor, id.otherCollege), ['Checked by phone with the principal.']);
  assert.deepEqual(await notes(id.admin, id.otherCollege), ['Checked by phone with the principal.']);
});

test('who verified an organisation and who set it up are not read through the API', async () => {
  for (const user of [id.nobody, id.b, id.a, id.admin]) {
    for (const column of ['verified_by', 'created_by']) {
      await assert.rejects(rows(user, `select ${column} from public.organisations where id = $1`, [id.orgA]),
        refused('42501', /permission denied/));
    }
  }
  // Naming the columns still works for everything else; asking for every column does not.
  assert.equal((await rows(id.a,
    `select id, type, name, address_line1, address_line2, town, postcode, region, latitude, longitude, website,
            status, status_note, verified_at, created_at, updated_at
     from public.organisations where id = $1`, [id.orgA])).length, 1);
  await assert.rejects(rows(id.a, 'select * from public.organisations where id = $1', [id.orgA]), refused('42501', /permission denied/));
  // The database still knows.
  const [kept] = await ownerRows('select verified_by, created_by from public.organisations where id = $1', [id.orgA]);
  assert.deepEqual(kept, { verified_by: id.admin, created_by: id.a });
});

test('the note follows the organisation\'s status and is never kept on the organisation itself', async () => {
  const c = await makeEmployer('oneside-c@example.test', 'One Side C Ltd');
  await setOrganisationStatus(id.admin, c.org, 'rejected', '  The insurance is in another name.  ');
  assert.deepEqual(await notes(c.user, c.org), ['The insurance is in another name.']);

  // Sent back for checking: the reason it was turned down is still there to read.
  await rpc(c.user, 'resubmit_organisation', { p_organisation_id: c.org });
  assert.deepEqual(await notes(c.user, c.org), ['The insurance is in another name.']);
  assert.deepEqual(await notes(id.admin, c.org), ['The insurance is in another name.']);

  await verifyEmployer(c.user, c.org, id.admin);
  assert.deepEqual(await notes(c.user, c.org), []);

  await setOrganisationStatus(id.admin, c.org, 'suspended', 'A new reason.');
  await setOrganisationStatus(id.admin, c.org, 'pending', '   ');
  assert.deepEqual(await notes(c.user, c.org), [], 'a blank note is no note');

  const [row] = await ownerRows('select status_note from public.organisations where id = $1', [c.org]);
  assert.equal(row.status_note, null);
  await assert.rejects(ownerRows("update public.organisations set status_note = 'Written the old way' where id = $1", [c.org]),
    refused('23514', /organisations_status_note_kept_elsewhere/));

  // Nobody writes a note directly.
  await assert.rejects(rows(c.user, "insert into public.organisation_status_notes (organisation_id, note) values ($1, 'Mine')", [c.org]),
    refused('42501', /permission denied/));
  await assert.rejects(rows(id.admin, 'delete from public.organisation_status_notes where organisation_id = $1', [c.org]),
    refused('42501', /permission denied/));
});

test('a college\'s reason for refusing a placement is read by the student and the college, not the employer', async () => {
  const { student, placement } = await waiting('refused@oneside.example.test');
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: `  ${REFUSAL} ` });

  for (const user of [id.a, id.memberOfA]) {
    assert.deepEqual(await reasonOnRow(user, placement), { status: 'rejected', status_reason: null }, 'the employer read the college\'s reason');
    assert.deepEqual(await decisions(user, placement), []);
  }
  const decision = [{ status: 'rejected', decided_by: id.tutor, reason: REFUSAL }];
  for (const user of [student, id.tutor, id.colleague, id.admin]) assert.deepEqual(await decisions(user, placement), decision);
  for (const user of [id.otherTutor, id.otherStudent, id.b, id.nobody]) assert.deepEqual(await decisions(user, placement), []);

  // Who decided is no longer kept on the placement at all.
  await assert.rejects(rows(id.a, 'select college_decided_by from public.placements where id = $1', [placement]),
    refused('42703', /college_decided_by/));
  const [row] = await ownerRows('select college_decided_at is not null as decided from public.placements where id = $1', [placement]);
  assert.equal(row.decided, true);

  // And the reason cannot be put back where the employer reads it.
  await assert.rejects(ownerRows("update public.placements set status_reason = 'Written the old way' where id = $1", [placement]),
    refused('23514', /placements_reason_is_for_both_sides/));
  await assert.rejects(rows(student, "update public.placement_decisions set reason = 'Mine' where placement_id = $1", [placement]),
    refused('42501', /permission denied/));
});

test('nor is a note given with an approval, or a student\'s reason for cancelling', async () => {
  const approved = await waiting('approved@oneside.example.test');
  await rpc(id.tutor, 'decide_placement', { p_placement_id: approved.placement, p_approve: true, p_reason: 'Approved. Term time only, as we agreed with the student.' });
  assert.deepEqual(await reasonOnRow(id.a, approved.placement), { status: 'approved', status_reason: null });
  assert.deepEqual(await decisions(id.a, approved.placement), []);
  assert.deepEqual(await decisions(approved.student, approved.placement),
    [{ status: 'approved', decided_by: id.tutor, reason: 'Approved. Term time only, as we agreed with the student.' }]);

  const cancelled = await waiting('cancelled@oneside.example.test');
  await rpc(cancelled.student, 'set_placement_status', {
    p_placement_id: cancelled.placement, p_status: 'cancelled', p_reason: 'I am moving in with my dad in another town.',
  });
  assert.deepEqual(await reasonOnRow(id.a, cancelled.placement), { status: 'cancelled', status_reason: null }, 'the employer read the student\'s reason');
  assert.deepEqual(await decisions(id.a, cancelled.placement), []);
  const decision = [{ status: 'cancelled', decided_by: cancelled.student, reason: 'I am moving in with my dad in another town.' }];
  assert.deepEqual(await decisions(cancelled.student, cancelled.placement), decision);
  assert.deepEqual(await decisions(id.tutor, cancelled.placement), decision);

  // No reason given: who cancelled is still on record.
  const quiet = await waiting('quiet@oneside.example.test');
  await rpc(quiet.student, 'set_placement_status', { p_placement_id: quiet.placement, p_status: 'cancelled' });
  assert.deepEqual(await decisions(id.tutor, quiet.placement), [{ status: 'cancelled', decided_by: quiet.student, reason: null }]);
});

test('an employer\'s reason for pausing or ending a placement is read by both sides', async () => {
  const { student, placement } = await waiting('paused@oneside.example.test');
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true, p_reason: 'A note for the student.' });
  await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: '  The workshop is closed for two weeks. ' });
  for (const user of [student, id.tutor, id.a, id.memberOfA]) {
    assert.deepEqual(await reasonOnRow(user, placement), { status: 'paused', status_reason: 'The workshop is closed for two weeks.' });
  }
  // The employer's own steps are not written down a second time for the student's side.
  const approval = { status: 'approved', decided_by: id.tutor, reason: 'A note for the student.' };
  assert.deepEqual(await decisions(student, placement), [approval]);

  // Started again without a reason: the reason for the pause does not stay on the placement.
  await rpc(id.memberOfA, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  assert.deepEqual(await reasonOnRow(id.a, placement), { status: 'in_progress', status_reason: null }, 'the old reason stayed on the placement');

  await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: 'ended_early', p_reason: 'We have closed the workshop for good.' });
  for (const user of [student, id.tutor, id.a]) {
    assert.deepEqual(await reasonOnRow(user, placement), { status: 'ended_early', status_reason: 'We have closed the workshop for good.' });
  }
  assert.deepEqual(await decisions(student, placement), [approval]);
  assert.deepEqual(await decisions(id.a, placement), []);
});

test('a college\'s reason for pausing or ending a placement is not read by the employer', async () => {
  const { student, placement } = await waiting('unsafe@oneside.example.test');
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });

  const why = 'The student has told us they do not feel safe with their supervisor.';
  await rpc(id.colleague, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: why });
  for (const user of [id.a, id.memberOfA]) {
    assert.deepEqual(await reasonOnRow(user, placement), { status: 'paused', status_reason: null }, 'the employer read the college\'s reason for the pause');
    assert.deepEqual(await decisions(user, placement), []);
  }
  const approved = { status: 'approved', decided_by: id.tutor, reason: null };
  const paused = { status: 'paused', decided_by: id.colleague, reason: why };
  for (const user of [student, id.tutor, id.colleague, id.admin]) assert.deepEqual(await decisions(user, placement), [approved, paused]);
  // The employer still sees that the placement is paused, and that the college paused it.
  assert.deepEqual(await rows(id.a, 'select status, paused_by_side from public.placements where id = $1', [placement]),
    [{ status: 'paused', paused_by_side: 'college' }]);
  await assert.rejects(ownerRows("update public.placements set status_reason = 'Written the old way' where id = $1", [placement]),
    refused('23514', /placements_college_pause_reason_kept_elsewhere/));

  // The college starts it again and later ends it: who did it is on record for the
  // student's side, and none of the college's words reach the employer.
  await rpc(id.tutor, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await rpc(id.tutor, 'set_placement_status', { p_placement_id: placement, p_status: 'ended_early', p_reason: 'The student is moving to another employer.' });
  assert.deepEqual(await reasonOnRow(id.a, placement), { status: 'ended_early', status_reason: null }, 'the employer read the college\'s reason for ending it');
  assert.deepEqual(await decisions(student, placement), [
    approved, paused,
    { status: 'in_progress', decided_by: id.tutor, reason: null },
    { status: 'ended_early', decided_by: id.tutor, reason: 'The student is moving to another employer.' },
  ]);
  assert.deepEqual(await decisions(id.a, placement), []);
});

test('how a college approves placements and which addresses it trusts are for its own staff', async () => {
  for (const user of [id.b, id.nobody, id.otherStudent, id.otherTutor, id.tutor, id.admin]) {
    for (const column of ['approval_mode', 'email_domains', 'ukprn', '*']) {
      await assert.rejects(rows(user, `select ${column} from public.colleges`), refused('42501', /permission denied/));
    }
  }
  // Everyone signed in can still see which organisations are colleges.
  const listed = (await rows(id.nobody, 'select organisation_id from public.colleges')).map((r) => r.organisation_id);
  assert.ok(listed.includes(id.college) && listed.includes(id.otherCollege));

  const own = [{ organisation_id: id.college, ukprn: null, approval_mode: 'manual', email_domains: ['oneside.example.test'] }];
  for (const user of [id.tutor, id.colleague, id.admin]) assert.deepEqual(await settings(user, id.college), own);
  // Anyone else gets the same empty answer as for an id that is not a college at all.
  for (const user of [id.otherTutor, id.b, id.nobody, id.otherStudent]) {
    assert.deepEqual(await settings(user, id.college), []);
    assert.deepEqual(await settings(user, id.orgA), []);
  }
  assert.deepEqual(await settings(id.tutor, id.nobody), []);

  // The college's admin still changes the settings, and reads back what was saved.
  assert.deepEqual(
    await rows(id.tutor, "update public.colleges set approval_mode = 'auto_verified' where organisation_id = $1 returning organisation_id", [id.college]),
    [{ organisation_id: id.college }]);
  assert.equal((await settings(id.tutor, id.college))[0].approval_mode, 'auto_verified');
});
