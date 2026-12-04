// What one account can make other people pay for is limited in the database, where calling
// the API directly cannot go round it.
//   * A step repeated before anyone has read about it does not pile up notifications: the
//     unread one comes back to the top.
//   * Counted limits for signed-in users (T-Placement admins and trusted roles are not
//     limited): messages, reports, self-found placements, changes of college, invitations.
//     A request that asks for more than is left gets nothing and uses nothing up.
//
// The limits count in fixed windows of time (a minute, ten minutes, a day). Steps that must
// fall in the same window run in one transaction, which keeps one clock reading.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  pool, as, rows, ownerRows, rpc, refused, daysFromToday,
  createUser, makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeVerifiedEmployer, joinOrganisation,
  makeLiveListing, placeStudent, setOrganisationStatus, threadOf,
} from './helpers.mjs';

const id = {};
let n = 0;

const TOO_QUICK = /^You are sending messages too quickly\. Wait a minute, then try again\.$/;
const TOO_MANY_REPORTS = /^You have sent a lot of reports in the last few minutes\. Wait a few minutes, then send this one\. If someone is in immediate danger, call 999\.$/;

const writeOne = 'insert into public.messages (thread_id, body) values ($1, $2)';
const reportOne = "insert into public.reports (category, body) values ('safeguarding', $1)";
const messageCount = async (thread) =>
  (await ownerRows('select count(*)::int as n from public.messages where thread_id = $1', [thread]))[0].n;
const notificationCount = async (kind) =>
  (await ownerRows('select count(*)::int as n from public.notifications where kind = $1', [kind]))[0].n;

// Runs each step as this person inside one transaction. A refused step is undone on its own
// (a savepoint), as a separate request would be. Returns what happened to each step.
const inOneGo = (user, steps) => as(user, async (q) => {
  const outcomes = [];
  for (const [text, params] of steps) {
    await q('savepoint step');
    try {
      const result = await q(text, params);
      await q('release savepoint step');
      outcomes.push({ rows: result.rows });
    } catch (error) {
      await q('rollback to savepoint step');
      outcomes.push({ error });
    }
  }
  return outcomes;
});
const refusedSteps = (outcomes) => outcomes.filter((o) => o.error);

// One request as this person, made when the count for `key` in the current window already
// stands at `hits`. Nothing is kept afterwards.
async function afterUsing(key, window, hits, user, text, params) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(
      `insert into private.rate_counts (key, started, hits)
       values ($1, date_bin($2::interval, now(), timestamptz '2020-01-01 00:00:00+00'), $3)
       on conflict (key, started) do update set hits = excluded.hits`, [key, window, hits]);
    await client.query('set local role authenticated');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: 'authenticated' })]);
    return await client.query(text, params);
  } finally {
    await client.query('rollback');
    client.release();
  }
}

// A placement at the employer that the college approved and the employer started.
async function running() {
  n += 1;
  const student = await makeStudent(`flood-${n}@floods.example.test`, id.college);
  const listing = await makeLiveListing(id.boss, id.employer, { title: `Flood placement ${n}` });
  const { placement } = await placeStudent(student, id.boss, listing);
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  return { student, placement, thread: await threadOf('placement_id', placement) };
}

before(async () => {
  id.admin = await makeAdmin('floods-admin@example.test');
  id.admin2 = await makeAdmin('floods-admin2@example.test');
  const college = await makeCollege('Floods College', 'floods.example.test', 'tutor@floods.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  id.tutor2 = await makeCollegeStaff('tutor2@floods.example.test', college.org);
  const other = await makeCollege('Other Floods College', 'otherfloods.example.test', 'tutor@otherfloods.example.test');
  id.otherCollege = other.org;
  id.otherTutor = other.staff;
  const employer = await makeVerifiedEmployer('floods-boss@example.test', 'Floods Ltd', id.admin);
  id.boss = employer.user;
  id.employer = employer.org;
  id.member = await joinOrganisation('floods-member@example.test', employer.org);
});

test('a step repeated before anyone has read about it brings the unread notification back to the top', async () => {
  const { student, placement } = await running();
  for (let i = 0; i < 5; i += 1) {
    await rpc(id.member, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: 'A short break.' });
    await rpc(id.member, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  }
  const unread = async (user) => (await ownerRows(
    `select kind from public.notifications
     where user_id = $1 and read_at is null and payload ->> 'placement_id' = $2 and kind in ('placement_paused', 'placement_in_progress')
     order by created_at desc, id desc`, [user, placement])).map((r) => r.kind);
  for (const user of [student, id.tutor, id.tutor2, id.boss]) {
    assert.deepEqual(await unread(user), ['placement_in_progress', 'placement_paused'], 'one of each, the latest first');
  }

  // Once read, the next pause is news again.
  await rows(student, "update public.notifications set read_at = now() where read_at is null and payload ->> 'placement_id' = $1", [placement]);
  await rpc(id.member, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: 'Another break.' });
  assert.deepEqual(await unread(student), ['placement_paused']);
  const all = await ownerRows(
    "select count(*)::int as n from public.notifications where user_id = $1 and kind = 'placement_paused' and payload ->> 'placement_id' = $2",
    [student, placement]);
  assert.equal(all[0].n, 2);
});

