// Limits on what people write, and dates that are real days.
//   * Every text a person writes, directly or through a function, has a limit no lower than
//     the app's own. A refusal says what to do in plain words and comes before anything is
//     written, so no stored row comes back in the error.
//   * Lists have a limit on how many entries they hold as well as on each entry.
//   * Dates are real days: 'infinity' and the like are refused.
//   * "Not empty" means something a person can read: spaces, tabs, line breaks and invisible
//     characters count as empty.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, refused, daysFromToday, createUser, makeAdmin, makeCollege, makeStudent,
  makeEmployer, makeVerifiedEmployer, makeListing, makeLiveListing, placeStudent, setListingStatus,
  uploadDocument,
} from './helpers.mjs';

const id = {};
let n = 0;

const x = (length) => 'x'.repeat(length);
const BLANKS = ['   ', '\t', '​', '  ⁠\n'];

const NAME = 'Enter a shorter name, 200 characters or fewer.';
const FIRST_LINE = 'Enter a shorter first line, 200 characters or fewer.';
const TOWN = 'Enter a shorter town or city name, 100 characters or fewer.';
const POSTCODE = 'Enter a full UK postcode, like SG18 8RH.';
const DATES = 'Enter dates between 2000 and 2100.';
const END_FIRST = 'The end date must be on or after the start date.';
const REASON = 'Give a shorter reason, 2,000 characters or fewer.';

// Refused in plain words: P0001 with exactly this message, and no row in the error.
const plainly = (message) => (error) => {
  assert.equal(error.code, 'P0001', `wrong error code for: ${error.message}`);
  assert.equal(error.message, message);
  assert.equal(error.detail, undefined, `the error carries a row: ${error.detail}`);
  return true;
};

const newStudent = () => makeStudent(`student${++n}@bounds-college.example.test`, id.college);

const selfFound = {
  p_role_title: 'Shop assistant', p_start_date: daysFromToday(10), p_end_date: daysFromToday(40),
  p_employer_name: 'Corner Shop', p_employer_email: 'owner@corner-shop.example.test',
};

before(async () => {
  id.admin = await makeAdmin('bounds-admin@example.test');
  const college = await makeCollege('Bounds College', 'bounds-college.example.test', 'staff@bounds-college.example.test');
  id.college = college.org;
  id.staff = college.staff;
  const employer = await makeVerifiedEmployer('bounds-boss@example.test', 'Bounds Ltd', id.admin);
  id.employer = employer.org;
  id.boss = employer.user;
  const pending = await makeEmployer('bounds-new@example.test', 'Bounds New Ltd');
  id.pending = pending.org;
  id.newBoss = pending.user;
});

test("an organisation's details have limits, said in plain words", async () => {
  const cases = [
    ['organisations', 'id', 'name', 200, NAME],
    ['organisations', 'id', 'address_line1', 200, FIRST_LINE],
    ['organisations', 'id', 'address_line2', 200, 'Enter a shorter second line, 200 characters or fewer.'],
    ['organisations', 'id', 'town', 100, TOWN],
    ['organisations', 'id', 'postcode', 10, POSTCODE],
    ['organisations', 'id', 'website', 3000, 'Enter a shorter web address.'],
    ['employers', 'organisation_id', 'sector', 100, 'Describe what your organisation does in 100 characters or fewer.'],
    ['employers', 'organisation_id', 'companies_house_number', 20, 'Enter a Companies House number, like 01234567 or SC123456.'],
    ['employers', 'organisation_id', 'charity_number', 20, 'Enter a registered charity number, like 1234567.'],
    ['employers', 'organisation_id', 'safeguarding_lead_name', 200, NAME],
    ['employers', 'organisation_id', 'safeguarding_lead_email', 254, 'Enter a shorter email address.'],
    ['employers', 'organisation_id', 'safeguarding_lead_phone', 30, 'Enter a shorter phone number, 30 characters or fewer.'],
  ];
  for (const [table, key, column, max, message] of cases) {
    const write = `update public.${table} set ${column} = $2 where ${key} = $1 returning ${key}`;
    await assert.rejects(rows(id.newBoss, write, [id.pending, x(max + 1)]), plainly(message), `${table}.${column}`);
    await assert.rejects(rows(id.newBoss, write, [id.pending, x(5 * 1024 * 1024)]), plainly(message), `${table}.${column}`);
    assert.equal((await rows(id.newBoss, write, [id.pending, x(max)])).length, 1, `${table}.${column} at its limit`);
  }
  await assert.rejects(rows(id.newBoss, "update public.employers set size_band = 'enormous' where organisation_id = $1", [id.pending]),
    plainly('Choose a size from the list.'));
});

