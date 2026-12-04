// Listings: status changes go through set_listing_status, and the publishing checks hold
// for as long as a listing is live.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  asOwner, rows, count, ownerRows, rpc, call, overlap, refused, daysFromToday,
  makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation,
  makeVerifiedEmployer, setOrganisationStatus,
  makeListing, makeLiveListing, setListingStatus, listingStatus,
} from './helpers.mjs';

const id = {};
let employers = 0;

const freshEmployer = () => {
  employers += 1;
  return makeVerifiedEmployer(`listings-employer${employers}@example.test`, `Listings Employer ${employers} Ltd`, id.admin);
};
const seenBy = async (user, listing) =>
  (await rows(user, 'select id from public.listings where id = $1', [listing])).length === 1;
const notesFor = async (user, kind) =>
  (await rows(user, 'select payload from public.notifications where kind = $1 order by created_at', [kind])).map((n) => n.payload);

// Time passing: change a row behind the triggers' backs, as if the date had moved on.
const withoutTriggers = (text, params) => asOwner(async (q) => {
  await q('begin');
  await q("set local session_replication_role = 'replica'");
  await q(text, params);
  await q('commit');
});

const NOT_VERIFIED = /^Listings can only go live once your organisation is verified\.$/;

test('setup: a verified employer with a colleague, a rival, a newcomer, a college and a student', async () => {
  id.admin = await makeAdmin('listings-admin@example.test');
  ({ user: id.boss, org: id.org } = await makeVerifiedEmployer('listings-boss@example.test', 'Listings Ltd', id.admin));
  id.colleague = await joinOrganisation('listings-colleague@example.test', id.org, 'member');
  ({ user: id.rival, org: id.rivalOrg } = await makeVerifiedEmployer('listings-rival@example.test', 'Listings Rival Ltd', id.admin));
  ({ user: id.newcomer, org: id.newOrg } = await makeEmployer('listings-new@example.test', 'Not Yet Verified Ltd'));
  ({ org: id.college, staff: id.staff } = await makeCollege('Listings College', 'listings-college.example.test', 'staff@listings-college.example.test'));
  id.student = await makeStudent('student@listings-college.example.test', id.college);
});

test('new listings are drafts, and status cannot be written to the table', async () => {
  const listing = await makeListing(id.boss, id.org);
  assert.equal(await listingStatus(listing), 'draft');
  for (const status of ['draft', 'live', 'paused', 'closed']) {
    await assert.rejects(makeListing(id.boss, id.org, { status }), /permission denied/, `insert as ${status}`);
    await assert.rejects(rows(id.boss, 'update public.listings set status = $2 where id = $1', [listing, status]), /permission denied/, `update to ${status}`);
  }
  await assert.rejects(rows(id.boss, "update public.listings set title = 'Sneaky', status = 'live' where id = $1", [listing]), /permission denied/);
  await assert.rejects(rows(id.boss, 'update public.listings set published_at = now() where id = $1', [listing]), /permission denied/);
  await assert.rejects(rows(id.boss, 'update public.listings set employer_id = $2 where id = $1', [listing, id.rivalOrg]), /permission denied/);
  const [grants] = await ownerRows(
    `select has_column_privilege('authenticated', 'public.listings', 'status', 'INSERT') as can_insert,
            has_column_privilege('authenticated', 'public.listings', 'status', 'UPDATE') as can_update,
            has_column_privilege('authenticated', 'public.listings', 'status', 'SELECT') as can_select`);
  assert.deepEqual(grants, { can_insert: false, can_update: false, can_select: true });
  assert.equal(await listingStatus(listing), 'draft');
});

test('any member of the employer publishes a draft, and students then see it', async () => {
  const listing = await makeListing(id.boss, id.org);
  assert.equal(await seenBy(id.student, listing), false);
  await setListingStatus(id.colleague, listing, 'live');
  const [row] = await ownerRows('select status, published_at from public.listings where id = $1', [listing]);
  assert.equal(row.status, 'live');
  assert.ok(row.published_at);
  assert.equal(await seenBy(id.student, listing), true);
});