test('suspending an employer again before the colleges have read the first notice tells them once', async () => {
  const employer = await makeVerifiedEmployer('floods-twice@example.test', 'Floods Twice Ltd', id.admin);
  const student = await makeStudent('twice@floods.example.test', id.college);
  const listing = await makeLiveListing(employer.user, employer.org);
  const { placement } = await placeStudent(student, employer.user, listing);
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });

  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'Under review.');
  await setOrganisationStatus(id.admin, employer.org, 'verified');
  await setOrganisationStatus(id.admin, employer.org, 'suspended', 'Under review again.');
  for (const tutor of [id.tutor, id.tutor2]) {
    const [notes] = await ownerRows(
      `select count(*)::int as n from public.notifications
       where user_id = $1 and kind = 'placement_employer_suspended' and read_at is null and payload ->> 'placement_id' = $2`,
      [tutor, placement]);
    assert.equal(notes.n, 1);
  }
});

test('messages: 10 a minute for each sender; a request for more gets nothing', async () => {
  const { student, thread } = await running();
  const before = await messageCount(thread);
  const told = await notificationCount('message_received');
  await assert.rejects(
    rows(id.member, "insert into public.messages (thread_id, body) select $1, 'Hello ' || g from generate_series(1, 25) g", [thread]),
    refused('P0001', TOO_QUICK));
  assert.equal(await messageCount(thread), before);
  assert.equal(await notificationCount('message_received'), told);

  // Ten in the same minute, then one more.
  const outcomes = await inOneGo(id.member, [
    ...Array.from({ length: 10 }, (_, i) => [writeOne, [thread, `Message ${i + 1}`]]),
    [writeOne, [thread, 'One too many']],
  ]);
  assert.equal(refusedSteps(outcomes).length, 1);
  assert.match(outcomes[10].error.message, TOO_QUICK);
  assert.equal(await messageCount(thread), before + 10);

  // Nobody else on the thread is held back by it.
  await rows(student, writeOne, [thread, 'Thanks for all the messages.']);
  await rows(id.boss, writeOne, [thread, 'Sorry about that.']);
});

test('messages: 500 a day for each sender', async () => {
  const { thread } = await running();
  await assert.rejects(
    afterUsing(`messages a day:${id.boss}`, '1 day', 500, id.boss, writeOne, [thread, 'Hello again.']),
    refused('P0001', /^You have sent a lot of messages today\. Try again tomorrow\.$/));
  await afterUsing(`messages a day:${id.boss}`, '1 day', 499, id.boss, writeOne, [thread, 'Hello again.']);
});

test('reports: 20 in ten minutes and 50 a day for each person; a request for more tells nobody', async () => {
  const nobody = await createUser('floods-nobody@example.test', 'No Role');
  const told = await notificationCount('report_raised');
  await assert.rejects(
    rows(nobody, "insert into public.reports (category, body) select 'safeguarding', 'noise ' || g from generate_series(1, 21) g"),
    refused('P0001', TOO_MANY_REPORTS));
  assert.equal((await ownerRows('select count(*)::int as n from public.reports where raised_by = $1', [nobody]))[0].n, 0);
  assert.equal(await notificationCount('report_raised'), told);

  const outcomes = await inOneGo(nobody, [
    ...Array.from({ length: 20 }, (_, i) => [reportOne, [`Concern ${i + 1}`]]),
    [reportOne, ['One too many']],
  ]);
  assert.equal(refusedSteps(outcomes).length, 1);
  assert.match(outcomes[20].error.message, TOO_MANY_REPORTS);
  assert.equal((await ownerRows('select count(*)::int as n from public.reports where raised_by = $1', [nobody]))[0].n, 20);

  // Someone else can still raise one.
  const someone = await createUser('floods-someone@example.test', 'Someone');
  await rows(someone, reportOne, ['Something I saw.']);

  await assert.rejects(
    afterUsing(`reports a day:${someone}`, '1 day', 50, someone, reportOne, ['And another.']),
    refused('P0001', /^You have sent a lot of reports today\. Try again tomorrow, or contact T-Placement\. If someone is in immediate danger, call 999\.$/));
});

