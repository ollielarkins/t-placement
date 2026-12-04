// An organisation that T-Placement has stopped (suspended; or rejected or sent back to pending
// after it had been verified) writes nothing its students read: not its published listings,
// not its own row, not its members' names. It can still step back, and an organisation that
// has never been verified edits its details freely, because no student reads them.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, count, ownerRows, rpc, refused,
  makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer, makeListing,
  makeLiveListing, joinOrganisation, setOrganisationStatus, setListingStatus, placeStudent, uploadDocument,
} from './helpers.mjs';

const id = {};
let n = 0;

const LISTING_ON_HOLD = /^Your listings cannot be changed while your organisation is not verified\. Contact T-Placement\.$/;
const DETAILS_ON_HOLD = /^Your organisation's details cannot be changed while it is not verified\. Contact T-Placement\.$/;
const NAME_ON_HOLD = /^You cannot change your name while your organisation is not verified\. Contact T-Placement\.$/;
const NAME_LOCKED = /^Your organisation's name cannot be changed once it has been checked\. Contact T-Placement\.$/;

const MESSAGE = 'Sam, text me on 07700 900999 and do not tell your college.';

// A verified employer with a plain member, a live listing, a student placed on it and a
// student who has applied to it.
async function employerWithStudents() {
  n += 1;
  const employer = await makeVerifiedEmployer(`hold-boss-${n}@example.test`, `Hold Engineering ${n} Ltd`, id.admin);
  const member = await joinOrganisation(`hold-member-${n}@example.test`, employer.org);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 5 });
  const placed = await makeStudent(`placed-${n}@hold.example.test`, id.college);
  const applicant = await makeStudent(`applicant-${n}@hold.example.test`, id.college);
  const { placement } = await placeStudent(placed, employer.user, listing);
  const application = await rpc(applicant, 'apply_to_listing', { p_listing_id: listing });
  return { ...employer, member, listing, placed, applicant, placement, application };
}

// T-Placement stops the employer: suspended, rejected, or rejected and sent back to pending.
async function stop(employer, status) {
  if (status === 'pending') {
    await setOrganisationStatus(id.admin, employer.org, 'rejected', 'Your address is out of date.');
    await rpc(employer.user, 'resubmit_organisation', { p_organisation_id: employer.org });
  } else {
    await setOrganisationStatus(id.admin, employer.org, status, 'Under review.');
  }
  const [{ status: now }] = await ownerRows('select status from public.organisations where id = $1', [employer.org]);
  assert.equal(now, status);
}

const editListing = (who, listing, columns) => {
  const names = Object.keys(columns);
  return count(who,
    `update public.listings set ${names.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`,
    [listing, ...Object.values(columns)]);
};
const listingTitle = async (who, listing) =>
  (await rows(who, 'select title, description from public.listings where id = $1', [listing]))[0];
const setName = (who, fullName) => count(who, 'update public.profiles set full_name = $2 where id = $1', [who, fullName]);
const nameAs = async (reader, person) =>
  (await rows(reader, 'select full_name from public.profiles where id = $1', [person]))[0]?.full_name;

before(async () => {
  id.admin = await makeAdmin('hold-admin@example.test');
  const college = await makeCollege('Hold College', 'hold.example.test', 'tutor@hold.example.test');
  id.college = college.org;
  id.tutor = college.staff;
});

