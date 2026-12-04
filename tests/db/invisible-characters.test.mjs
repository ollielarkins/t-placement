// "Not empty" means something a person can read (re-check of #33).
//
// private.is_blank listed spaces and some invisible characters and missed others that show as
// nothing on the page: U+2800 (Braille pattern blank), U+FE0F (a variation selector), U+E0020
// (a tag space) and U+0085 (next line), among others. A safeguarding lead "named" with three
// Braille blanks passed the verification gate, a reason made of one reached the student, and a
// listing went live with sixty of them as its description. The 50 characters a description
// needs also counted characters nobody can see.
//
// A character now counts as nothing to read when Unicode calls it white space or ignorable by
// default, when it is a control character or a noncharacter, or when it is one of the blanks
// and fillers that show as nothing. Everything else is read, in any script, with accents and
// emoji. A description's length counts what can be read and the spaces between words.
//
// Characters are written as code points (cp below), so that none of them hides in this file.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, createUser, makeAdmin, makeCollege, makeStudent, makeEmployer,
  makeVerifiable, makeVerifiedEmployer, makeListing, makeLiveListing, setListingStatus,
  setOrganisationStatus, setSafeguardingLead, placeStudent, forgetLimits,
} from './helpers.mjs';

const id = {};
let n = 0;

const cp = (...points) => String.fromCodePoint(...points);
const label = (text) => [...text].map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

// The four the re-checker used.
const REPORTED = {
  'U+2800 Braille pattern blank': cp(0x2800),
  'U+FE0F variation selector-16': cp(0xFE0F),
  'U+E0020 tag space': cp(0xE0020),
  'U+0085 next line': cp(0x0085),
};

// Characters that show as nothing, from each part of the rule: control characters; characters
// Unicode says to ignore by default (some of them not yet given a meaning); format characters
// and blanks; noncharacters.
const INVISIBLE = [
  0x0001, 0x001F, 0x007F, 0x009F,
  0x00AD, 0x180F, 0x200B, 0x2065, 0x2066, 0x3164, 0xFE00, 0xFE0F, 0xFEFF, 0xFFA0,
  0xFFF0, 0x1BCA0, 0x1D173, 0xE0001, 0xE0020, 0xE0100, 0xE0FFF,
  0x2800, 0xFFF9, 0xFFFB, 0x13430, 0x1343F, 0x16FE4, 0x1D159,
  0xFDD0, 0xFFFE, 0x10FFFF,
].map((point) => cp(point));

// White space: nothing to read on its own, but a gap between words.
const WHITE = [
  0x0020, 0x0009, 0x000A, 0x0085, 0x00A0, 0x1680, 0x2007, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000,
].map((point) => cp(point));

// What people write, and how many characters of it are read.
const READABLE = [
  [cp(0x5A, 0x6F, 0xEB), 3], // Zoe with a diaeresis, as one character
  [cp(0x141, 0xF3, 0x64, 0x17A), 4], // a Polish place name
  [cp(0x674E, 0x96F7), 2], // a Chinese name
  [cp(0x645, 0x62D, 0x645, 0x62F), 4], // an Arabic name
  [cp(0x967, 0x968, 0x969), 3], // Devanagari digits
  [cp(0x65, 0x301), 2], // e and a combining accent
  [cp(0xA3, 0x35), 2], // a pound sign and a digit
  [cp(0x41, 0xA0, 0x42), 3], // two letters with a no-break space between them
  [cp(0x2764, 0xFE0F), 1], // a heart emoji with its variation selector
  [cp(0x1F3F4, 0xE0067, 0xE0062, 0xE0065, 0xE006E, 0xE0067, 0xE007F), 1], // the flag of England
];

const plainly = (message) => (error) => {
  assert.equal(error.code, 'P0001', `wrong error code for: ${error.message}`);
  assert.equal(error.message, message);
  return true;
};

const looks = async (text) =>
  (await ownerRows('select private.is_blank($1) as blank, private.readable_length($1) as length', [text]))[0];

const newStudent = () => makeStudent(`student${++n}@blank-college.example.test`, id.college);

before(async () => {
  id.admin = await makeAdmin('blank-admin@example.test');
  const college = await makeCollege('Blank College', 'blank-college.example.test', 'staff@blank-college.example.test');
  id.college = college.org;
  id.staff = college.staff;
  const employer = await makeVerifiedEmployer('blank-boss@example.test', 'Blank Works Ltd', id.admin);
  id.employer = employer.org;
  id.boss = employer.user;
});

test('every character that shows as nothing counts as nothing, and words in any script count', async () => {
  for (const ch of INVISIBLE) {
    assert.deepEqual(await looks(ch.repeat(3)), { blank: true, length: 0 }, label(ch));
    assert.deepEqual(await looks(` ${ch}\t${ch} `), { blank: true, length: 0 }, label(ch));
    assert.deepEqual(await looks(`ab${ch}c`), { blank: false, length: 3 }, label(ch));
  }
  for (const ch of WHITE) {
    assert.deepEqual(await looks(ch.repeat(3)), { blank: true, length: 0 }, label(ch));
    // Between words it is a space; at either end it is not counted.
    assert.deepEqual(await looks(`${ch}ab${ch}c${ch}`), { blank: false, length: 4 }, label(ch));
  }
  for (const [text, length] of READABLE) {
    assert.deepEqual(await looks(text), { blank: false, length }, label(text));
  }
  assert.deepEqual(await looks(null), { blank: true, length: null });
});

