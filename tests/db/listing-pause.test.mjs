// A listing T-Placement has paused stays paused until T-Placement makes it live again. Pausing
// is how T-Placement stops a listing taking students on, including for safeguarding, so the
// employer can step back from it (close it) but cannot lift the pause itself.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, call, overlap, refused,
  makeAdmin, makeCollege, makeStudent, joinOrganisation, makeVerifiedEmployer, setOrganisationStatus,
  makeListing, makeLiveListing, setListingStatus, listingStatus, placeStudent,
} from './helpers.mjs';

const id = {};
let n = 0;

const HELD = /^T-Placement has paused this listing\. Contact T-Placement to make it live again\.$/;
const ONLY_EMPLOYER = /^Only the employer can publish a listing\.$/;

const employer = async () => {
  n += 1;
  const e = await makeVerifiedEmployer(`pause-boss-${n}@example.test`, `Pause Works ${n} Ltd`, id.admin);
  e.member = await joinOrganisation(`pause-member-${n}@example.test`, e.org, 'member');
  return e;
};
const student = async () => {
  n += 1;
  return makeStudent(`pause-student-${n}@pause.example.test`, id.college);
};
const told = async (user, kind) =>
  (await ownerRows('select payload from public.notifications where user_id = $1 and kind = $2 order by created_at', [user, kind]))
    .map((row) => row.payload);
const held = async (listing) =>
  (await ownerRows('select listing_id from public.listing_pauses where listing_id = $1', [listing])).length === 1;

before(async () => {
  id.admin = await makeAdmin('pause-admin@example.test');
  ({ org: id.college, staff: id.tutor } = await makeCollege('Pause College', 'pause.example.test', 'tutor@pause.example.test'));
});

test('the employer cannot make live again a listing T-Placement paused, so nobody new can apply or be offered a place', async () => {
  const e = await employer();
  const listing = await makeLiveListing(e.user, e.org, { places: 5 });
  const applicant = await student();
  const application = await rpc(applicant, 'apply_to_listing', { p_listing_id: listing });

  await setListingStatus(id.admin, listing, 'paused');
  for (const who of [e.user, e.member]) {
    assert.deepEqual(await told(who, 'listing_paused'), [{ listing_id: listing }]);
    await assert.rejects(setListingStatus(who, listing, 'live'), refused('P0001', HELD));
  }
  assert.equal(await listingStatus(listing), 'paused');
  await assert.rejects(rpc(e.user, 'set_application_status', { p_application_id: application, p_status: 'offered' }),
    refused('P0001', /^You can only make an offer while the listing is live\.$/));
  await assert.rejects(rpc(await student(), 'apply_to_listing', { p_listing_id: listing }),
    refused('P0001', /^This placement is not open for applications\.$/));
  assert.deepEqual(await ownerRows('select id from public.placements where listing_id = $1', [listing]), []);
  // Pausing it again changes nothing.
  for (const who of [id.admin, e.user]) {
    await assert.rejects(setListingStatus(who, listing, 'paused'), refused('P0001', /^This listing is already paused\.$/));
  }
});

test('T-Placement can take over a pause the employer made', async () => {
  const e = await employer();
  const listing = await makeLiveListing(e.user, e.org);
  await setListingStatus(e.member, listing, 'paused');
  assert.equal(await held(listing), false);
  assert.deepEqual(await told(e.user, 'listing_paused'), []);

  await setListingStatus(id.admin, listing, 'paused');
  assert.equal(await held(listing), true);
  assert.equal(await listingStatus(listing), 'paused');
  assert.deepEqual(await told(e.user, 'listing_paused'), [{ listing_id: listing }]);
  await assert.rejects(setListingStatus(e.user, listing, 'live'), refused('P0001', HELD));
});

test('only T-Placement makes it live again; the employer is told, and has the listing back', async () => {
  const e = await employer();
  const listing = await makeLiveListing(e.user, e.org);
  await setListingStatus(id.admin, listing, 'paused');

  await setListingStatus(id.admin, listing, 'live');
  assert.equal(await listingStatus(listing), 'live');
  assert.equal(await held(listing), false);
  for (const who of [e.user, e.member]) {
    assert.deepEqual(await told(who, 'listing_pause_lifted'), [{ listing_id: listing }]);
  }
  // The employer's own pause works as before.
  await setListingStatus(e.member, listing, 'paused');
  await setListingStatus(e.user, listing, 'live');
  assert.equal(await listingStatus(listing), 'live');
  // Making it live again still needs everything a live listing needs.
  await setListingStatus(id.admin, listing, 'paused');
  await setOrganisationStatus(id.admin, e.org, 'suspended', 'Under review.');
  await assert.rejects(setListingStatus(id.admin, listing, 'live'),
    refused('P0001', /^This employer is not verified, so its listing cannot go live\.$/));
  assert.equal(await listingStatus(listing), 'paused');
});

