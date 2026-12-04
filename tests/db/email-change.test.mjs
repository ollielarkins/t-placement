// A sign-in address cannot be changed by its user, and a password never follows an account
// to a new address.
//
// Auth is the only thing that writes to auth.users, so these tests write to it the way
// Auth does (checked against a real Auth server): a user asking for a new address is an
// update that puts it in email_change; following the link sent to that address is a later
// update that moves it into email; T-Placement changing an address through the admin API is
// an update of email alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asOwner, ownerRows, rows, rpc, refused, createUser, makeCollege } from './helpers.mjs';

const HASH = '$2a$10$abcdefghijklmnopqrstuuJ0Q1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6'; // not a real password
const OTHER_HASH = '$2a$10$zyxwvutsrqponmlkjihgfeJ0Q1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6'; // nor is this
const CANNOT = /^Email addresses cannot be changed\. Contact T-Placement\.$/;

const account = async (userId) =>
  (await ownerRows(
    `select email, email_change, encrypted_password,
            (select count(*)::int from auth.sessions s where s.user_id = u.id) as sessions
     from auth.users u where u.id = $1`, [userId]))[0];

// A confirmed user who has chosen a password and is signed in on two devices.
async function signedInUser(email) {
  const user = await createUser(email);
  await ownerRows('update auth.users set encrypted_password = $2 where id = $1', [user, HASH]);
  await ownerRows('insert into auth.sessions (user_id) values ($1), ($1)', [user]);
  return user;
}

const inOneTransaction = (fn) => asOwner(async (q) => {
  await q('begin');
  try {
    const result = await fn(q);
    await q('commit');
    return result;
  } catch (error) {
    await q('rollback');
    throw error;
  }
});

test('a user cannot ask for their sign-in address to be changed to someone else\'s', async () => {
  const attacker = await signedInUser('attacker@example.test');
  await assert.rejects(
    ownerRows("update auth.users set email_change = 'tutor@college.example.test' where id = $1", [attacker]),
    refused('P0001', CANNOT));
  const after = await account(attacker);
  assert.equal(after.email, 'attacker@example.test');
  assert.equal(after.email_change, '');
  // Nothing else about the account was disturbed by the refusal.
  assert.equal(after.encrypted_password, HASH);
  assert.equal(after.sessions, 2);
});

test('so an invitation sent to an address stays with whoever really has that address', async () => {
  const college = await makeCollege('Email Change College', 'emailchange.example.test', 'principal@emailchange.example.test');
  await rpc(college.staff, 'invite_to_organisation', {
    p_organisation_id: college.org, p_email: 'new-tutor@emailchange.example.test', p_user_role: 'college',
  });
  const attacker = await signedInUser('wants-in@example.test');
  await assert.rejects(
    ownerRows("update auth.users set email_change = 'new-tutor@emailchange.example.test' where id = $1", [attacker]),
    refused('P0001', CANNOT));
  assert.deepEqual(await rows(attacker, 'select * from public.my_invitations()'), []);
  assert.deepEqual(await rows(attacker, 'select profile_id from public.students'), []);
});

test('a change that was already waiting when the rule arrived cannot be finished', async () => {
  // Written as the account stood before the rule: the new address is waiting in email_change.
  const [{ id: user }] = await ownerRows(
    `insert into auth.users (email, encrypted_password, email_confirmed_at, email_change)
     values ('started-earlier@example.test', $1, now(), 'someone-else@example.test') returning id`, [HASH]);
  // The other person follows the link in the email Auth sent them.
  await assert.rejects(
    ownerRows("update auth.users set email = email_change, email_change = '' where id = $1", [user]),
    refused('P0001', CANNOT));
  assert.equal((await account(user)).email, 'started-earlier@example.test');
  // Auth can still clear the waiting address, and write to the account in other ways.
  await ownerRows("update auth.users set email_change = '' where id = $1", [user]);
  await ownerRows("update auth.users set raw_user_meta_data = '{\"full_name\": \"Still Me\"}' where id = $1", [user]);
  const after = await account(user);
  assert.equal(after.email_change, '');
  assert.equal(after.encrypted_password, HASH);
});

test('when T-Placement changes an address, the old password and every session go', async () => {
  const user = await signedInUser('typed-it-wrong@example.test');
  await ownerRows("update auth.users set email = 'typed-it-right@example.test' where id = $1", [user]);
  const after = await account(user);
  assert.equal(after.email, 'typed-it-right@example.test');
  assert.equal(after.encrypted_password, null);
  assert.equal(after.sessions, 0);
});

test('a password set in the same request as the new address is kept', async () => {
  // One statement.
  const together = await signedInUser('together@example.test');
  await ownerRows("update auth.users set email = 'together-new@example.test', encrypted_password = $2 where id = $1", [together, OTHER_HASH]);
  assert.equal((await account(together)).encrypted_password, OTHER_HASH);
  assert.equal((await account(together)).sessions, 0);

  // Password first, address second, in one transaction.
  const passwordFirst = await signedInUser('password-first@example.test');
  await inOneTransaction(async (q) => {
    await q('update auth.users set encrypted_password = $2 where id = $1', [passwordFirst, OTHER_HASH]);
    await q("update auth.users set email = 'password-first-new@example.test' where id = $1", [passwordFirst]);
  });
  assert.equal((await account(passwordFirst)).encrypted_password, OTHER_HASH);

  // Address first, password second.
  const addressFirst = await signedInUser('address-first@example.test');
  await inOneTransaction(async (q) => {
    await q("update auth.users set email = 'address-first-new@example.test' where id = $1", [addressFirst]);
    await q('update auth.users set encrypted_password = $2 where id = $1', [addressFirst, OTHER_HASH]);
  });
  assert.equal((await account(addressFirst)).encrypted_password, OTHER_HASH);

  // The marker does not outlive its transaction: a later change of address clears the password.
  await ownerRows("update auth.users set email = 'password-first-again@example.test' where id = $1", [passwordFirst]);
  assert.equal((await account(passwordFirst)).encrypted_password, null);
});

test('writes that do not change the address leave the password and sessions alone', async () => {
  const user = await signedInUser('settled@example.test');
  await ownerRows("update auth.users set email = 'Settled@Example.Test' where id = $1", [user]);
  await ownerRows('update auth.users set encrypted_password = $2 where id = $1', [user, OTHER_HASH]);
  await ownerRows("update auth.users set raw_user_meta_data = '{}', email_change = '' where id = $1", [user]);
  const after = await account(user);
  assert.equal(after.encrypted_password, OTHER_HASH);
  assert.equal(after.sessions, 2);
});
