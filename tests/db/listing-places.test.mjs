// A closed listing stays as it was, a placement keeps the terms that were agreed, and a
// place given up before the placement started can be filled again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, rpc, ownerRows, refused, makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer,
  makeLiveListing, setListingStatus, listingStatus, placeStudent,
} from './helpers.mjs';

const id = {};
let n = 0;
const student = () => makeStudent(`learner${n += 1}@listing-places.example.test`, id.college.org);
const apply = (who, listing) => rpc(who, 'apply_to_listing', { p_listing_id: listing });
const offer = (application) =>
  rpc(id.employer.user, 'set_application_status', { p_application_id: application, p_status: 'offered' });
const accept = (who, application) => rpc(who, 'accept_offer', { p_application_id: application });
const applicationStatus = async (application) =>
  (await ownerRows('select status from public.applications where id = $1', [application]))[0].status;
const listingRow = async (listing) =>
  (await ownerRows('select status, places, closed_because_full from public.listings where id = $1', [listing]))[0];
const reopenedNotices = async (listing) =>
  (await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'listing_reopened' and payload ->> 'listing_id' = $2",
    [id.employer.user, listing])).length;

test('setup: a college and a verified employer', async () => {
  id.admin = await makeAdmin('listing-places-admin@example.test');
  id.college = await makeCollege('Listing Places College', 'listing-places.example.test', 'staff@listing-places.example.test');
  id.employer = await makeVerifiedEmployer('listing-places-boss@example.test', 'Listing Places Ltd', id.admin);
});

test('a closed listing cannot be changed, by its employer or by anyone else', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  const { placement } = await placeStudent(await student(), id.employer.user, listing);
  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  assert.equal(await listingStatus(listing), 'closed');

  const edits = [
    ["title = 'Evening work at the owner''s home'", []],
    ["address_line1 = '99 Private Lane', town = 'Elsewhere', postcode = 'ZZ99 9ZZ'", []],
    ['start_date = null, end_date = null', []],
    ['hours_total = 2000', []],
    ['places = 3', []],
    ["description = 'x'", []],
  ];
  for (const [change] of edits) {
    await assert.rejects(
      rows(id.employer.user, `update public.listings set ${change} where id = $1 returning id`, [listing]),
      refused('P0001', /A closed listing cannot be changed\./), change);
    await assert.rejects(
      ownerRows(`update public.listings set ${change} where id = $1`, [listing]),
      refused('P0001', /A closed listing cannot be changed\./), `${change} (as the database owner)`);
  }
  // Closed is final at the table too, not only in set_listing_status.
  await assert.rejects(
    ownerRows("update public.listings set status = 'live' where id = $1", [listing]),
    refused('P0001', /A listing cannot go from closed to live\./));
  await assert.rejects(setListingStatus(id.employer.user, listing, 'live'), refused('P0001', /A listing cannot go from closed to live\./));

  const [seen] = await rows(id.college.staff,
    'select l.title, l.places from public.placements p join public.listings l on l.id = p.listing_id where p.id = $1', [placement]);
  assert.deepEqual(seen, { title: 'Electrical engineering placement', places: 1 });
});

test('places cannot go below the number of students who have accepted one', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 3 });
  const [s1, s2, s3] = [await student(), await student(), await student()];
  const [a1, a2, a3] = [await apply(s1, listing), await apply(s2, listing), await apply(s3, listing)];
  for (const a of [a1, a2, a3]) await offer(a);
  await accept(s1, a1);
  await accept(s2, a2);

  await assert.rejects(
    rows(id.employer.user, 'update public.listings set places = 1 where id = $1 returning id', [listing]),
    refused('P0001', /^2 students have already accepted a place\. Enter 2 or more\.$/));
  assert.deepEqual(await listingRow(listing), { status: 'live', places: 3, closed_because_full: false });

  // Lowering it to the number taken fills the listing, so it closes as it would have when
  // the last place was accepted.
  assert.equal(await count(id.employer.user, 'update public.listings set places = 2 where id = $1', [listing]), 1);
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 2, closed_because_full: true });
  await assert.rejects(accept(s3, a3), refused('P0001', /no longer open/));
  await assert.rejects(apply(await student(), listing), refused('P0001', /not open for applications/));
});