test('a listing only moves along the allowed steps, and closed is final', async () => {
  const listing = await makeListing(id.boss, id.org);
  const cannot = (from, to) => assert.rejects(setListingStatus(id.boss, listing, to),
    refused('P0001', new RegExp(`^A listing cannot go from ${from} to ${to}\\.$`)), `${from} to ${to}`);
  const already = (status, words) => assert.rejects(setListingStatus(id.boss, listing, status),
    refused('P0001', new RegExp(`^This listing is already ${words}\\.$`)));

  await already('draft', 'a draft');
  await cannot('draft', 'paused');
  await cannot('draft', 'closed');
  await setListingStatus(id.boss, listing, 'live');

  await already('live', 'live');
  await cannot('live', 'draft');
  await setListingStatus(id.boss, listing, 'paused');
  const [{ published_at: firstPublished }] = await ownerRows('select published_at from public.listings where id = $1', [listing]);

  await already('paused', 'paused');
  await cannot('paused', 'draft');
  await setListingStatus(id.boss, listing, 'live');
  const [{ published_at: republished }] = await ownerRows('select published_at from public.listings where id = $1', [listing]);
  assert.deepEqual(republished, firstPublished, 'the first publishing date is kept');
  await setListingStatus(id.boss, listing, 'paused');
  await setListingStatus(id.boss, listing, 'closed');

  await already('closed', 'closed');
  for (const to of ['draft', 'live', 'paused']) await cannot('closed', to);
  assert.equal(await listingStatus(listing), 'closed');

  const other = await makeLiveListing(id.boss, id.org);
  await setListingStatus(id.boss, other, 'closed');
  assert.equal(await listingStatus(other), 'closed');

  await assert.rejects(setListingStatus(id.boss, other, null), refused('P0001', /^Choose a status\.$/));
  await assert.rejects(setListingStatus(id.boss, randomUUID(), 'live'), refused('P0001', /^Listing not found\.$/));
});

test('publishing needs a verified employer and the basics filled in', async () => {
  const unverified = await makeListing(id.newcomer, id.newOrg);
  await assert.rejects(setListingStatus(id.newcomer, unverified, 'live'), refused('P0001', NOT_VERIFIED));

  const description = /^Add a description of at least 50 characters before publishing\.$/;
  const basics = /^Add a route, postcode and start date before publishing\.$/;
  const cases = [
    [{ description: 'Too short.' }, description],
    [{ description: ' '.repeat(80) }, description],
    [{ description: `\n\t${'Short.'.padEnd(20)}${'\n'.repeat(60)}` }, description],
    [{ route_id: null }, basics],
    [{ postcode: null }, basics],
    [{ postcode: '   ' }, basics],
    [{ start_date: null, end_date: null }, basics],
    [{ closing_date: daysFromToday(-2) }, /^The closing date has already passed\.$/],
  ];
  for (const [overrides, message] of cases) {
    const listing = await makeListing(id.boss, id.org, overrides);
    await assert.rejects(setListingStatus(id.boss, listing, 'live'), refused('P0001', message), JSON.stringify(overrides));
    assert.equal(await listingStatus(listing), 'draft');
  }

  // No closing date is fine, and so is one that falls today.
  await makeLiveListing(id.boss, id.org, { closing_date: null });
  const today = await makeListing(id.boss, id.org);
  await rows(id.boss, 'update public.listings set closing_date = current_date where id = $1', [today]);
  await setListingStatus(id.boss, today, 'live');
});

test('the publishing checks keep holding while a listing is live', async () => {
  const listing = await makeLiveListing(id.boss, id.org);
  const edit = (set, params = []) => count(id.colleague, `update public.listings set ${set} where id = $1`, [listing, ...params]);
  const basics = refused('P0001', /^A live listing needs a route, postcode and start date\.$/);

  await assert.rejects(edit("description = 'Gone.'"), refused('P0001', /^A live listing needs a description of at least 50 characters\.$/));
  await assert.rejects(edit('route_id = null'), basics);
  await assert.rejects(edit("postcode = ''"), basics);
  await assert.rejects(edit('start_date = null, end_date = null'), basics);
  await assert.rejects(edit('closing_date = $2', [daysFromToday(-2)]), refused('P0001', /^The closing date has already passed\.$/));

  // Ordinary edits go through.
  assert.equal(await edit("title = 'Maintenance engineering placement', places = 3, closing_date = $2", [daysFromToday(30)]), 1);

  // The closing date passes on its own. Other edits are still fine; the date itself can
  // only be moved to today or later.
  await withoutTriggers('update public.listings set closing_date = current_date - 3 where id = $1', [listing]);
  assert.equal(await edit("title = 'Maintenance placement'"), 1);
  await assert.rejects(edit('closing_date = current_date - 1'), refused('P0001', /^The closing date has already passed\.$/));
  assert.equal(await edit('closing_date = current_date + 7'), 1);

  // While paused (or a draft) anything can be saved, and publishing checks it all again.
  await setListingStatus(id.boss, listing, 'paused');
  assert.equal(await edit("description = '', closing_date = current_date - 1"), 1);
  await assert.rejects(setListingStatus(id.boss, listing, 'live'), refused('P0001', /^Add a description of at least 50 characters before publishing\.$/));
  assert.equal(await edit("description = 'Work alongside our maintenance engineers on panel wiring and testing.'"), 1);
  await assert.rejects(setListingStatus(id.boss, listing, 'live'), refused('P0001', /^The closing date has already passed\.$/));
  assert.equal(await edit('closing_date = null'), 1);
  await setListingStatus(id.boss, listing, 'live');
  assert.equal(await listingStatus(listing), 'live');
});

