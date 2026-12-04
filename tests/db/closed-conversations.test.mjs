// A conversation that is over takes no more messages (except from T-Placement), and an
// employer that is not verified cannot write to students. Reading never changes.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, refused, daysFromToday, forgetLimits,
  makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, joinOrganisation, makeLiveListing,
  setOrganisationStatus, placeStudent, threadOf,
} from './helpers.mjs';

const id = {};
let n = 0;
const CLOSED = /^This conversation is closed\.$/;

const write = (who, thread, body = 'A message.') =>
  rows(who, 'insert into public.messages (thread_id, body) values ($1, $2) returning id', [thread, body]);
const read = async (who, thread) =>
  (await rows(who, 'select id from public.messages where thread_id = $1', [thread])).length;
const messageCount = async (thread) =>
  (await ownerRows('select count(*)::int as n from public.messages where thread_id = $1', [thread]))[0].n;
const student = () => {
  n += 1;
  return makeStudent(`student-${n}@closed.example.test`, id.college);
};
const move = (who, application, status, reason) =>
  rpc(who, 'set_application_status', { p_application_id: application, p_status: status, ...(reason ? { p_reason: reason } : {}) });

// A student applies, and the student and the employer exchange one message each.
async function applicationWithMessages(listing = id.listing) {
  const who = await student();
  const application = await rpc(who, 'apply_to_listing', { p_listing_id: listing });
  const thread = await threadOf('application_id', application);
  await write(who, thread, 'Hello, I have applied.');
  await write(id.member, thread, 'Thanks for applying.');
  return { who, application, thread };
}

// Everyone who is refused, and that the refusal leaves nothing behind.
async function assertClosed(thread, who) {
  const before = await messageCount(thread);
  const notified = (await ownerRows("select count(*)::int as n from public.notifications where kind = 'message_received'"))[0].n;
  for (const sender of [id.member, id.boss, who, id.tutor]) {
    await assert.rejects(write(sender, thread), refused('P0001', CLOSED));
  }
  assert.equal(await messageCount(thread), before);
  assert.equal((await ownerRows("select count(*)::int as n from public.notifications where kind = 'message_received'"))[0].n, notified);
  // Everyone who could read the thread before still can.
  for (const reader of [id.member, id.boss, who, id.tutor, id.admin]) {
    assert.equal(await read(reader, thread), before);
  }
  // T-Placement can still write, and what it writes is read by the others.
  await write(id.admin, thread, 'A note from T-Placement.');
  assert.equal(await read(who, thread), before + 1);
  assert.equal(await read(id.member, thread), before + 1);
}

before(async () => {
  id.admin = await makeAdmin('closed-admin@example.test');
  const college = await makeCollege('Closed College', 'closed.example.test', 'tutor@closed.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  const employer = await makeVerifiedEmployer('closed-boss@example.test', 'Closed Engineering Ltd', id.admin);
  id.boss = employer.user;
  id.employer = employer.org;
  id.member = await joinOrganisation('closed-member@example.test', employer.org);
  id.listing = await makeLiveListing(employer.user, employer.org, { places: 20 });
  id.outsider = (await makeVerifiedEmployer('closed-outsider@example.test', 'Closed Outsider Ltd', id.admin)).user;
});

// The same people write on many threads here, faster than the limit on messages allows.
beforeEach(forgetLimits);

test('nobody but T-Placement writes on the thread of an application that was not successful', async () => {
  const { who, application, thread } = await applicationWithMessages();
  await move(id.boss, application, 'rejected', 'We have filled the place.');
  await assertClosed(thread, who);
});

test('nobody but T-Placement writes on the thread of a withdrawn application', async () => {
  const { who, application, thread } = await applicationWithMessages();
  await rpc(who, 'withdraw_application', { p_application_id: application });
  await assertClosed(thread, who);
});

test('messages on an application that is still open work as before', async () => {
  const { who, application, thread } = await applicationWithMessages();
  for (const status of ['shortlisted', 'offered']) {
    await move(id.boss, application, status);
    await write(who, thread);
    await write(id.member, thread);
    await write(id.tutor, thread);
  }
  assert.equal(await messageCount(thread), 8);
  // The employer is told about the student's message, as before.
  assert.ok((await ownerRows(
    "select 1 from public.notifications where user_id = $1 and kind = 'message_received' and payload ->> 'thread_id' = $2",
    [id.boss, thread])).length >= 1);
});

test('messages on a placement, and on the application it came from, work as before', async () => {
  const who = await student();
  const { application, placement } = await placeStudent(who, id.boss, id.listing);
  const placementThread = await threadOf('placement_id', placement);
  const applicationThread = await threadOf('application_id', application);
  for (const thread of [placementThread, applicationThread]) {
    await write(who, thread);
    await write(id.member, thread);
    await write(id.tutor, thread);
  }
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await rpc(id.tutor, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: 'Half term.' });
  await write(who, placementThread);
  await write(id.member, placementThread);

  // A completed placement stays open too.
  await rpc(id.tutor, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  await ownerRows(
    `insert into public.hours_logs (placement_id, work_date, hours, status)
     select $1, d::date, 11.25, 'confirmed' from generate_series($2::date, $2::date + 27, '1 day') d`,
    [placement, daysFromToday(-29)]);
  await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'complete' });
  await write(who, placementThread, 'Thank you for having me.');
  await write(id.member, placementThread, 'Good luck with the rest of your course.');
  assert.equal(await messageCount(placementThread), 7);
});