test('the same limits hold when an employer signs up, and nothing is made', async () => {
  const newcomer = await createUser('bounds-newcomer@example.test');
  const signUp = { p_name: 'Newcomer Ltd', p_postcode: 'MK42 9AA', p_region: 'east_of_england' };
  const cases = [
    ['p_name', 200, NAME],
    ['p_address_line1', 200, FIRST_LINE],
    ['p_town', 100, TOWN],
    ['p_postcode', 10, POSTCODE],
    ['p_website', 3000, 'Enter a shorter web address.'],
    ['p_sector', 100, 'Describe what your organisation does in 100 characters or fewer.'],
    ['p_companies_house_number', 20, 'Enter a Companies House number, like 01234567 or SC123456.'],
    ['p_charity_number', 20, 'Enter a registered charity number, like 1234567.'],
  ];
  for (const [arg, max, message] of cases) {
    await assert.rejects(rpc(newcomer, 'create_employer_organisation', { ...signUp, [arg]: x(max + 1) }), plainly(message), arg);
  }
  await assert.rejects(rpc(newcomer, 'create_employer_organisation', { ...signUp, p_size_band: 'enormous' }),
    plainly('Choose a size from the list.'));
  const [made] = await ownerRows(
    "select (select role::text from public.profiles where id = $1) as role, (select count(*)::int from public.memberships where user_id = $1) as memberships",
    [newcomer]);
  assert.deepEqual(made, { role: null, memberships: 0 });

  const atLimits = Object.fromEntries(cases.filter(([arg]) => arg !== 'p_postcode').map(([arg, max]) => [arg, x(max)]));
  assert.ok(await rpc(newcomer, 'create_employer_organisation', { ...signUp, ...atLimits }));
});

test("a listing's details have limits, said in plain words", async () => {
  const listing = await makeListing(id.boss, id.employer);
  const cases = [
    ['title', 150, 'Enter a shorter title, 150 characters or fewer.'],
    ['description', 10000, 'Write a shorter description, 10,000 characters or fewer.'],
    ['address_line1', 200, FIRST_LINE],
    ['town', 100, TOWN],
    ['postcode', 10, POSTCODE],
  ];
  for (const [column, max, message] of cases) {
    const write = `update public.listings set ${column} = $2 where id = $1 returning id`;
    await assert.rejects(rows(id.boss, write, [listing, x(max + 1)]), plainly(message), column);
    assert.equal((await rows(id.boss, write, [listing, x(max)])).length, 1, `${column} at its limit`);
  }
  await assert.rejects(makeListing(id.boss, id.employer, { town: x(101) }), plainly(TOWN));

  const subjects = 'update public.listings set subjects = $2 where id = $1 returning id';
  const many = (count, length = 20) => Array.from({ length: count }, (_, i) => `${i}`.padEnd(length, 'x'));
  await assert.rejects(rows(id.boss, subjects, [listing, many(21)]), plainly('List 20 subjects or fewer.'));
  await assert.rejects(rows(id.boss, subjects, [listing, many(100000)]), plainly('List 20 subjects or fewer.'));
  await assert.rejects(rows(id.boss, subjects, [listing, ['Maths', x(151)]]), plainly('Keep each subject to 150 characters or fewer.'));
  assert.equal((await rows(id.boss, subjects, [listing, many(20, 150)])).length, 1);
});

