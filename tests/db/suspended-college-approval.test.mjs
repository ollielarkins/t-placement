// A placement is approved in a college's name only while T-Placement lets that college act.
// A college set to approve automatically that T-Placement has suspended approves nothing: a
// student who accepts an offer then has a placement waiting for the college's approval, which
// the college gives once it is verified again.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, call, overlap, refused, todayIso,
  makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, makeLiveListing, setOrganisationStatus,
} from './helpers.mjs';

const id = {};
let n = 0;

const placementRow = async (placement) =>
  (await ownerRows('select status, college_decided_at is not null as decided from public.placements where id = $1', [placement]))[0];
const decisions = (placement) => ownerRows('select status from public.placement_decisions where placement_id = $1', [placement]);

// A college that approves automatically, with a confirmed student holding an offer.
async function automaticCollegeWithOffer() {
  n += 1;
  const college = await makeCollege(`Auto College ${n}`, `auto${n}.example.test`, `tutor@auto${n}.example.test`);
  await rows(college.staff, "update public.colleges set approval_mode = 'auto_verified' where organisation_id = $1", [college.org]);
  const student = await makeStudent(`student@auto${n}.example.test`, college.org);
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 5 });
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing });
  await rpc(id.employer.user, 'set_application_status', { p_application_id: application, p_status: 'offered' });
  return { college, student, listing, application };
}

before(async () => {
  id.admin = await makeAdmin('auto-admin@example.test');
  id.employer = await makeVerifiedEmployer('auto-boss@example.test', 'Auto Approval Ltd', id.admin);
});

test('a college that approves automatically approves while it is verified', async () => {
  const c = await automaticCollegeWithOffer();
  const placement = await rpc(c.student, 'accept_offer', { p_application_id: c.application });
  assert.deepEqual(await placementRow(placement), { status: 'approved', decided: true });
});

test('a suspended college that approves automatically approves nothing: the placement waits for it', async () => {
  const c = await automaticCollegeWithOffer();
  await setOrganisationStatus(id.admin, c.college.org, 'suspended', 'Under review.');

  const placement = await rpc(c.student, 'accept_offer', { p_application_id: c.application });
  assert.deepEqual(await placementRow(placement), { status: 'awaiting_approval', decided: false });
  assert.deepEqual(await decisions(placement), []);
  // Nothing can happen on it until the college has approved it.
  await assert.rejects(rpc(id.employer.user, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' }),
    refused('P0001', /^You cannot move this placement from awaiting_approval to in_progress\.$/));
  await assert.rejects(rpc(c.student, 'log_hours', { p_placement_id: placement, p_work_date: todayIso(), p_hours: 7 }),
    refused('P0001', /^Hours can only be logged while a placement is in progress\.$/));
  // The college's staff are told it is waiting, and can decide once it is verified again.
  assert.deepEqual(
    (await ownerRows("select kind from public.notifications where user_id = $1 and payload ->> 'placement_id' = $2", [c.college.staff, placement]))
      .map((row) => row.kind),
    ['placement_awaiting_approval']);
  assert.deepEqual(await rows(c.college.staff, 'select id from public.placements where id = $1', [placement]), []);

  await setOrganisationStatus(id.admin, c.college.org, 'verified');
  await rpc(c.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  assert.deepEqual(await placementRow(placement), { status: 'approved', decided: true });
});

test('a college that approves automatically and is suspended at the moment the student accepts approves nothing', async () => {
  const c = await automaticCollegeWithOffer();
  const suspend = { user: id.admin, ...call('admin_set_organisation_status', { p_organisation_id: c.college.org, p_status: 'suspended', p_note: 'Under review.' }) };
  const accept = { user: c.student, ...call('accept_offer', { p_application_id: c.application }) };
  const accepted = await overlap(suspend, accept);
  assert.equal(accepted.error, undefined);
  assert.deepEqual(await placementRow(accepted.rows[0].result), { status: 'awaiting_approval', decided: false });
});