test('a placement that was refused, cancelled or ended early closes its thread and its application\'s', async () => {
  const endings = {
    rejected: async (who, placement) =>
      rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: false, p_reason: 'Too far to travel.' }),
    cancelled: async (who, placement) =>
      rpc(who, 'set_placement_status', { p_placement_id: placement, p_status: 'cancelled' }),
    ended_early: async (who, placement) => {
      await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
      await rpc(id.boss, 'set_placement_status', { p_placement_id: placement, p_status: 'ended_early', p_reason: 'It did not work out.' });
    },
  };
  for (const [status, end] of Object.entries(endings)) {
    const who = await student();
    const { application, placement } = await placeStudent(who, id.boss, id.listing);
    const placementThread = await threadOf('placement_id', placement);
    const applicationThread = await threadOf('application_id', application);
    await write(who, placementThread);
    await write(id.member, applicationThread);
    await end(who, placement);
    assert.equal((await ownerRows('select status from public.placements where id = $1', [placement]))[0].status, status);
    await assertClosed(placementThread, who);
    await assertClosed(applicationThread, who);
  }
});

test('members of an employer that is not verified cannot write, on applications or placements', async () => {
  const employer = await makeVerifiedEmployer('closed-suspended@example.test', 'Closed Suspended Ltd', id.admin);
  const listing = await makeLiveListing(employer.user, employer.org, { places: 5 });
  const [applicant, placed] = [await student(), await student()];
  const application = await rpc(applicant, 'apply_to_listing', { p_listing_id: listing });
  const applicationThread = await threadOf('application_id', application);
  const placementThread = await threadOf('placement_id', (await placeStudent(placed, employer.user, listing)).placement);
  await write(employer.user, applicationThread);
  await write(employer.user, placementThread);

  const NOT_VERIFIED = /^Your organisation cannot send messages while it is not verified\.$/;
  for (const status of ['suspended', 'rejected', 'pending']) {
    await setOrganisationStatus(id.admin, employer.org, status, status === 'pending' ? undefined : 'Under review.');
    await assert.rejects(write(employer.user, applicationThread), refused('P0001', NOT_VERIFIED));
    await assert.rejects(write(employer.user, placementThread), refused('P0001', NOT_VERIFIED));
  }
  // It can still read what was said, and the others can still write.
  assert.equal(await read(employer.user, applicationThread), 1);
  await write(applicant, applicationThread, 'Is my application still being looked at?');
  await write(id.tutor, placementThread, 'We are looking into this.');
  await write(id.admin, placementThread, 'A note from T-Placement.');
  assert.equal(await read(employer.user, placementThread), 3);

  await setOrganisationStatus(id.admin, employer.org, 'verified');
  await write(employer.user, applicationThread, 'We are back.');
});

test('someone who cannot read a thread learns nothing from trying to write on it', async () => {
  const { who, application, thread } = await applicationWithMessages();
  const open = (await applicationWithMessages()).thread;
  await rpc(who, 'withdraw_application', { p_application_id: application });
  for (const target of [thread, open, '00000000-0000-4000-8000-000000000000']) {
    await assert.rejects(write(id.outsider, target), refused('42501', /row-level security/));
  }
});
