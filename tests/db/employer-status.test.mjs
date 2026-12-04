// An employer takes students only while it is active (verified, with checked insurance that
// has not run out), and nothing new happens on a listing that is not live.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, refused, daysFromToday,
  makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, makeLiveListing, makeListing,
  setOrganisationStatus, setListingStatus, uploadDocument, placeStudent,
} from './helpers.mjs';

const id = {};
let n = 0;

const NOT_VERIFIED_OWN = /^You cannot do that while your organisation is not verified\.$/;
const NOT_VERIFIED = /^This employer is not verified at the moment\.$/;
const INSURANCE_OWN = /^You cannot do that until T-Placement has checked your insurance and it has not run out\.$/;
const INSURANCE = /^This employer's insurance has run out\.$/;

// A verified employer with a live listing of five places.
async function employerWithListing() {
  n += 1;
  const employer = await makeVerifiedEmployer(`status-employer-${n}@example.test`, `Status Engineering ${n} Ltd`, id.admin);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 5 });
  return { ...employer, listing };
}
// A student the manual college has confirmed (or the automatic one).
const student = (college = 'manual') => {
  n += 1;
  return makeStudent(`student-${n}@${college}.status.example.test`, id[college]);
};
const apply = (who, listing) => rpc(who, 'apply_to_listing', { p_listing_id: listing });
const move = (who, application, status, reason) =>
  rpc(who, 'set_application_status', { p_application_id: application, p_status: status, ...(reason ? { p_reason: reason } : {}) });
const accept = (who, application) => rpc(who, 'accept_offer', { p_application_id: application });
const decide = (who, placement, approve, reason) =>
  rpc(who, 'decide_placement', { p_placement_id: placement, p_approve: approve, ...(reason ? { p_reason: reason } : {}) });
const setPlacement = (who, placement, status, reason) =>
  rpc(who, 'set_placement_status', { p_placement_id: placement, p_status: status, ...(reason ? { p_reason: reason } : {}) });
const placementRow = async (placement) =>
  (await ownerRows('select status, paused_by_side from public.placements where id = $1', [placement]))[0];
const applicationStatus = async (application) =>
  (await ownerRows('select status from public.applications where id = $1', [application]))[0].status;
const lapseInsurance = (org) =>
  ownerRows("update public.documents set expires_on = current_date - 1 where organisation_id = $1 and kind = 'insurance'", [org]);

before(async () => {
  id.admin = await makeAdmin('status-admin@example.test');
  const manual = await makeCollege('Status Manual College', 'manual.status.example.test', 'tutor@manual.status.example.test');
  id.manual = manual.org;
  id.tutor = manual.staff;
  const auto = await makeCollege('Status Automatic College', 'auto.status.example.test', 'tutor@auto.status.example.test');
  id.auto = auto.org;
  id.autoTutor = auto.staff;
  await rows(id.autoTutor, "update public.colleges set approval_mode = 'auto_verified' where organisation_id = $1", [id.auto]);
});

for (const status of ['suspended', 'rejected', 'pending']) {
  test(`a ${status} employer cannot shortlist or make offers, and offers it made cannot be accepted`, async () => {
    const employer = await employerWithListing();
    const [toShortlist, toOffer, holdsOffer, autoHoldsOffer, toReject] =
      [await student(), await student(), await student(), await student('auto'), await student()];
    const applications = {};
    for (const [name, who] of Object.entries({ toShortlist, toOffer, holdsOffer, autoHoldsOffer, toReject })) {
      applications[name] = await apply(who, employer.listing);
    }
    await move(employer.user, applications.holdsOffer, 'offered');
    await move(employer.user, applications.autoHoldsOffer, 'offered');

    await setOrganisationStatus(id.admin, employer.org, status, status === 'pending' ? undefined : 'Under review.');

    await assert.rejects(move(employer.user, applications.toShortlist, 'shortlisted'), refused('P0001', NOT_VERIFIED_OWN));
    await assert.rejects(move(employer.user, applications.toOffer, 'offered'), refused('P0001', NOT_VERIFIED_OWN));
    await assert.rejects(accept(holdsOffer, applications.holdsOffer), refused('P0001', NOT_VERIFIED));
    // At a college that approves verified employers automatically, nothing is approved either.
    await assert.rejects(accept(autoHoldsOffer, applications.autoHoldsOffer), refused('P0001', NOT_VERIFIED));
    assert.deepEqual(await ownerRows('select id from public.placements where employer_id = $1', [employer.org]), []);
    assert.equal(await applicationStatus(applications.toShortlist), 'applied');
    assert.equal(await applicationStatus(applications.holdsOffer), 'offered');

    // Turning a student down is always possible.
    await move(employer.user, applications.toReject, 'rejected', 'We cannot take anyone at the moment.');
    assert.equal(await applicationStatus(applications.toReject), 'rejected');
  });
}

