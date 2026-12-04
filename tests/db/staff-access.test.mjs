// What college and DfE staff can see and do follows their membership and their
// organisation's standing: not a role left on a profile, not a college that T-Placement has
// suspended, and not a student the college has said is not theirs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, rpc, ownerRows, refused, createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent,
  makeEmployer, makeVerifiedEmployer, setOrganisationStatus, setSafeguardingLead, makeLiveListing, placeStudent,
} from './helpers.mjs';

const id = {};

const unverifiedOrganisations = async (user) =>
  (await rows(user, 'select id from public.organisations where id = any($1)', [id.unverified])).length;
const unverifiedEmployers = async (user) =>
  (await rows(user, 'select organisation_id from public.employers where organisation_id = any($1)', [id.unverified])).length;
const studentRows = async (user, student) =>
  (await rows(user, 'select profile_id from public.students where profile_id = $1', [student])).length;
const figures = (user) => rows(user, 'select * from public.national_placement_stats()');
const linkOf = async (student) =>
  (await ownerRows('select college_link_status from public.students where profile_id = $1', [student]))[0].college_link_status;
const told = async (student, kind) =>
  (await ownerRows('select 1 from public.notifications where user_id = $1 and kind = $2', [student, kind])).length;

test('setup: two colleges, and employers that are not verified', async () => {
  id.admin = await makeAdmin('staff-access-admin@example.test');
  id.college = await makeCollege('Staff Access College', 'staff-access.example.test', 'head@staff-access.example.test');
  id.other = await makeCollege('Other Access College', 'other-access.example.test', 'head@other-access.example.test');

  id.pending = await makeEmployer('staff-access-pending@example.test', 'Pending Access Ltd');
  await setSafeguardingLead(id.pending.user, id.pending.org, 'Lead Person', 'lead@example.test');
  id.rejected = await makeEmployer('staff-access-rejected@example.test', 'Rejected Access Ltd');
  await setOrganisationStatus(id.admin, id.rejected.org, 'rejected', 'A reason only the employer should read.');
  id.unverified = [id.pending.org, id.rejected.org];

  id.employer = await makeVerifiedEmployer('staff-access-verified@example.test', 'Verified Access Ltd', id.admin);
});

test('staff at a verified college read employers that are not verified yet', async () => {
  assert.equal(await unverifiedOrganisations(id.college.staff), 2);
  assert.equal(await unverifiedEmployers(id.college.staff), 2);
});

test('the college role with no college opens nothing', async () => {
  const roleOnly = await createUser('staff-access-role-only@example.test');
  await ownerRows("update public.profiles set role = 'college' where id = $1", [roleOnly]);
  assert.equal(await unverifiedOrganisations(roleOnly), 0);
  assert.equal(await unverifiedEmployers(roleOnly), 0);
});

test('someone removed from their college reads none of it, whatever their profile says', async () => {
  const leaver = await makeCollegeStaff('staff-access-leaver@example.test', id.college.org);
  assert.equal(await unverifiedEmployers(leaver), 2);
  assert.equal(await count(id.college.staff, 'delete from public.memberships where user_id = $1', [leaver]), 1);
  assert.equal(await unverifiedOrganisations(leaver), 0);
  assert.equal(await unverifiedEmployers(leaver), 0);

  // Even if the role were left behind, or put back by mistake.
  await ownerRows("update public.profiles set role = 'college' where id = $1", [leaver]);
  assert.equal(await unverifiedOrganisations(leaver), 0);
  assert.equal(await unverifiedEmployers(leaver), 0);
});

test('the college role in an organisation that is not a college opens nothing', async () => {
  const misfiled = await createUser('staff-access-misfiled@example.test');
  await ownerRows("update public.profiles set role = 'college' where id = $1", [misfiled]);
  await ownerRows("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'member')", [misfiled, id.employer.org]);
  assert.equal(await unverifiedOrganisations(misfiled), 0);
  assert.equal(await unverifiedEmployers(misfiled), 0);
});