test('only students who still hold a place count, and one is counted in the singular', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 3 });
  await placeStudent(await student(), id.employer.user, listing);
  await placeStudent(await student(), id.employer.user, listing);
  const application = await ownerRows("select id from public.applications where listing_id = $1 and status = 'accepted' limit 1", [listing]);
  const [gone] = await ownerRows('select id, student_id from public.placements where application_id = $1', [application[0].id]);
  await rpc(gone.student_id, 'set_placement_status', { p_placement_id: gone.id, p_status: 'cancelled' });
  await assert.rejects(
    rows(id.employer.user, 'update public.listings set places = 0 where id = $1 returning id', [listing]),
    refused('P0001', /^1 student has already accepted a place\. Enter 1 or more\.$/));
  assert.equal(await count(id.employer.user, 'update public.listings set places = 2 where id = $1', [listing]), 1);
  assert.equal(await listingStatus(listing), 'live');
});

test('the placement keeps what was agreed when the advert is edited afterwards', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, {
    places: 2, address_line1: '1 Factory Road', town: 'Bedford', postcode: 'MK42 9AA', remote_mode: 'on_site', pattern: 'block',
  });
  const { placement } = await placeStudent(await student(), id.employer.user, listing);
  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  const agreed = async () => (await rows(id.college.staff,
    `select role_title, description, address_line1, town, postcode, remote_mode, pattern, hours_target
     from public.placements where id = $1`, [placement]))[0];
  const before = await agreed();
  assert.equal(before.address_line1, '1 Factory Road');
  assert.equal(before.town, 'Bedford');
  assert.equal(before.postcode, 'MK42 9AA');
  assert.equal(before.remote_mode, 'on_site');
  assert.equal(before.pattern, 'block');
  assert.match(before.description, /maintenance engineers/);

  // The listing is still live with a place left, so the employer may edit it.
  assert.equal(await count(id.employer.user,
    `update public.listings set title = 'Evening work at the owner''s home', address_line1 = '99 Private Lane',
       town = 'Elsewhere', postcode = 'ZZ99 9ZZ', remote_mode = 'remote', pattern = 'day_release', hours_total = 2000,
       description = 'Something else altogether, written after the college had approved the placement.'
     where id = $1`, [listing]), 1);
  assert.deepEqual(await agreed(), before);
});

test('a placement a student found themselves has no listing terms', async () => {
  const learner = await student();
  const placement = await rpc(learner, 'log_self_found_placement', {
    p_role_title: 'Workshop assistant', p_start_date: '2027-02-01', p_end_date: '2027-03-01',
    p_employer_name: 'Family Friend Ltd', p_employer_email: 'owner@family-friend.example.test',
  });
  const [row] = await ownerRows('select description, address_line1, remote_mode from public.placements where id = $1', [placement]);
  assert.deepEqual(row, { description: null, address_line1: null, remote_mode: null });
});

test('a place the student gives up before approval can be filled again', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  const [s1, s2] = [await student(), await student()];
  const [a1, a2] = [await apply(s1, listing), await apply(s2, listing)];
  await offer(a1);
  await offer(a2);
  const placement = await accept(s1, a1);
  assert.equal(await listingStatus(listing), 'closed');

  await rpc(s1, 'set_placement_status', { p_placement_id: placement, p_status: 'cancelled' });
  assert.equal(await applicationStatus(a1), 'withdrawn');
  assert.deepEqual(await listingRow(listing), { status: 'paused', places: 1, closed_because_full: false });
  assert.equal(await reopenedNotices(listing), 1);

  // Nothing goes back on show by itself: the employer publishes it again.
  await assert.rejects(accept(s2, a2), refused('P0001', /no longer open/));
  await setListingStatus(id.employer.user, listing, 'live');
  await accept(s2, a2);
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 1, closed_because_full: true });
  assert.equal(await applicationStatus(a2), 'accepted');

  // The first student's application is over: it cannot be offered or accepted again.
  await assert.rejects(offer(a1), refused('P0001', /cannot go from withdrawn to offered/));
  await assert.rejects(apply(s1, listing), refused('P0001', /not open for applications|already applied/));
});