test('a student logs at most 3 placements of their own a day', async () => {
  const student = await makeStudent('self-found@floods.example.test', id.college);
  const logged = await notificationCount('self_found_placement_logged');
  const logIt = [
    `select public.log_self_found_placement(p_role_title => 'Helper', p_start_date => $1, p_end_date => $2, p_employer_id => $3) as id`,
    [daysFromToday(10), daysFromToday(20), id.employer],
  ];
  const cancel = "select public.set_placement_status(p.id, 'cancelled') from public.placements p where p.student_id = $1 and p.status = 'awaiting_approval'";
  const outcomes = await inOneGo(student, [logIt, [cancel, [student]], logIt, [cancel, [student]], logIt, [cancel, [student]], logIt]);
  assert.equal(refusedSteps(outcomes).length, 1);
  assert.match(outcomes[6].error.message, /^You have logged 3 placements today\. Try again tomorrow, or ask your college\.$/);
  assert.equal((await ownerRows("select count(*)::int as n from public.placements where student_id = $1 and source = 'self_found'", [student]))[0].n, 3);
  // Each of the employer's two members heard about each of the three.
  assert.equal(await notificationCount('self_found_placement_logged'), logged + 6);
});

test('a student chooses a college at most 3 times a day, and each college hears once', async () => {
  const anyone = await createUser('floods-anyone@example.test', 'Anyone');
  const onboard = (college) => [
    `select public.complete_student_onboarding(p_full_name => 'A Student', p_date_of_birth => '2009-05-01', p_college_id => $1,
       p_route_id => 9::smallint, p_t_level_subject => 'Engineering', p_year_of_study => 1::smallint, p_postcode => 'MK40 1AA')`,
    [college],
  ];
  const outcomes = await inOneGo(anyone, [onboard(id.college), onboard(id.otherCollege), onboard(id.college), onboard(id.otherCollege)]);
  assert.equal(refusedSteps(outcomes).length, 1);
  assert.match(outcomes[3].error.message, /^You have changed college 3 times today\. Try again tomorrow, or ask your college\.$/);
  assert.deepEqual(await ownerRows('select college_id from public.students where profile_id = $1', [anyone]), [{ college_id: id.college }]);

  // Saving the same college again is not a change.
  await rpc(anyone, 'complete_student_onboarding', {
    p_full_name: 'A Student', p_date_of_birth: '2009-05-01', p_college_id: id.college,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });
  for (const tutor of [id.tutor, id.tutor2, id.otherTutor]) {
    const [notes] = await ownerRows(
      `select count(*)::int as n from public.notifications
       where user_id = $1 and kind = 'student_link_requested' and read_at is null and payload ->> 'student_id' = $2`, [tutor, anyone]);
    assert.equal(notes.n, 1);
  }
});

test('invitations: 5 a day to one address, 200 a day from one organisation', async () => {
  const invite = (email) => [
    "select public.invite_to_organisation(p_organisation_id => $1, p_email => $2, p_user_role => 'employer') as id",
    [id.employer, email],
  ];
  const outcomes = await inOneGo(id.boss, [
    ...Array.from({ length: 5 }, () => invite('again@example.test')),
    invite('AGAIN@example.test'),
    invite('someone-new@example.test'),
  ]);
  assert.equal(refusedSteps(outcomes).length, 1);
  assert.match(outcomes[5].error.message, /^You have invited this address 5 times today\. Try again tomorrow\.$/);

  await assert.rejects(
    afterUsing(`invitations a day:${id.employer}`, '1 day', 200, id.boss, ...invite('one-more@example.test')),
    refused('P0001', /^Your organisation has sent 200 invitations today\. Try again tomorrow\.$/));
});

test('T-Placement admins and trusted roles are not limited, and nobody reads the counts', async () => {
  const { thread } = await running();
  await rows(id.admin, "insert into public.messages (thread_id, body) select $1, 'From T-Placement ' || g from generate_series(1, 15) g", [thread]);
  await ownerRows("insert into public.messages (thread_id, body, sender_id) select $1, 'Loaded ' || g, $2 from generate_series(1, 30) g", [thread, id.boss]);
  await rows(id.admin, "insert into public.reports (category, body) select 'safeguarding', 'Checked ' || g from generate_series(1, 25) g");
  for (let i = 0; i < 6; i += 1) {
    await rpc(id.admin, 'invite_to_organisation', { p_organisation_id: id.employer, p_email: 'admin-sent@example.test', p_user_role: 'employer' });
  }

  for (const user of [id.member, id.admin, null]) {
    await assert.rejects(rows(user, 'select * from private.rate_counts'), (error) => error.code === '42501');
  }
});