test('only the employer\'s own members change its listings', async () => {
  const draft = await makeListing(id.boss, id.org);
  const live = await makeLiveListing(id.boss, id.org);
  for (const [who, user] of Object.entries({ 'another employer': id.rival, 'an unverified employer': id.newcomer, 'a student': id.student, 'college staff': id.staff })) {
    // Outsiders cannot see a draft, so for them it does not exist.
    await assert.rejects(setListingStatus(user, draft, 'live'), refused('P0001', /^Listing not found\.$/), who);
    for (const status of ['paused', 'closed', 'live']) {
      await assert.rejects(setListingStatus(user, live, status), refused('42501', /^Only the employer can do that\.$/), `${who}: ${status}`);
    }
    assert.equal(await count(user, "update public.listings set title = 'Defaced' where id = $1", [live]), 0, who);
  }
  await assert.rejects(setListingStatus(null, live, 'paused'), /permission denied/);
  assert.equal(await listingStatus(draft), 'draft');
  assert.equal(await listingStatus(live), 'live');
  // Only drafts can be deleted, and only by the employer.
  assert.equal(await count(id.boss, 'delete from public.listings where id = $1', [live]), 0);
  assert.equal(await count(id.rival, 'delete from public.listings where id = $1', [draft]), 0);
  assert.equal(await count(id.colleague, 'delete from public.listings where id = $1', [draft]), 1);
});

test('T-Placement admins can pause or close any listing, but publish only one they paused', async () => {
  const { user, org } = await freshEmployer();
  const colleague = await joinOrganisation('listings-admin-colleague@example.test', org, 'member');
  const draft = await makeListing(user, org);
  const live = await makeLiveListing(user, org);
  const cannotPublish = refused('42501', /^Only the employer can publish a listing\.$/);

  await assert.rejects(setListingStatus(id.admin, draft, 'live'), cannotPublish);
  await assert.rejects(setListingStatus(id.admin, draft, 'closed'), refused('P0001', /^A listing cannot go from draft to closed\.$/));
  await setListingStatus(id.admin, live, 'paused');
  assert.equal(await listingStatus(live), 'paused');
  // Making it live again is T-Placement's to do, not the employer's (listing-pause.test.mjs).
  await setListingStatus(id.admin, live, 'closed');
  assert.equal(await listingStatus(live), 'closed');
  const second = await makeLiveListing(user, org);
  await setListingStatus(id.admin, second, 'closed');

  // The employer is told when T-Placement does it, not when a colleague does.
  const mine = await makeLiveListing(user, org);
  await setListingStatus(colleague, mine, 'paused');
  await setListingStatus(user, mine, 'closed');
  for (const member of [user, colleague]) {
    assert.deepEqual(await notesFor(member, 'listing_paused'), [{ listing_id: live }]);
    assert.deepEqual(await notesFor(member, 'listing_closed'), [{ listing_id: live }, { listing_id: second }]);
  }
  assert.deepEqual(await notesFor(id.admin, 'listing_closed'), []);
});