test('a place the college refuses can be filled again', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  const { application, placement } = await placeStudent(await student(), id.employer.user, listing);
  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: 'The dates clash with exams.' });
  assert.equal(await applicationStatus(application), 'withdrawn');
  assert.deepEqual(await listingRow(listing), { status: 'paused', places: 1, closed_because_full: false });
  assert.equal(await reopenedNotices(listing), 1);

  const next = await student();
  await setListingStatus(id.employer.user, listing, 'live');
  await placeStudent(next, id.employer.user, listing);
  assert.equal(await listingStatus(listing), 'closed');
});

test('a listing with places left just has one more', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 2 });
  const { application, placement } = await placeStudent(await student(), id.employer.user, listing);
  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: 'Not suitable.' });
  assert.equal(await applicationStatus(application), 'withdrawn');
  assert.deepEqual(await listingRow(listing), { status: 'live', places: 2, closed_because_full: false });
  assert.equal(await reopenedNotices(listing), 0);
  await placeStudent(await student(), id.employer.user, listing);
  await placeStudent(await student(), id.employer.user, listing);
  assert.equal(await listingStatus(listing), 'closed');
});

test('a listing the employer closed stays closed when a place comes free', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 2 });
  const learner = await student();
  const { application, placement } = await placeStudent(learner, id.employer.user, listing);
  await setListingStatus(id.employer.user, listing, 'closed');
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 2, closed_because_full: false });

  await rpc(learner, 'set_placement_status', { p_placement_id: placement, p_status: 'cancelled' });
  assert.equal(await applicationStatus(application), 'withdrawn');
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 2, closed_because_full: false });
  assert.equal(await reopenedNotices(listing), 0);
});

test('closing a full listing again keeps it closed for good', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  const learner = await student();
  const { placement } = await placeStudent(learner, id.employer.user, listing);
  assert.equal(await listingStatus(listing), 'closed');

  await setListingStatus(id.admin, listing, 'closed');
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 1, closed_because_full: false });
  const closedNotices = await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'listing_closed' and payload ->> 'listing_id' = $2",
    [id.employer.user, listing]);
  assert.equal(closedNotices.length, 1);
  await assert.rejects(setListingStatus(id.admin, listing, 'closed'), refused('P0001', /This listing is already closed\./));

  await rpc(learner, 'set_placement_status', { p_placement_id: placement, p_status: 'cancelled' });
  assert.equal(await listingStatus(listing), 'closed');
  assert.equal(await reopenedNotices(listing), 0);
});

test('a placement that ends early keeps its place', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  const { application, placement } = await placeStudent(await student(), id.employer.user, listing);
  await rpc(id.college.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.employer.user, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await rpc(id.employer.user, 'set_placement_status', { p_placement_id: placement, p_status: 'ended_early', p_reason: 'The student moved away.' });
  assert.equal(await applicationStatus(application), 'accepted');
  assert.deepEqual(await listingRow(listing), { status: 'closed', places: 1, closed_because_full: true });
});

test('users cannot write the marker or the copied terms themselves', async () => {
  const listing = await makeLiveListing(id.employer.user, id.employer.org, { places: 1 });
  await assert.rejects(
    rows(id.employer.user, 'update public.listings set closed_because_full = true where id = $1', [listing]),
    /permission denied/);
  const { placement } = await placeStudent(await student(), id.employer.user, listing);
  await assert.rejects(
    rows(id.employer.user, "update public.placements set address_line1 = 'Somewhere else' where id = $1", [placement]),
    /permission denied/);
});