test('a college cannot approve a placement with an employer that is not active, but can reject it', async () => {
  const employer = await employerWithListing();
  const [first, second] = [await student(), await student()];
  const waiting = (await placeStudent(first, employer.user, employer.listing)).placement;
  const other = (await placeStudent(second, employer.user, employer.listing)).placement;
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'A concern is being looked into.');

  await assert.rejects(decide(id.tutor, waiting, true), refused('P0001', NOT_VERIFIED));
  assert.equal((await placementRow(waiting)).status, 'awaiting_approval');
  await decide(id.tutor, other, false, 'The employer has been suspended.');
  assert.equal((await placementRow(other)).status, 'rejected');

  // Once T-Placement verifies the employer again, the college can approve.
  await setOrganisationStatus(id.admin, employer.org, 'verified');
  await decide(id.tutor, waiting, true);
  assert.equal((await placementRow(waiting)).status, 'approved');
});

test('nobody can start or restart a placement while the employer is not active', async () => {
  const employer = await employerWithListing();
  const [first, second] = [await student(), await student()];
  const approved = (await placeStudent(first, employer.user, employer.listing)).placement;
  const running = (await placeStudent(second, employer.user, employer.listing)).placement;
  await decide(id.tutor, approved, true);
  await decide(id.tutor, running, true);
  await setPlacement(employer.user, running, 'in_progress');
  await setPlacement(employer.user, running, 'paused', 'Site closed for a week.');
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'A concern is being looked into.');

  await assert.rejects(setPlacement(employer.user, approved, 'in_progress'), refused('P0001', NOT_VERIFIED_OWN));
  await assert.rejects(setPlacement(id.tutor, approved, 'in_progress'), refused('P0001', NOT_VERIFIED));
  await assert.rejects(setPlacement(employer.user, running, 'in_progress'), refused('P0001', NOT_VERIFIED_OWN));
  await assert.rejects(setPlacement(id.tutor, running, 'in_progress'), refused('P0001', NOT_VERIFIED));
  assert.equal((await placementRow(approved)).status, 'approved');
  assert.equal((await placementRow(running)).status, 'paused');

  // Stepping back stays possible for both sides.
  await setPlacement(employer.user, approved, 'ended_early', 'We cannot host the placement.');
  await setPlacement(id.tutor, running, 'ended_early', 'The employer has been suspended.');
  assert.equal((await placementRow(approved)).status, 'ended_early');
  assert.equal((await placementRow(running)).status, 'ended_early');
});