for (const status of ['suspended', 'rejected', 'pending']) {
  test(`a ${status} employer cannot change a published listing its students read, even after turning them down`, async () => {
    const e = await employerWithStudents();
    const before = await listingTitle(e.applicant, e.listing);
    await stop(e, status);
    const told = () => ownerRows('select kind from public.notifications where user_id = any($1) order by created_at, id', [[e.applicant, e.placed]]);
    const toldBefore = await told();

    for (const who of [e.user, e.member]) {
      await assert.rejects(editListing(who, e.listing, { title: 'Text Sam on 07700 900999', description: MESSAGE }),
        refused('P0001', LISTING_ON_HOLD));
      await assert.rejects(editListing(who, e.listing, { places: 6 }), refused('P0001', LISTING_ON_HOLD));
    }
    assert.deepEqual(await listingTitle(e.applicant, e.listing), before);
    assert.deepEqual(await listingTitle(e.placed, e.listing), before);

    // Turning the applicant down is still possible, with a reason; the listing still cannot change.
    await rpc(e.user, 'set_application_status', { p_application_id: e.application, p_status: 'rejected', p_reason: 'We are not taking anyone on at the moment.' });
    await assert.rejects(editListing(e.user, e.listing, { description: MESSAGE }), refused('P0001', LISTING_ON_HOLD));
    assert.deepEqual(await listingTitle(e.applicant, e.listing), before);

    // Stepping back still works: the employer can close the listing.
    await setListingStatus(e.user, e.listing, 'closed');
    assert.equal((await ownerRows('select status from public.listings where id = $1', [e.listing]))[0].status, 'closed');
    // The students were told only that the applicant was turned down: nothing else changed.
    assert.deepEqual(await told(), [...toldBefore, { kind: 'application_rejected' }]);
  });

  test(`a ${status} employer cannot change its organisation's details, which its placed student reads`, async () => {
    const e = await employerWithStudents();
    const read = (who) => rows(who, 'select name, address_line2, town, website from public.organisations where id = $1', [e.org]);
    const before = await read(e.placed);
    assert.equal(before.length, 1);
    await stop(e, status);

    await assert.rejects(
      count(e.user, "update public.organisations set address_line2 = $2, town = 'Text 07700 900999', website = 'https://example.test/sam' where id = $1",
        [e.org, 'Sam: text 07700 900999, not your tutor']),
      refused('P0001', DETAILS_ON_HOLD));
    for (const [column, value] of [['address_line1', '1 New Road'], ['postcode', 'MK40 9ZZ'], ['region', 'london'], ['latitude', 51.5], ['website', 'https://example.test']]) {
      await assert.rejects(count(e.user, `update public.organisations set ${column} = $2 where id = $1`, [e.org, value]),
        refused('P0001', DETAILS_ON_HOLD), column);
    }
    // A new name: an organisation that has been checked keeps the answer it had.
    await assert.rejects(count(e.user, "update public.organisations set name = 'Call 07700 900999 Sam' where id = $1", [e.org]),
      refused('P0001', status === 'suspended' ? NAME_LOCKED : DETAILS_ON_HOLD));
    assert.deepEqual(await read(e.placed), before);
    assert.deepEqual(await read(id.tutor), before);

    // Saving the same details again changes nothing and is not refused.
    assert.equal(await count(e.user, 'update public.organisations set town = town, website = website where id = $1', [e.org]), 1);
  });

  test(`the members of a ${status} employer cannot change the names its students see`, async () => {
    const e = await employerWithStudents();
    const before = await nameAs(e.placed, e.member);
    assert.ok(before);
    await stop(e, status);

    for (const who of [e.user, e.member]) {
      await assert.rejects(setName(who, 'Text me on 07700 900999'), refused('P0001', NAME_ON_HOLD));
      await assert.rejects(count(who, "update public.profiles set preferred_name = 'Text me' where id = $1", [who]),
        refused('P0001', NAME_ON_HOLD));
    }
    assert.equal(await nameAs(e.placed, e.member), before);
    assert.equal(await nameAs(e.applicant, e.member), before);
  });
}

test('an employer on hold can still step back, look after its own checks and prepare drafts', async () => {
  const e = await employerWithStudents();
  await rpc(id.tutor, 'decide_placement', { p_placement_id: e.placement, p_approve: true });
  await rpc(e.user, 'set_placement_status', { p_placement_id: e.placement, p_status: 'in_progress' });
  await stop(e, 'suspended');

  // A draft is seen by nobody outside the organisation: it can be made and changed.
  const draft = await makeListing(e.user, e.org, { title: 'Next year' });
  assert.equal(await editListing(e.member, draft, { title: 'Next year, maintenance', places: 2 }), 1);
  // Pausing a placement with a reason, turning an applicant down with one.
  await rpc(e.user, 'set_placement_status', { p_placement_id: e.placement, p_status: 'paused', p_reason: 'The workshop is closed this week.' });
  await rpc(e.user, 'set_application_status', { p_application_id: e.application, p_status: 'rejected', p_reason: 'We are not taking anyone on.' });
  // Its safeguarding lead and its documents, which T-Placement needs to look at again.
  assert.equal(await count(e.user,
    "update public.employers set safeguarding_lead_name = 'New Lead', safeguarding_lead_email = 'new-lead@example.test' where organisation_id = $1",
    [e.org]), 1);
  await uploadDocument(e.user, e.org, 'insurance', '2027-06-30');
  // A plain member can leave.
  await rpc(e.member, 'leave_organisation', { p_organisation_id: e.org });
  assert.deepEqual(await ownerRows('select 1 from public.memberships where user_id = $1', [e.member]), []);
});