test("a student's details have limits, said in plain words", async () => {
  const student = await newStudent();
  const cases = [
    ['t_level_subject', 150, 'Enter a shorter subject, 150 characters or fewer.'],
    ['phone', 30, 'Enter a shorter phone number, 30 characters or fewer.'],
    ['postcode', 10, POSTCODE],
    ['needs_notes', 3000, 'Write a shorter note about your support needs, 3,000 characters or fewer.'],
  ];
  for (const [column, max, message] of cases) {
    const write = `update public.students set ${column} = $2 where profile_id = $1 returning profile_id`;
    await assert.rejects(rows(student, write, [student, x(max + 1)]), plainly(message), column);
    assert.equal((await rows(student, write, [student, x(max)])).length, 1, `${column} at its limit`);
  }

  const onboarding = {
    p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: id.college,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  };
  await assert.rejects(rpc(student, 'complete_student_onboarding', { ...onboarding, p_t_level_subject: x(151) }),
    plainly('Enter a shorter subject, 150 characters or fewer.'));
  await assert.rejects(rpc(student, 'complete_student_onboarding', { ...onboarding, p_postcode: x(11) }), plainly(POSTCODE));
});

test("a college's email domains have a limit", async () => {
  const spare = await makeCollege('Bounds Spare College', 'bounds-spare.example.test', 'staff@bounds-spare.example.test');
  const write = 'update public.colleges set email_domains = $2 where organisation_id = $1 returning organisation_id';
  const domains = (count, length = 30) => Array.from({ length: count }, (_, i) => `${i}.example.test`.padStart(length, 'a'));
  for (const tooMany of [domains(21), [x(5 * 1024 * 1024)]]) {
    await assert.rejects(rows(spare.staff, write, [spare.org, tooMany]), refused('23514', /colleges_email_domains_size/));
  }
  assert.equal((await rows(spare.staff, write, [spare.org, domains(20, 253)])).length, 1);
});

test('what a function writes for someone else to read has a limit, said in plain words', async () => {
  const listing = await makeLiveListing(id.boss, id.employer, { places: 5 });
  const student = await newStudent();
  await assert.rejects(rpc(student, 'apply_to_listing', { p_listing_id: listing, p_cover_note: x(3001) }),
    plainly('Write a shorter cover note, 3,000 characters or fewer.'));
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing, p_cover_note: x(3000) });
  await assert.rejects(rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'rejected', p_reason: x(2001) }),
    plainly(REASON));
  await rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'shortlisted', p_reason: x(2000) });

  const { placement } = await placeStudent(await newStudent(), id.boss, listing);
  await assert.rejects(rpc(id.staff, 'decide_placement', { p_placement_id: placement, p_approve: true, p_reason: x(2001) }), plainly(REASON));
  await rpc(id.staff, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  // The employer's reason is kept on the placement, the college's with its decisions.
  for (const who of [id.boss, id.staff]) {
    await assert.rejects(rpc(who, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: x(2001) }),
      plainly(REASON));
  }
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: x(2000) });

  const finder = await newStudent();
  const cases = [
    ['p_role_title', 150, 'Enter a shorter role title, 150 characters or fewer.'],
    ['p_employer_name', 200, 'Enter a shorter employer name, 200 characters or fewer.'],
    ['p_employer_contact', 200, 'Enter a shorter contact name, 200 characters or fewer.'],
  ];
  for (const [arg, max, message] of cases) {
    await assert.rejects(rpc(finder, 'log_self_found_placement', { ...selfFound, [arg]: x(max + 1) }), plainly(message), arg);
  }
  assert.ok(await rpc(finder, 'log_self_found_placement', {
    ...selfFound, p_role_title: x(150), p_employer_name: x(200), p_employer_contact: x(200),
  }));
});