test('a placement the college paused can only be restarted by the college', async () => {
  const employer = await employerWithListing();
  const placed = await student();
  const placement = (await placeStudent(placed, employer.user, employer.listing)).placement;
  await decide(id.tutor, placement, true);
  await setPlacement(employer.user, placement, 'in_progress');

  await setPlacement(id.tutor, placement, 'paused', 'Paused while a concern is looked into.');
  assert.deepEqual(await placementRow(placement), { status: 'paused', paused_by_side: 'college' });
  await assert.rejects(setPlacement(employer.user, placement, 'in_progress'),
    refused('P0001', /^The college paused this placement, so only the college can restart it\.$/));
  assert.equal((await placementRow(placement)).status, 'paused');
  await setPlacement(id.tutor, placement, 'in_progress');
  assert.deepEqual(await placementRow(placement), { status: 'in_progress', paused_by_side: null });

  // A pause of the employer's own can be lifted by the employer, or by the college.
  await setPlacement(employer.user, placement, 'paused', 'Site closed for a week.');
  assert.deepEqual(await placementRow(placement), { status: 'paused', paused_by_side: 'employer' });
  await setPlacement(employer.user, placement, 'in_progress');
  await setPlacement(employer.user, placement, 'paused', 'Site closed again.');
  await setPlacement(id.tutor, placement, 'in_progress');
  assert.equal((await placementRow(placement)).status, 'in_progress');
  // Pausing is still open to an employer that has been suspended.
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'A concern is being looked into.');
  await setPlacement(employer.user, placement, 'paused', 'Suspended by T-Placement.');
  assert.equal((await placementRow(placement)).status, 'paused');
});

test('an employer whose insurance has run out is treated as not active until a new certificate is checked', async () => {
  const employer = await employerWithListing();
  const [applied, holdsOffer, placed, onlooker, later] =
    [await student(), await student(), await student(), await student(), await student()];
  const application = await apply(applied, employer.listing);
  const offered = await apply(holdsOffer, employer.listing);
  await move(employer.user, offered, 'offered');
  const placement = (await placeStudent(placed, employer.user, employer.listing)).placement;
  await decide(id.tutor, placement, true);
  const draft = await makeListing(employer.user, employer.org);

  await lapseInsurance(employer.org);
  assert.equal((await ownerRows('select status from public.organisations where id = $1', [employer.org]))[0].status, 'verified');

  // Students no longer see the listing or apply to it.
  assert.deepEqual(await rows(onlooker, 'select id from public.listings where id = $1', [employer.listing]), []);
  await assert.rejects(apply(onlooker, employer.listing), refused('P0001', /^This placement is not open for applications\.$/));
  // The employer cannot publish, shortlist or offer.
  await assert.rejects(setListingStatus(employer.user, draft, 'live'),
    refused('P0001', /^Listings can only go live once T-Placement has checked your insurance and it has not run out\.$/));
  await assert.rejects(move(employer.user, application, 'shortlisted'), refused('P0001', INSURANCE_OWN));
  await assert.rejects(move(employer.user, application, 'offered'), refused('P0001', INSURANCE_OWN));
  // An earlier offer cannot be accepted, and an approved placement cannot start.
  await assert.rejects(accept(holdsOffer, offered), refused('P0001', INSURANCE));
  await assert.rejects(setPlacement(employer.user, placement, 'in_progress'), refused('P0001', INSURANCE_OWN));
  await assert.rejects(setPlacement(id.tutor, placement, 'in_progress'), refused('P0001', INSURANCE));

  // A new certificate, checked by T-Placement, puts everything back.
  const renewed = await uploadDocument(employer.user, employer.org, 'insurance', daysFromToday(200));
  await rpc(id.admin, 'admin_check_document', { p_document_id: renewed.id });
  assert.equal((await rows(onlooker, 'select id from public.listings where id = $1', [employer.listing])).length, 1);
  await apply(later, employer.listing);
  await setListingStatus(employer.user, draft, 'live');
  await move(employer.user, application, 'shortlisted');
  await accept(holdsOffer, offered);
  await setPlacement(employer.user, placement, 'in_progress');
  assert.equal((await placementRow(placement)).status, 'in_progress');
});

test('no offer is made or accepted on a listing that T-Placement has paused or closed', async () => {
  for (const status of ['paused', 'closed']) {
    const employer = await employerWithListing();
    const [holdsOffer, applied] = [await student(), await student()];
    const offered = await apply(holdsOffer, employer.listing);
    const application = await apply(applied, employer.listing);
    await move(employer.user, offered, 'offered');
    await setListingStatus(id.admin, employer.listing, status);

    await assert.rejects(move(employer.user, application, 'offered'),
      refused('P0001', /^You can only make an offer while the listing is live\.$/));
    await assert.rejects(accept(holdsOffer, offered),
      refused('P0001', /^This placement is no longer open, so the offer cannot be accepted\.$/));
    assert.deepEqual(await ownerRows('select id from public.placements where listing_id = $1', [employer.listing]), []);
    // Shortlisting and turning down are still possible: neither puts a student anywhere.
    await move(employer.user, application, 'shortlisted');
    await move(employer.user, application, 'rejected', 'The listing has been taken down.');
  }
});

