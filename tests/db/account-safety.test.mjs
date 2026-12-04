// Account safety: a password set before an address was proved is cleared when it is proved,
// and a user belongs to at most one organisation.
//
// Auth is the only thing that writes to auth.users, so the password tests write to it the
// way Auth does (checked against a real Auth server): a sign-up is an insert, a confirmation
// is a later update in its own transaction, and a user "created already confirmed" is an
// insert and a confirming update inside one transaction.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pool, as, asOwner, open, rows, ownerRows, rpc, sleep,
  createUser, makeAdmin, makeCollege, makeEmployer, makeStudent,
} from './helpers.mjs';

const HASH = '$2a$10$abcdefghijklmnopqrstuuJ0Q1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6'; // not a real password
const password = async (userId) =>
  (await ownerRows('select encrypted_password from auth.users where id = $1', [userId]))[0].encrypted_password;

// Sign-up as Auth writes it: an unconfirmed user with a password.
const signUp = async (email, extra = {}) => {
  const columns = ['email', 'encrypted_password', ...Object.keys(extra)];
  const [u] = await ownerRows(
    `insert into auth.users (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    [email, HASH, ...Object.values(extra)],
  );
  return u.id;
};

// Several statements in one transaction, as the owner.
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

const id = {};

// ---------------------------------------------------------------------------
// Passwords set before the address was proved
// ---------------------------------------------------------------------------

test('a password chosen before the email address was proved is cleared when it is proved', async () => {
  // Someone signs up with another person's address and a password of their own.
  const victim = await signUp('victim@example.test');
  assert.equal(await password(victim), HASH);
  // Other writes to the unconfirmed account (a repeated sign-up, a new confirmation email) change nothing.
  await ownerRows("update auth.users set raw_user_meta_data = '{\"full_name\": \"Someone\"}' where id = $1", [victim]);
  assert.equal(await password(victim), HASH);
  // The real owner clicks the link in the confirmation email.
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [victim]);
  assert.equal(await password(victim), null);
});

test('a password chosen after the address was proved is kept', async () => {
  const user = await signUp('chooses-later@example.test');
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [user]);
  await ownerRows('update auth.users set encrypted_password = $2 where id = $1', [user, HASH]);
  // Later writes, including Auth touching the confirmation time again, leave it alone.
  await ownerRows("update auth.users set raw_user_meta_data = '{}' where id = $1", [user]);
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [user]);
  assert.equal(await password(user), HASH);
});

test('users created already confirmed keep their password', async () => {
  // One statement: a seed script or an import.
  const seeded = await signUp('seeded@example.test', { email_confirmed_at: new Date() });
  assert.equal(await password(seeded), HASH);

  // Auth's admin API: insert, then confirm, inside one transaction.
  const byAdmin = await inOneTransaction(async (q) => {
    const { rows: [u] } = await q('insert into auth.users (email, encrypted_password) values ($1, $2) returning id', ['made-by-admin@example.test', HASH]);
    await q("update auth.users set raw_user_meta_data = '{}' where id = $1", [u.id]);
    await q('update auth.users set email_confirmed_at = now() where id = $1', [u.id]);
    await q('update auth.users set email_confirmed_at = now() where id = $1', [u.id]);
    return u.id;
  });
  assert.equal(await password(byAdmin), HASH);

  // Several users made and confirmed in one transaction.
  const batch = await inOneTransaction(async (q) => {
    const { rows: made } = await q(
      "insert into auth.users (email, encrypted_password) select 'batch-' || n || '@example.test', $1 from generate_series(1, 5) n returning id", [HASH]);
    await q("update auth.users set email_confirmed_at = now() where email like 'batch-%@example.test'");
    return made.map((u) => u.id);
  });
  for (const user of batch) assert.equal(await password(user), HASH);
});

test('creating one user does not shield another unconfirmed account in the same transaction', async () => {
  const waiting = await signUp('waiting@example.test');
  await inOneTransaction(async (q) => {
    await q('insert into auth.users (email, encrypted_password, email_confirmed_at) values ($1, $2, now())', ['bystander@example.test', HASH]);
    await q('update auth.users set email_confirmed_at = now() where id = $1', [waiting]);
  });
  assert.equal(await password(waiting), null);
});

test('the exemption ends with the transaction that created the user', async () => {
  // Same database connection throughout, as with Auth's connection pool.
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows: [u] } = await client.query('insert into auth.users (email, encrypted_password) values ($1, $2) returning id', ['same-connection@example.test', HASH]);
    await client.query('commit');
    await client.query('begin');
    await client.query('update auth.users set email_confirmed_at = now() where id = $1', [u.id]);
    await client.query('commit');
    assert.equal(await password(u.id), null);
  } finally {
    client.release();
  }
});

test('only a user really created in the transaction is exempt', async () => {
  // An insert that changes nothing (the account already exists) does not shield that account.
  const waiting = await signUp('insert-again@example.test');
  await inOneTransaction(async (q) => {
    await q('insert into auth.users (id, email, encrypted_password) values ($1, $2, $3) on conflict do nothing', [waiting, 'insert-again@example.test', HASH]);
    await q('update auth.users set email_confirmed_at = now() where id = $1', [waiting]);
  });
  assert.equal(await password(waiting), null);

  // Nor does an insert that was rolled back, on the same connection.
  const other = await signUp('rolled-back@example.test');
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('insert into auth.users (email, encrypted_password) values ($1, $2)', ['never-made@example.test', HASH]);
    await client.query('rollback');
    await client.query('begin');
    await client.query('update auth.users set email_confirmed_at = now() where id = $1', [other]);
    await client.query('commit');
  } finally {
    client.release();
  }
  assert.equal(await password(other), null);
});

test('the first proof of a phone number clears an earlier password too, a second address does not', async () => {
  const byPhone = await signUp(null);
  await ownerRows('update auth.users set phone_confirmed_at = now() where id = $1', [byPhone]);
  assert.equal(await password(byPhone), null);

  // Someone with a proven email address and their own password adds a phone number later.
  const settled = await signUp('adds-phone@example.test');
  await ownerRows('update auth.users set email_confirmed_at = now() where id = $1', [settled]);
  await ownerRows('update auth.users set encrypted_password = $2 where id = $1', [settled, HASH]);
  await ownerRows('update auth.users set phone_confirmed_at = now() where id = $1', [settled]);
  assert.equal(await password(settled), HASH);
});

test('new users still get a profile, and users cannot touch auth.users themselves', async () => {
  const user = await createUser('profile-check@example.test', 'Profile Check');
  const [profile] = await ownerRows('select full_name, role from public.profiles where id = $1', [user]);
  assert.deepEqual(profile, { full_name: 'Profile Check', role: null });
  await assert.rejects(rows(user, 'update auth.users set email_confirmed_at = null where id = $1', [user]), /permission denied/);
  await assert.rejects(rows(user, 'select encrypted_password from auth.users'), /permission denied/);
  await assert.rejects(rows(null, 'select email from auth.users'), /permission denied/);
});

// ---------------------------------------------------------------------------
// One organisation per user
// ---------------------------------------------------------------------------

// An invitation as invite_to_organisation would write it. Returns its token.
const invitationFor = async (email, organisation, userRole, membershipRole) => {
  const [inv] = await ownerRows(
    'insert into public.invitations (email, organisation_id, user_role, membership_role, invited_by) values ($1, $2, $3, $4, $5) returning token',
    [email, organisation, userRole, membershipRole, id.admin],
  );
  return inv.token;
};
const membership = async (user) =>
  ownerRows('select organisation_id, role from public.memberships where user_id = $1', [user]);
const refusedWith = (code, message) => (error) => {
  assert.equal(error.code, code);
  assert.match(error.message, message);
  return true;
};

test('setup: a T-Placement admin, two employers and a college', async () => {
  id.admin = await makeAdmin('safety-admin@example.test');
  ({ user: id.userA, org: id.orgA } = await makeEmployer('safety-a@example.test', 'Safety A Ltd'));
  ({ user: id.userB, org: id.orgB } = await makeEmployer('safety-b@example.test', 'Safety B Ltd'));
  ({ org: id.college } = await makeCollege('Safety College', 'safety-college.example.test', 'staff@safety-college.example.test'));
});

test('a user cannot be put in two organisations, whoever tries', async () => {
  await assert.rejects(
    ownerRows("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'member')", [id.userA, id.orgB]),
    /memberships_user_id_key/,
  );
});

test('someone who already has an organisation cannot create another', async () => {
  const again = () => rpc(id.userA, 'create_employer_organisation', { p_name: 'Second Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' });
  await assert.rejects(again(), refusedWith('P0001', /^You already belong to an organisation\.$/));
  // A team member who joined by invitation cannot either.
  id.colleague = await createUser('safety-colleague@example.test');
  assert.equal(await rpc(id.colleague, 'accept_invitation', { p_token: await invitationFor('safety-colleague@example.test', id.orgA, 'employer', 'member') }), 'employer');
  await assert.rejects(
    rpc(id.colleague, 'create_employer_organisation', { p_name: 'Side Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' }),
    refusedWith('P0001', /^You already belong to an organisation\.$/),
  );
  const [{ n }] = await ownerRows("select count(*)::int as n from public.organisations where type = 'employer'");
  assert.equal(n, 2);
});

test('two sign-up requests at the same moment still make one organisation', async () => {
  const user = await createUser('safety-double@example.test');
  const call = "select public.create_employer_organisation(p_name => $1, p_postcode => 'MK40 1AA', p_region => 'east_of_england')";
  const first = await open(user);
  const second = await open(user);
  await first.q(call, ['Double One Ltd']);
  const waiting = second.q(call, ['Double Two Ltd']).then(() => 'created', (error) => error);
  await sleep(150);
  await first.commit();
  const outcome = await waiting;
  await second.rollback();
  assert.equal(outcome.code, 'P0001');
  assert.match(outcome.message, /already belong to an organisation/);
  assert.equal((await membership(user)).length, 1);
});

test('an invitation to a second organisation is refused and stays open', async () => {
  const token = await invitationFor('safety-a@example.test', id.orgB, 'employer', 'admin');
  await assert.rejects(rpc(id.userA, 'accept_invitation', { p_token: token }), refusedWith('P0001', /^You already belong to another organisation\.$/));
  assert.deepEqual(await membership(id.userA), [{ organisation_id: id.orgA, role: 'admin' }]);
  const [inv] = await ownerRows('select accepted_at from public.invitations where token = $1', [token]);
  assert.equal(inv.accepted_at, null);
});

test('accepting an invitation to your own organisation still works and never lowers your role', async () => {
  // A plain member is offered admin: they become one.
  await rpc(id.colleague, 'accept_invitation', { p_token: await invitationFor('safety-colleague@example.test', id.orgA, 'employer', 'admin') });
  assert.deepEqual(await membership(id.colleague), [{ organisation_id: id.orgA, role: 'admin' }]);
  // An admin accepts an old invitation that offered less: they stay an admin.
  await rpc(id.userA, 'accept_invitation', { p_token: await invitationFor('safety-a@example.test', id.orgA, 'employer', 'member') });
  assert.deepEqual(await membership(id.userA), [{ organisation_id: id.orgA, role: 'admin' }]);
});

test('someone removed from an organisation can join another', async () => {
  assert.equal((await as(id.userA, (q) => q('delete from public.memberships where user_id = $1', [id.colleague]))).rowCount, 1);
  await rpc(id.colleague, 'accept_invitation', { p_token: await invitationFor('safety-colleague@example.test', id.orgB, 'employer', 'member') });
  assert.deepEqual(await membership(id.colleague), [{ organisation_id: id.orgB, role: 'member' }]);
});

test('college staff and students are held to the same rule', async () => {
  // An employer cannot also join a college, and a student invitation does not create a membership.
  const staffToken = await invitationFor('safety-b@example.test', id.college, 'college', 'member');
  await assert.rejects(rpc(id.userB, 'accept_invitation', { p_token: staffToken }), /already set up as employer/);
  // (The invitation confirms a student who has already set up their account.)
  const student = await makeStudent('safety-student@example.test', id.college);
  assert.equal(await rpc(student, 'accept_invitation', { p_token: await invitationFor('safety-student@example.test', id.college, 'student', null) }), 'student');
  assert.deepEqual(await membership(student), []);
  await assert.rejects(
    rpc(student, 'create_employer_organisation', { p_name: 'Student Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' }),
    /already set up as student/,
  );
});

test('signed-out callers cannot use either function', async () => {
  await assert.rejects(rpc(null, 'create_employer_organisation', { p_name: 'Anon Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' }), /permission denied/);
  await assert.rejects(rpc(null, 'accept_invitation', { p_token: '00000000-0000-0000-0000-000000000000' }), /permission denied/);
});