test('dates are real days', async () => {
  const listing = await makeListing(id.boss, id.employer);
  const badDates = [['start_date', '-infinity'], ['end_date', 'infinity'], ['closing_date', 'infinity'],
    ['start_date', '1999-12-31'], ['closing_date', '2101-01-01']];
  for (const [column, value] of badDates) {
    await assert.rejects(rows(id.boss, `update public.listings set ${column} = $2 where id = $1`, [listing, value]),
      plainly(DATES), `${column} ${value}`);
  }
  await assert.rejects(rows(id.boss, 'update public.listings set start_date = $2, end_date = $3 where id = $1',
    [listing, daysFromToday(10), daysFromToday(9)]), plainly(END_FIRST));
  await assert.rejects(makeListing(id.boss, id.employer, { end_date: 'infinity' }), plainly(DATES));

  const finder = await newStudent();
  for (const [start, end] of [['infinity', 'infinity'], ['-infinity', daysFromToday(10)], [daysFromToday(10), '2101-01-01']]) {
    await assert.rejects(rpc(finder, 'log_self_found_placement', { ...selfFound, p_start_date: start, p_end_date: end }),
      plainly(DATES), `${start} to ${end}`);
  }
  await assert.rejects(rpc(finder, 'log_self_found_placement', { ...selfFound, p_start_date: daysFromToday(10), p_end_date: daysFromToday(9) }),
    plainly(END_FIRST));

  const newcomer = await createUser(`student${++n}@bounds-college.example.test`);
  for (const born of ['-infinity', '1899-12-31']) {
    await assert.rejects(rpc(newcomer, 'complete_student_onboarding', {
      p_full_name: 'Test Student', p_date_of_birth: born, p_college_id: id.college,
      p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
    }), plainly('Enter a real date of birth.'), born);
  }

  // An insurance certificate that never runs out cannot even be saved.
  await assert.rejects(uploadDocument(id.newBoss, id.pending, 'insurance', 'infinity'), refused('23514', /documents_expires_on_real/));
  // The tables refuse such dates whoever writes them.
  await assert.rejects(ownerRows("update public.employers set insurance_expires_on = 'infinity' where organisation_id = $1", [id.employer]),
    refused('23514', /employers_dates_real/));
  await assert.rejects(ownerRows("update public.students set date_of_birth = '-infinity' where profile_id = $1", [finder]),
    plainly('Enter a real date of birth.'));
});

test('spaces, tabs and invisible characters are not words', async () => {
  const newcomer = await createUser('bounds-blank@example.test');
  for (const blank of BLANKS) {
    await assert.rejects(rpc(newcomer, 'create_employer_organisation', { p_name: blank, p_postcode: 'MK42 9AA', p_region: 'east_of_england' }),
      plainly("Enter your organisation's name."), JSON.stringify(blank));
    await assert.rejects(rows(id.newBoss, 'update public.organisations set name = $2 where id = $1', [id.pending, blank]),
      plainly("Enter your organisation's name."), JSON.stringify(blank));
  }

  // A listing's title, and what a listing needs before it is published.
  for (const blank of ['\t\t\t', '​​​', '   ']) {
    await assert.rejects(makeListing(id.boss, id.employer, { title: blank }), plainly('Enter a title for the listing.'), JSON.stringify(blank));
  }
  const noPostcode = await makeListing(id.boss, id.employer, { postcode: '\t​' });
  await assert.rejects(setListingStatus(id.boss, noPostcode, 'live'), plainly('Add a route, postcode and start date before publishing.'));
  const unseen = await makeListing(id.boss, id.employer, { description: '​'.repeat(80) });
  await assert.rejects(setListingStatus(id.boss, unseen, 'live'), plainly('Add a description of at least 50 characters before publishing.'));

  // A note or a reason with nothing in it is kept as none at all.
  const listing = await makeLiveListing(id.boss, id.employer, { places: 3 });
  const student = await newStudent();
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing, p_cover_note: '\t​' });
  await rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'shortlisted', p_reason: '\t' });
  const [seen] = await rows(student, 'select cover_note, status_reason from public.applications where id = $1', [application]);
  assert.deepEqual(seen, { cover_note: null, status_reason: null });
  await assert.rejects(rpc(id.boss, 'set_application_status', { p_application_id: application, p_status: 'rejected', p_reason: '​' }),
    plainly('Give the student a reason.'));

  const finder = await newStudent();
  for (const blank of BLANKS) {
    await assert.rejects(rpc(finder, 'log_self_found_placement', { ...selfFound, p_role_title: blank }), plainly('Enter a role title.'));
  }
});