test('T-Placement still cannot publish a draft or a listing the employer paused', async () => {
  const e = await employer();
  const draft = await makeListing(e.user, e.org);
  const own = await makeLiveListing(e.user, e.org);
  await setListingStatus(e.user, own, 'paused');
  await assert.rejects(setListingStatus(id.admin, draft, 'live'), refused('42501', ONLY_EMPLOYER));
  await assert.rejects(setListingStatus(id.admin, own, 'live'), refused('42501', ONLY_EMPLOYER));
  assert.equal(await listingStatus(draft), 'draft');
  assert.equal(await listingStatus(own), 'paused');
});

test('the employer can still change and close the listing, and the pause goes when the listing closes', async () => {
  const e = await employer();
  const listing = await makeLiveListing(e.user, e.org);
  await setListingStatus(id.admin, listing, 'paused');
  assert.equal(await count(e.user, "update public.listings set title = 'Maintenance placement' where id = $1", [listing]), 1);
  await setListingStatus(e.member, listing, 'closed');
  assert.equal(await listingStatus(listing), 'closed');
  assert.equal(await held(listing), false);

  // A listing that fills up when its places are lowered closes, and the pause goes with it.
  const full = await makeLiveListing(e.user, e.org, { places: 2 });
  await placeStudent(await student(), e.user, full);
  await setListingStatus(id.admin, full, 'paused');
  assert.equal(await count(e.user, 'update public.listings set places = 1 where id = $1', [full]), 1);
  assert.deepEqual((await ownerRows('select status, closed_because_full from public.listings where id = $1', [full]))[0],
    { status: 'closed', closed_because_full: true });
  assert.equal(await held(full), false);
});

test('a listing T-Placement paused stays paused through a suspension; those the suspension paused come back to the employer', async () => {
  const e = await employer();
  const paused = await makeLiveListing(e.user, e.org);
  const other = await makeLiveListing(e.user, e.org);
  await setListingStatus(id.admin, paused, 'paused');
  await setOrganisationStatus(id.admin, e.org, 'suspended', 'Under review.');
  assert.equal(await listingStatus(other), 'paused');
  await setOrganisationStatus(id.admin, e.org, 'verified');

  await setListingStatus(e.user, other, 'live');
  assert.equal(await listingStatus(other), 'live');
  await assert.rejects(setListingStatus(e.user, paused, 'live'), refused('P0001', HELD));
  assert.equal(await held(paused), true);
});

test('only the employer and T-Placement can see that T-Placement paused a listing, and nobody writes it directly', async () => {
  const e = await employer();
  const listing = await makeLiveListing(e.user, e.org);
  const applicant = await student();
  await rpc(applicant, 'apply_to_listing', { p_listing_id: listing });
  const rival = await employer();
  await setListingStatus(id.admin, listing, 'paused');

  for (const who of [e.user, e.member, id.admin]) {
    assert.equal((await rows(who, 'select listing_id from public.listing_pauses where listing_id = $1', [listing])).length, 1);
  }
  for (const who of [applicant, id.tutor, rival.user]) {
    assert.deepEqual(await rows(who, 'select listing_id from public.listing_pauses where listing_id = $1', [listing]), []);
  }
  // The student who applied still reads the listing, paused.
  assert.equal((await rows(applicant, 'select status from public.listings where id = $1', [listing]))[0].status, 'paused');

  const other = await makeLiveListing(e.user, e.org);
  for (const who of [e.user, id.admin]) {
    await assert.rejects(rows(who, 'delete from public.listing_pauses where listing_id = $1', [listing]), refused('42501', /permission denied/));
    await assert.rejects(rows(who, 'insert into public.listing_pauses (listing_id) values ($1)', [other]), refused('42501', /permission denied/));
    await assert.rejects(rows(who, 'update public.listing_pauses set paused_at = now() where listing_id = $1', [listing]), refused('42501', /permission denied/));
  }
  assert.equal(await held(listing), true);
});

test('T-Placement pausing at the moment the employer publishes: whichever lands first, the listing ends up paused by T-Placement', async () => {
  const pause = (listing) => ({ user: id.admin, ...call('set_listing_status', { p_listing_id: listing, p_status: 'paused' }) });
  const publish = (user, listing) => ({ user, ...call('set_listing_status', { p_listing_id: listing, p_status: 'live' }) });

  // T-Placement takes over the employer's pause first: publishing waits for it, sees it and is refused.
  const a = await employer();
  const first = await makeLiveListing(a.user, a.org);
  await setListingStatus(a.user, first, 'paused');
  const refusedPublish = await overlap(pause(first), publish(a.user, first));
  assert.equal(refusedPublish.error?.code, 'P0001');
  assert.match(refusedPublish.error.message, HELD);
  assert.equal(await listingStatus(first), 'paused');
  assert.equal(await held(first), true);

  // Publishing lands first: T-Placement's pause waits for it, then pauses the live listing.
  const b = await employer();
  const second = await makeLiveListing(b.user, b.org);
  await setListingStatus(b.user, second, 'paused');
  const pausing = await overlap(publish(b.user, second), pause(second));
  assert.equal(pausing.error, undefined);
  assert.equal(await listingStatus(second), 'paused');
  assert.equal(await held(second), true);
});
