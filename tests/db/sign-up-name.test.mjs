// A person's name is their own.
//   * A name given at sign-up, before the email address was proved, is not kept once it is
//     proved: whoever signed up first with someone else's address cannot choose what that
//     person is called. The person gives their name once they are in (the welcome page, or
//     student onboarding).
//   * Any name at sign-up makes an account: too long a name is cut, a blank one is no name.
//   * A name written later is refused in plain words when it is blank or too long, and the
//     refusal never carries the row.
//
// Auth is the only thing that writes to auth.users, so these tests write to it the way Auth
// does (see account-safety.test.mjs): a sign-up is an insert, a confirmation a later update.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asOwner, rows, ownerRows, rpc, makeCollege, makeStudent, makeEmployer } from './helpers.mjs';

const nameOf = async (userId) =>
  (await ownerRows('select full_name from public.profiles where id = $1', [userId]))[0].full_name;

// Sign-up as Auth writes it: an unconfirmed user, with whatever name the request gave.
const signUp = async (email, fullName, extra = {}) => {
  const columns = ['email', 'raw_user_meta_data', ...Object.keys(extra)];
  const [u] = await ownerRows(
    `insert into auth.users (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    [email, fullName === undefined ? {} : { full_name: fullName }, ...Object.values(extra)],
  );
  return u.id;
};
const confirm = (userId) => ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [userId]);

// For assert.rejects: refused with this code and exactly these words, and nothing about the row.
const plainly = (message, code = 'P0001') => (error) => {
  assert.equal(error.code, code, `wrong error code for: ${error.message}`);
  assert.equal(error.message, message);
  assert.equal(error.detail, undefined, `the refusal carries the row: ${error.detail}`);
  return true;
};
const ZERO_WIDTH = '​';

// ---------------------------------------------------------------------------
// A name given before the address was proved
// ---------------------------------------------------------------------------

test('a name given before the email address was proved is not kept once it is proved', async () => {
  // Someone signs up first with another person's address, and a name of their choosing.
  const victim = await signUp('name-victim@example.test', 'T-Placement Safeguarding Team');
  // The real owner signs up too, which leaves an unconfirmed account as it is (checked
  // against a real Auth server), and clicks the link in the email.
  await confirm(victim);
  assert.equal(await nameOf(victim), null);

  // They give their own name once they are in, and it stays, also when Auth touches the
  // confirmation time again.
  await rows(victim, 'update public.profiles set full_name = $2 where id = $1', [victim, 'Vera Example']);
  await confirm(victim);
  assert.equal(await nameOf(victim), 'Vera Example');

  // The organisation they go on to set up lists them by the name they gave.
  const org = await rpc(victim, 'create_employer_organisation', { p_name: 'Name Victim Ltd', p_postcode: 'MK42 9AA', p_region: 'east_of_england' });
  const members = await rows(victim, 'select full_name from public.organisation_members($1)', [org]);
  assert.deepEqual(members.map((m) => m.full_name), ['Vera Example']);
});

test('a name given to an account that is created already confirmed is kept', async () => {
  // One statement: a seed script or an import.
  const seeded = await signUp('name-seeded@example.test', 'Seeded Person', { email_confirmed_at: new Date() });
  assert.equal(await nameOf(seeded), 'Seeded Person');
  // An admin creating a confirmed user: the insert and the confirming update in one transaction.
  const made = await asOwner(async (q) => {
    await q('begin');
    const { rows: [u] } = await q(
      "insert into auth.users (email, raw_user_meta_data) values ('name-made-by-admin@example.test', '{\"full_name\": \"Made By Admin\"}') returning id");
    await q('update auth.users set email_confirmed_at = now() where id = $1', [u.id]);
    await q('commit');
    return u.id;
  });
  assert.equal(await nameOf(made), 'Made By Admin');
});

// ---------------------------------------------------------------------------
// Any name at sign-up makes an account
// ---------------------------------------------------------------------------

test('any name at sign-up makes an account: too long a name is cut, a blank one is no name', async () => {
  const long = await signUp('name-long@example.test', 'L'.repeat(250));
  assert.equal(await nameOf(long), 'L'.repeat(200));
  const spaced = await signUp('name-spaced@example.test', '  Sam Example \n');
  assert.equal(await nameOf(spaced), 'Sam Example');
  for (const [i, blank] of ['', '   ', '\t\n', ZERO_WIDTH, `${ZERO_WIDTH.repeat(200)}Bob`].entries()) {
    const user = await signUp(`name-blank-${i}@example.test`, blank);
    assert.equal(await nameOf(user), null, JSON.stringify(blank));
  }
  const none = await signUp('name-none@example.test');
  assert.equal(await nameOf(none), null);
});

// ---------------------------------------------------------------------------
// A name written later
// ---------------------------------------------------------------------------

test('a name written later is refused in plain words when it is blank or too long', async () => {
  const { user } = await makeEmployer('name-writer@example.test', 'Name Writer Ltd');
  const setName = (value) => rows(user, 'update public.profiles set full_name = $2 where id = $1 returning id', [user, value]);
  for (const blank of ['', '   ', ZERO_WIDTH]) {
    await assert.rejects(setName(blank), plainly('Enter your full name.'), JSON.stringify(blank));
  }
  await assert.rejects(setName('N'.repeat(201)), plainly('Enter a shorter name, 200 characters or fewer.'));
  await assert.rejects(
    rows(user, 'update public.profiles set preferred_name = $2 where id = $1', [user, 'P'.repeat(101)]),
    plainly('Enter a shorter preferred name, 100 characters or fewer.'));
  assert.equal((await setName('N'.repeat(200))).length, 1);

  // Student onboarding takes the student's name, trimmed, and refuses one left out, blank or too long.
  const college = await makeCollege('Name College', 'name-college.example.test');
  const student = await makeStudent('student@name-college.example.test', college.org);
  const onboard = (fullName) => rpc(student, 'complete_student_onboarding', {
    p_full_name: fullName, p_date_of_birth: '2009-05-01', p_college_id: college.org,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });
  for (const missing of [null, '', '  ', ZERO_WIDTH]) {
    await assert.rejects(onboard(missing), plainly('Enter your full name.'), JSON.stringify(missing));
  }
  await assert.rejects(onboard('S'.repeat(201)), plainly('Enter a shorter name, 200 characters or fewer.'));
  assert.equal(await nameOf(student), 'Test Student');
  await onboard('  Sasha Example ');
  assert.equal(await nameOf(student), 'Sasha Example');
});