test('no offer is made once every place is taken', async () => {
  const employer = await makeVerifiedEmployer('status-full@example.test', 'Status Full Ltd', id.admin);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 1 });
  const [first, second] = [await student(), await student()];
  const late = await apply(second, listing);
  await placeStudent(first, employer.user, listing);
  await assert.rejects(move(employer.user, late, 'offered'), refused('P0001', /offer while the listing is live|All places on this listing have been filled/));
  assert.equal(await applicationStatus(late), 'applied');
});

test('college staff are told when an employer with one of their students stops being verified', async () => {
  const employer = await employerWithListing();
  const [waiting, finished, elsewhere] = [await student(), await student(), await student('auto')];
  const live = (await placeStudent(waiting, employer.user, employer.listing)).placement;
  const cancelled = (await placeStudent(finished, employer.user, employer.listing)).placement;
  await setPlacement(finished, cancelled, 'cancelled');
  const atOtherCollege = (await placeStudent(elsewhere, employer.user, employer.listing)).placement;

  const told = async (who) =>
    (await ownerRows(
      "select payload from public.notifications where user_id = $1 and kind = 'placement_employer_suspended' order by created_at",
      [who])).map((r) => r.payload);
  const before = (await told(id.tutor)).length;

  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'A concern is being looked into.');
  const mine = (await told(id.tutor)).slice(before);
  assert.deepEqual(mine, [{ placement_id: live, organisation_id: employer.org }]);
  assert.ok((await told(id.autoTutor)).some((p) => p.placement_id === atOtherCollege));
  assert.ok(!(await told(id.autoTutor)).some((p) => p.placement_id === live));
  // The employer's own members get the usual notice, not this one.
  assert.deepEqual(await told(employer.user), []);

  // A second change of status that is not a fall from verified tells nobody again.
  await setOrganisationStatus(id.admin, employer.org, 'rejected', 'Closed for good.');
  assert.equal((await told(id.tutor)).length, before + 1);
});

test('the daily job suspends employers whose insurance has run out, and only those', async () => {
  const lapsed = await employerWithListing();
  const fine = await employerWithListing();
  const placed = await student();
  const placement = (await placeStudent(placed, lapsed.user, lapsed.listing)).placement;
  await lapseInsurance(lapsed.org);

  const [{ suspended }] = await ownerRows('select private.suspend_employers_without_insurance() as suspended');
  assert.ok(suspended >= 1);
  const [after] = await ownerRows(
    `select o.status, (select n.note from public.organisation_status_notes n where n.organisation_id = o.id) as status_note
     from public.organisations o where o.id = $1`, [lapsed.org]);
  assert.equal(after.status, 'suspended');
  assert.match(after.status_note, /^Your insurance has run out\./);
  assert.equal((await ownerRows('select status from public.listings where id = $1', [lapsed.listing]))[0].status, 'paused');
  assert.equal((await ownerRows('select status from public.organisations where id = $1', [fine.org]))[0].status, 'verified');
  assert.equal((await ownerRows('select status from public.listings where id = $1', [fine.listing]))[0].status, 'live');
  assert.equal((await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'organisation_suspended'", [lapsed.user])).length, 1);
  assert.equal((await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'placement_employer_suspended' and payload ->> 'placement_id' = $2",
    [id.tutor, placement])).length, 1);
  // Running it again finds nothing more to do.
  assert.equal((await ownerRows('select private.suspend_employers_without_insurance() as suspended'))[0].suspended, 0);
  // Signed-in users cannot run it.
  await assert.rejects(rows(lapsed.user, 'select private.suspend_employers_without_insurance()'), /permission denied/);
});