test('national figures are for current DfE staff and T-Placement admins', async () => {
  const [dfe] = await ownerRows("insert into public.organisations (type, name, status) values ('dfe', 'Department (staff access test)', 'verified') returning id");
  const analyst = await createUser('staff-access-analyst@example.test');
  const former = await createUser('staff-access-former-analyst@example.test');
  await ownerRows("update public.profiles set role = 'dfe' where id = any($1)", [[analyst, former]]);
  await ownerRows("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'member')", [analyst, dfe.id]);

  assert.ok(Array.isArray(await figures(analyst)));
  assert.ok(Array.isArray(await figures(id.admin)));
  await assert.rejects(figures(former), refused('42501', /Only DfE users can see national figures/));
  await assert.rejects(figures(id.college.staff), refused('42501', /Only DfE users/));

  await ownerRows("update public.organisations set status = 'suspended', status_note = 'Test' where id = $1", [dfe.id]);
  await assert.rejects(figures(analyst), refused('42501', /Only DfE users can see national figures/));
});

test('national figures count the listings students can see: active employers only', async () => {
  const a = await makeVerifiedEmployer('staff-access-supply-a@example.test', 'Supply A Ltd', id.admin);
  const b = await makeVerifiedEmployer('staff-access-supply-b@example.test', 'Supply B Ltd', id.admin);
  for (const employer of [a, b]) {
    for (let n = 0; n < 5; n += 1) {
      await makeLiveListing(employer.user, employer.org, { region: 'north_east', route_id: 3 });
    }
  }
  const northEast = async () =>
    (await figures(id.admin)).find((r) => r.region === 'north_east' && r.route_id === 3);
  assert.equal(Number((await northEast()).live_listings), 10);

  // B's insurance runs out. It is still marked verified, but students no longer see its listings.
  await ownerRows("update public.documents set expires_on = current_date - 1 where organisation_id = $1 and kind = 'insurance'", [b.org]);
  assert.equal(Number((await northEast()).live_listings), 5);
  assert.equal(Number((await northEast()).places_available), 5);
});