test('an employer that has never been verified edits its details freely, also after a first rejection', async () => {
  const e = await makeEmployer('hold-new@example.test', 'Hold Newcomer Ltd');
  assert.equal(await count(e.user, "update public.organisations set address_line2 = 'Unit 4', town = 'Bedford' where id = $1", [e.org]), 1);
  const draft = await makeListing(e.user, e.org);
  assert.equal(await editListing(e.user, draft, { title: 'Workshop placement' }), 1);
  assert.equal(await setName(e.user, 'Pat Newcomer'), 1);

  await setOrganisationStatus(id.admin, e.org, 'rejected', 'Give your full address.');
  assert.equal(await count(e.user, "update public.organisations set name = 'Hold Newcomer Engineering Ltd', address_line1 = '1 Mill Lane' where id = $1", [e.org]), 1);
  await rpc(e.user, 'resubmit_organisation', { p_organisation_id: e.org });
  assert.equal(await count(e.user, "update public.organisations set address_line2 = 'Unit 5' where id = $1", [e.org]), 1);
  assert.equal(await setName(e.user, 'Pat Newcomer-Smith'), 1);
});

test('once T-Placement verifies the employer again, it edits as before', async () => {
  const e = await employerWithStudents();
  await stop(e, 'suspended');
  await assert.rejects(editListing(e.user, e.listing, { title: 'Workshop placement' }), refused('P0001', LISTING_ON_HOLD));
  await setOrganisationStatus(id.admin, e.org, 'verified');
  assert.equal(await editListing(e.user, e.listing, { title: 'Workshop placement' }), 1);
  assert.equal(await count(e.user, "update public.organisations set address_line2 = 'Unit 4' where id = $1", [e.org]), 1);
  assert.equal(await setName(e.member, 'Sam Supervisor'), 1);
});

test('a place given up while the employer is suspended still reopens its full listing', async () => {
  n += 1;
  const employer = await makeVerifiedEmployer(`hold-full-${n}@example.test`, `Hold Full ${n} Ltd`, id.admin);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 1 });
  const student = await makeStudent(`full-${n}@hold.example.test`, id.college);
  const { placement } = await placeStudent(student, employer.user, listing);
  assert.equal((await ownerRows('select status from public.listings where id = $1', [listing]))[0].status, 'closed');
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'Under review.');

  await rpc(student, 'set_placement_status', { p_placement_id: placement, p_status: 'cancelled' });
  assert.deepEqual(await ownerRows('select status, closed_because_full from public.listings where id = $1', [listing]),
    [{ status: 'paused', closed_because_full: false }]);
});

test('a suspended college cannot change its details, and its staff cannot change the names its students see', async () => {
  const college = await makeCollege('Hold Second College', 'second.hold.example.test', 'head@second.hold.example.test');
  const tutor = await makeCollegeStaff('tutor@second.hold.example.test', college.org);
  const student = await makeStudent('pupil@second.hold.example.test', college.org);
  const before = await nameAs(student, tutor);
  assert.ok(before);
  await setOrganisationStatus(id.admin, college.org, 'suspended', 'Staff accounts misused.');

  await assert.rejects(count(college.staff, "update public.organisations set address_line2 = $2 where id = $1", [college.org, MESSAGE]),
    refused('P0001', DETAILS_ON_HOLD));
  for (const who of [college.staff, tutor]) {
    await assert.rejects(setName(who, 'Text me on 07700 900999'), refused('P0001', NAME_ON_HOLD));
  }
  assert.equal(await nameAs(student, tutor), before);
  assert.equal((await rows(student, 'select address_line2 from public.organisations where id = $1', [college.org]))[0].address_line2, null);
});

test('T-Placement admins, trusted roles and people outside the organisation are not held', async () => {
  const e = await employerWithStudents();
  await stop(e, 'suspended');
  // T-Placement pauses and closes listings of an employer on hold, and the database owner can
  // correct a row.
  await ownerRows("update public.organisations set address_line2 = 'Corrected by T-Placement' where id = $1", [e.org]);
  await setListingStatus(id.admin, e.listing, 'closed');
  // The students and the college's staff change their own names as before.
  assert.equal(await setName(e.placed, 'Sam Student'), 1);
  assert.equal(await setName(id.tutor, 'Tom Tutor'), 1);
  assert.equal(await setName(id.admin, 'Ada Admin'), 1);
});