test('a suspended employer\'s listings come down and stay down until it is verified again', async () => {
  const { user, org } = await freshEmployer();
  const live = await makeLiveListing(user, org);
  const draft = await makeListing(user, org);
  await setOrganisationStatus(id.admin, org, 'suspended', 'Under review');
  assert.equal(await listingStatus(live), 'paused');
  assert.equal(await seenBy(id.student, live), false);
  await assert.rejects(setListingStatus(user, live, 'live'), refused('P0001', NOT_VERIFIED));
  await assert.rejects(setListingStatus(user, draft, 'live'), refused('P0001', NOT_VERIFIED));
  // It can still close its own listings.
  await setListingStatus(user, live, 'closed');

  await setOrganisationStatus(id.admin, org, 'verified');
  await setListingStatus(user, draft, 'live');
  assert.equal(await seenBy(id.student, draft), true);

  // Back to pending without a suspension: the listing is hidden, and cannot be edited as
  // a live listing until the employer is verified again.
  await setOrganisationStatus(id.admin, org, 'pending');
  assert.equal(await listingStatus(draft), 'live');
  assert.equal(await seenBy(id.student, draft), false);
  await assert.rejects(count(user, "update public.listings set title = 'Edited while pending' where id = $1", [draft]),
    refused('P0001', /^Listings can only be live while your organisation is verified\.$/));
  await setListingStatus(user, draft, 'paused');
  // Paused, it still cannot be changed, because the students who applied read it
  // (on-hold.test.mjs). Once verified again, it can.
  await assert.rejects(count(user, "update public.listings set title = 'Edited while paused' where id = $1", [draft]),
    refused('P0001', /^Your listings cannot be changed while your organisation is not verified\. Contact T-Placement\.$/));
  await assert.rejects(setListingStatus(user, draft, 'live'), refused('P0001', NOT_VERIFIED));
  await setOrganisationStatus(id.admin, org, 'verified');
  assert.equal(await count(user, "update public.listings set title = 'Edited once verified again' where id = $1", [draft]), 1);
});

test('publishing at the very moment the employer is suspended never leaves a live listing', async () => {
  const suspend = (org) => ({ user: id.admin, ...call('admin_set_organisation_status', { p_organisation_id: org, p_status: 'suspended', p_note: 'Under review' }) });
  const publish = (user, listing) => ({ user, ...call('set_listing_status', { p_listing_id: listing, p_status: 'live' }) });

  // The suspension lands first: publishing waits for it, sees it and is refused.
  const a = await freshEmployer();
  const first = await makeListing(a.user, a.org);
  const refusedPublish = await overlap(suspend(a.org), publish(a.user, first));
  assert.equal(refusedPublish.error?.code, 'P0001');
  assert.match(refusedPublish.error.message, NOT_VERIFIED);
  assert.equal(await listingStatus(first), 'draft');

  // Publishing lands first: the suspension waits for it, then pauses the new listing too.
  const b = await freshEmployer();
  const second = await makeListing(b.user, b.org);
  const suspension = await overlap(publish(b.user, second), suspend(b.org));
  assert.equal(suspension.error, undefined);
  assert.equal(await listingStatus(second), 'paused');
});

test('two status changes at the same moment are taken one after the other', async () => {
  const { user, org } = await freshEmployer();
  const listing = await makeLiveListing(user, org);
  const second = await overlap(
    { user: id.admin, ...call('set_listing_status', { p_listing_id: listing, p_status: 'closed' }) },
    { user, ...call('set_listing_status', { p_listing_id: listing, p_status: 'paused' }) },
  );
  assert.equal(second.error?.code, 'P0001');
  assert.match(second.error.message, /^A listing cannot go from closed to paused\.$/);
  assert.equal(await listingStatus(listing), 'closed');

  // The last place is taken while the employer is pausing the listing: it stays closed.
  // (An offer can only be accepted while the listing is live.)
  const filling = await makeLiveListing(user, org);
  const application = await rpc(id.student, 'apply_to_listing', { p_listing_id: filling });
  await rpc(user, 'set_application_status', { p_application_id: application, p_status: 'offered' });
  const pausing = await overlap(
    { user: id.student, ...call('accept_offer', { p_application_id: application }) },
    { user, ...call('set_listing_status', { p_listing_id: filling, p_status: 'paused' }) },
  );
  assert.match(pausing.error?.message ?? '', /^A listing cannot go from closed to paused\.$/);
  assert.equal(await listingStatus(filling), 'closed');
});

test('the publishing checks apply to trusted database roles too', async () => {
  const empty = await makeListing(id.boss, id.org, { description: '' });
  await assert.rejects(ownerRows("update public.listings set status = 'live' where id = $1", [empty]), refused('P0001', /at least 50 characters/));
  const unverified = await makeListing(id.newcomer, id.newOrg);
  await assert.rejects(ownerRows("update public.listings set status = 'live' where id = $1", [unverified]), refused('P0001', NOT_VERIFIED));
  await assert.rejects(ownerRows(
    "insert into public.listings (employer_id, title, status) values ($1, 'Inserted live', 'live')", [id.newOrg]), refused('P0001', NOT_VERIFIED));
});