test('staff of a suspended college see and do nothing until T-Placement verifies it again', async () => {
  const college = await makeCollege('Suspended Access College', 'suspended-access.example.test', 'head@suspended-access.example.test');
  const student = await makeStudent('learner@suspended-access.example.test', college.org);
  const listing = await makeLiveListing(id.employer.user, id.employer.org);
  const { application, placement } = await placeStudent(student, id.employer.user, listing);
  const sees = async (table, key, value) =>
    (await rows(college.staff, `select 1 from public.${table} where ${key} = $1`, [value])).length;

  assert.equal(await studentRows(college.staff, student), 1);
  assert.equal(await sees('placements', 'id', placement), 1);

  await setOrganisationStatus(id.admin, college.org, 'suspended', 'Staff accounts are being misused.');

  assert.equal(await studentRows(college.staff, student), 0);
  assert.equal(await sees('profiles', 'id', student), 0);
  assert.equal(await sees('applications', 'id', application), 0);
  assert.equal(await sees('placements', 'id', placement), 0);
  assert.equal(await unverifiedOrganisations(college.staff), 0);
  assert.equal(await unverifiedEmployers(college.staff), 0);
  await assert.rejects(
    rpc(college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true }),
    refused('P0001', /Placement not found/));
  await assert.rejects(
    rpc(college.staff, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' }),
    refused('42501', /Only staff at this student's college/));
  assert.equal(
    await count(college.staff, "update public.colleges set approval_mode = 'auto_verified' where organisation_id = $1", [college.org]),
    0, 'a suspended college switched itself to automatic approval');
  const [settings] = await ownerRows('select approval_mode from public.colleges where organisation_id = $1', [college.org]);
  assert.equal(settings.approval_mode, 'manual');

  await setOrganisationStatus(id.admin, college.org, 'verified');

  assert.equal(await studentRows(college.staff, student), 1);
  assert.equal(await sees('placements', 'id', placement), 1);
  await rpc(college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  assert.equal(
    await count(college.staff, "update public.colleges set approval_mode = 'auto_verified' where organisation_id = $1", [college.org]),
    1);
});

test('a college that says a student is not theirs stops reading the record, and can put it right', async () => {
  const student = await makeStudent('staff-access-claimant@example.test', id.other.org);
  assert.equal(await linkOf(student), 'pending');
  assert.equal(await studentRows(id.other.staff, student), 1, 'staff need to see who is asking');

  await rpc(id.other.staff, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' });
  assert.equal(await linkOf(student), 'rejected');
  assert.equal(await told(student, 'college_link_rejected'), 1);
  assert.equal(await studentRows(id.other.staff, student), 0);
  assert.equal((await rows(id.other.staff, 'select 1 from public.profiles where id = $1', [student])).length, 0);

  // Staff at another college cannot answer for this one.
  await assert.rejects(
    rpc(id.college.staff, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' }),
    refused('42501', /Only staff at this student's college/));
  assert.equal(await linkOf(student), 'rejected');

  await rpc(id.other.staff, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  assert.equal(await linkOf(student), 'confirmed');
  assert.equal(await studentRows(id.other.staff, student), 1);

  // Saying the same thing again changes nothing and tells nobody.
  await rpc(id.other.staff, 'set_student_college_link', { p_student_id: student, p_status: 'confirmed' });
  assert.equal(await told(student, 'college_link_confirmed'), 1);
});

test('the link needs an answer, and a student who does not exist looks like someone else\'s', async () => {
  const student = await makeStudent('staff-access-second@example.test', id.other.org);
  await assert.rejects(
    rpc(id.other.staff, 'set_student_college_link', { p_student_id: student, p_status: null }),
    refused('P0001', /Choose confirmed or rejected/));
  await assert.rejects(
    rpc(id.other.staff, 'set_student_college_link', { p_student_id: student, p_status: 'pending' }),
    refused('P0001', /Choose confirmed or rejected/));
  assert.equal(await linkOf(student), 'pending');

  const answers = [];
  for (const target of [student, '00000000-0000-4000-8000-000000000000']) {
    await assert.rejects(
      rpc(id.college.staff, 'set_student_college_link', { p_student_id: target, p_status: 'confirmed' }),
      (error) => { answers.push(`${error.code} ${error.message}`); return true; });
  }
  assert.equal(answers[0], answers[1]);
  assert.match(answers[0], /^42501 Only staff at this student's college can do that\.$/);
});

test('a student with a placement cannot be dropped by their college until it is refused or ended', async () => {
  const student = await makeStudent('learner@staff-access.example.test', id.college.org);
  assert.equal(await linkOf(student), 'confirmed');
  const listing = await makeLiveListing(id.employer.user, id.employer.org);
  const { placement } = await placeStudent(student, id.employer.user, listing);

  await assert.rejects(
    rpc(id.college.staff, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' }),
    refused('P0001', /This student has a placement\. Refuse it or end it before you remove them\./));
  assert.equal(await linkOf(student), 'confirmed');

  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: 'Not suitable.' });
  await rpc(id.college.staff, 'set_student_college_link', { p_student_id: student, p_status: 'rejected' });
  assert.equal(await linkOf(student), 'rejected');
  assert.equal(await studentRows(id.college.staff, student), 0);
});

test('no rule looks at the college or DfE role alone', async () => {
  const roleAlone = String.raw`my_role\(\)\s+(=|<>|is (not )?distinct from)\s+'(college|dfe)'`;
  const policies = await ownerRows(
    `select c.relname || ': ' || p.polname as rule
     from pg_policy p join pg_class c on c.oid = p.polrelid
     where coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~* $1`,
    [roleAlone]);
  assert.deepEqual(policies, []);
  const functions = await ownerRows(
    `select n.nspname || '.' || p.proname as rule
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prosrc ~* $1`,
    [roleAlone]);
  assert.deepEqual(functions, []);
});