test('a safeguarding lead named with characters that show as nothing does not pass verification', async () => {
  for (const [name, ch] of Object.entries(REPORTED)) {
    await forgetLimits();
    const employer = await makeEmployer(`blank-lead-${++n}@example.test`, `Blank Lead ${n} Ltd`);
    await makeVerifiable(employer.user, employer.org, id.admin);
    await setSafeguardingLead(employer.user, employer.org, ch.repeat(3));
    await assert.rejects(setOrganisationStatus(id.admin, employer.org, 'verified'),
      plainly('This employer cannot be verified yet. It still needs: a safeguarding lead name and email address.'), name);
    const [{ status }] = await ownerRows('select status from public.organisations where id = $1', [employer.org]);
    assert.equal(status, 'pending', name);
  }
  // A verified employer cannot change its lead's name to them either.
  for (const [name, ch] of Object.entries(REPORTED)) {
    await assert.rejects(setSafeguardingLead(id.boss, id.employer, ch.repeat(3)),
      plainly('A verified employer needs a safeguarding lead with a name and an email address.'), name);
  }
});

test('a reason made of them is no reason', async () => {
  const listing = await makeLiveListing(id.boss, id.employer, { places: 20 });
  for (const [name, ch] of Object.entries(REPORTED)) {
    await forgetLimits();
    // An employer turning a student down.
    const student = await newStudent();
    const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing });
    await assert.rejects(rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'rejected', p_reason: ch }),
      plainly('Give the student a reason.'), name);
    const [seen] = await rows(student, 'select status, status_reason from public.applications where id = $1', [application]);
    assert.deepEqual(seen, { status: 'applied', status_reason: null }, name);

    // A college refusing a placement.
    const placed = await newStudent();
    const { placement } = await placeStudent(placed, id.boss, listing);
    await assert.rejects(rpc(id.staff, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: ch }),
      plainly('Give the student a reason.'), name);
    const [after] = await ownerRows('select status from public.placements where id = $1', [placement]);
    assert.equal(after.status, 'awaiting_approval', name);

    // T-Placement suspending an organisation.
    await assert.rejects(rpc(id.admin, 'admin_set_organisation_status', { p_organisation_id: id.employer, p_status: 'suspended', p_note: ch.repeat(2) }),
      plainly('Give a reason.'), name);
  }
});

test('names, titles and postcodes made of them are refused, and so is a description', async () => {
  for (const [name, ch] of Object.entries(REPORTED)) {
    await forgetLimits();
    const newcomer = await createUser(`blank-new-${++n}@example.test`);
    await assert.rejects(rpc(newcomer, 'create_employer_organisation', { p_name: ch.repeat(4), p_postcode: 'MK40 1AA', p_region: 'london' }),
      plainly("Enter your organisation's name."), name);

    await assert.rejects(makeListing(id.boss, id.employer, { title: ch.repeat(3) }), plainly('Enter a title for the listing.'), name);
    const noPostcode = await makeListing(id.boss, id.employer, { postcode: ch.repeat(3) });
    await assert.rejects(setListingStatus(id.boss, noPostcode, 'live'),
      plainly('Add a route, postcode and start date before publishing.'), name);
    const noDescription = await makeListing(id.boss, id.employer, { description: ch.repeat(60) });
    await assert.rejects(setListingStatus(id.boss, noDescription, 'live'),
      plainly('Add a description of at least 50 characters before publishing.'), name);

    const person = await createUser(`blank-person-${n}@blank-college.example.test`);
    await assert.rejects(rpc(person, 'complete_student_onboarding', {
      p_full_name: ch.repeat(3), p_date_of_birth: '2009-05-01', p_college_id: id.college, p_route_id: 9,
      p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
    }), plainly('Enter your full name.'), name);
  }
});

test("a description's 50 characters are characters a person can read", async () => {
  for (const description of [
    'x'.repeat(30) + cp(0x2800).repeat(30),
    'x'.repeat(49) + cp(0x200B).repeat(10),
    'x'.repeat(45) + cp(0x00A0).repeat(10),
    cp(0x3000).repeat(10) + 'x'.repeat(45),
    'x'.repeat(25) + cp(0xE0020).repeat(25) + 'x'.repeat(24),
  ]) {
    const listing = await makeListing(id.boss, id.employer, { description });
    await assert.rejects(setListingStatus(id.boss, listing, 'live'),
      plainly('Add a description of at least 50 characters before publishing.'), label(description.slice(-2)));
  }

  // Fifty characters with the spaces between the words is enough, as before.
  const fifty = 'Wire, test and fault-find panels with our team now';
  assert.equal(fifty.length, 50);
  const listing = await makeLiveListing(id.boss, id.employer, { description: ` ${fifty}\n` });
  const [{ status }] = await ownerRows('select status from public.listings where id = $1', [listing]);
  assert.equal(status, 'live');

  // A live listing cannot be cut to fewer.
  await assert.rejects(rows(id.boss, 'update public.listings set description = $2 where id = $1', [listing, 'x'.repeat(40) + cp(0xFEFF).repeat(20)]),
    plainly('A live listing needs a description of at least 50 characters.'));
});
