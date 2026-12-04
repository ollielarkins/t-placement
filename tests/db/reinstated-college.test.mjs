// A college is told of the concerns raised while it was suspended (re-check new problem new-02).
//
// A concern about a placement raised while the student's college is suspended goes to
// T-Placement only: a suspended college cannot read concerns. When T-Placement verified the
// college again, its staff could read the concern but were never told of it, because a college
// was told only when a concern was raised or when it confirmed a student. Now its staff are
// told, once each, when the college is verified again; and a concern raised at that very moment
// reaches them once, whichever comes first.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, call, overlap, raiseConcern, forgetLimits, makeAdmin, makeCollege, makeCollegeStaff,
  makeStudent, makeVerifiedEmployer, makeLiveListing, placeStudent, setOrganisationStatus,
} from './helpers.mjs';

const id = {};

const toldOf = async (user, report) => (await ownerRows(
  "select count(*)::int as n from public.notifications where user_id = $1 and kind = 'report_raised' and payload ->> 'report_id' = $2",
  [user, report]))[0].n;
const reads = async (user, report) => (await rows(user, 'select id from public.concerns() where id = $1', [report])).length === 1;
const raise = (body, extra = {}) => raiseConcern(id.boss, { placement_id: id.placement, category: 'safeguarding', body, ...extra });

before(async () => {
  id.admin = await makeAdmin('reinstated-admin@example.test');
  const college = await makeCollege('Reinstated College', 'reinstated.example.test', 'staff@reinstated.example.test');
  id.college = college.org;
  id.staff = college.staff;
  id.tutor = await makeCollegeStaff('tutor@reinstated.example.test', college.org);
  const employer = await makeVerifiedEmployer('reinstated-boss@example.test', 'Reinstated Works Ltd', id.admin);
  id.boss = employer.user;
  id.student = await makeStudent('student@reinstated.example.test', college.org);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 3 });
  id.placement = (await placeStudent(id.student, employer.user, listing)).placement;
  await rpc(id.staff, 'decide_placement', { p_placement_id: id.placement, p_approve: true });
});

test('a concern raised while the college was suspended reaches its staff when it is verified again', async () => {
  await setOrganisationStatus(id.admin, id.college, 'suspended', 'Checks.');
  id.during = await raise('Raised during the suspension.');
  id.aboutTutor = await raise('About the tutor, during the suspension.', { about_user_id: id.tutor, category: 'conduct' });
  assert.equal(await toldOf(id.admin, id.during), 1);
  for (const staff of [id.staff, id.tutor]) {
    assert.equal(await toldOf(staff, id.during), 0);
    assert.equal(await reads(staff, id.during), false);
  }

  await setOrganisationStatus(id.admin, id.college, 'verified');
  for (const staff of [id.staff, id.tutor]) {
    assert.equal(await toldOf(staff, id.during), 1);
    assert.equal(await reads(staff, id.during), true);
  }
  // Never the person a concern is about; and T-Placement is not told again.
  assert.equal(await toldOf(id.staff, id.aboutTutor), 1);
  assert.equal(await toldOf(id.tutor, id.aboutTutor), 0);
  assert.equal(await toldOf(id.admin, id.during), 1);
});

test('each member of staff is told of a concern once, however often the college is suspended', async () => {
  const earlier = await raise('Raised while the college was verified.');
  assert.equal(await toldOf(id.staff, earlier), 1);
  await ownerRows("update public.notifications set read_at = now() where user_id = $1 and kind = 'report_raised'", [id.staff]);

  await setOrganisationStatus(id.admin, id.college, 'suspended', 'Checks again.');
  await setOrganisationStatus(id.admin, id.college, 'verified');
  for (const report of [earlier, id.during]) {
    assert.equal(await toldOf(id.staff, report), 1);
    assert.equal(await toldOf(id.tutor, report), 1);
  }
});

test('a concern raised at the moment the college is verified again reaches its staff once, whichever comes first', async () => {
  for (const concernFirst of [true, false]) {
    await forgetLimits();
    await setOrganisationStatus(id.admin, id.college, 'suspended', 'Checks once more.');
    const body = `Raised at the same moment (${concernFirst ? 'the concern first' : 'the college first'}).`;
    const concern = {
      user: id.boss,
      text: "insert into public.reports (placement_id, category, body) values ($1, 'safeguarding', $2)",
      params: [id.placement, body],
    };
    const reinstate = { user: id.admin, ...call('admin_set_organisation_status', { p_organisation_id: id.college, p_status: 'verified' }) };
    const second = concernFirst ? await overlap(concern, reinstate) : await overlap(reinstate, concern);
    assert.equal(second.error, undefined, second.error?.message);

    const [{ id: report }] = await ownerRows('select id from public.reports where body = $1', [body]);
    for (const staff of [id.staff, id.tutor]) {
      assert.equal(await toldOf(staff, report), 1, body);
    }
  }
});
