// A message or a concern needs something a person can read (confirmation round, #49).
//
// messages.body and reports.body only had to be at least one character long. A message of one
// space, a zero-width space or three Braille blanks went to the student, with a "new message"
// notice, and a safeguarding concern with nothing in it went to T-Placement and the college.
// Both are now refused as a blank answer is elsewhere (private.is_blank, 20261204102600):
// "Write a message." and "Say what happened.", whoever sends them, T-Placement included.
//
// Characters are written as code points, so that none of them hides in this file.

import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  rows, ownerRows, rpc, refused, forgetLimits,
  makeAdmin, makeCollege, makeCollegeStaff, makeStudent, makeEmployer, makeVerifiedEmployer,
  makeLiveListing, placeStudent, threadOf,
} from './helpers.mjs';

const id = {};
const cp = (...points) => String.fromCodePoint(...points);

const BLANKS = {
  'one space': ' ',
  'spaces, a tab and a new line': '  \t\n ',
  'a zero-width space': cp(0x200b),
  'three Braille pattern blanks': cp(0x2800, 0x2800, 0x2800),
  'a no-break space and a variation selector': cp(0x00a0, 0xfe0f),
  'a tag space': cp(0xe0020),
};
const WRITE_A_MESSAGE = /^Write a message\.$/;
const SAY_WHAT_HAPPENED = /^Say what happened\.$/;

const write = (user, thread, body) =>
  rows(user, 'insert into public.messages (thread_id, body) values ($1, $2)', [thread, body]);
const report = (user, fields) => {
  const columns = Object.keys(fields);
  return rows(user,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(fields));
};
const messagesOn = async (thread) =>
  (await ownerRows('select body from public.messages where thread_id = $1 order by created_at', [thread])).map((m) => m.body);
const told = async (users, kind) =>
  (await ownerRows('select count(*)::int as n from public.notifications where user_id = any($1) and kind = $2', [users, kind]))[0].n;
const concernCount = async () => (await ownerRows('select count(*)::int as n from public.reports'))[0].n;

before(async () => {
  id.admin = await makeAdmin('blank-admin@example.test');
  const college = await makeCollege('Blank College', 'blank-college.example.test', 'admin@blank-college.example.test');
  id.college = college.org;
  id.approver = college.staff;
  id.tutor = await makeCollegeStaff('tutor@blank-college.example.test', id.college);
  ({ user: id.boss, org: id.org } = await makeVerifiedEmployer('boss@blank.example.test', 'Blank Ltd', id.admin));
  id.listing = await makeLiveListing(id.boss, id.org, { places: 3 });
  id.placed = await makeStudent('placed@blank-college.example.test', id.college);
  const { placement } = await placeStudent(id.placed, id.boss, id.listing);
  id.placement = placement;
  await rpc(id.approver, 'decide_placement', { p_placement_id: placement, p_approve: true });
  id.applicant = await makeStudent('applicant@blank-college.example.test', id.college);
  const application = await rpc(id.applicant, 'apply_to_listing', { p_listing_id: id.listing });
  id.placementThread = await threadOf('placement_id', placement);
  id.applicationThread = await threadOf('application_id', application);
  ({ user: id.outsider } = await makeEmployer('outsider@blank.example.test', 'Elsewhere Ltd'));
});

beforeEach(() => forgetLimits());

test('a message with nothing to read is refused, from every side, T-Placement included', async () => {
  const writers = [
    ['the employer, to the applicant', id.boss, id.applicationThread],
    ['the employer, to the placed student', id.boss, id.placementThread],
    ['the applicant', id.applicant, id.applicationThread],
    ['the placed student', id.placed, id.placementThread],
    ['college staff', id.tutor, id.placementThread],
    ['T-Placement', id.admin, id.placementThread],
  ];
  for (const [label, body] of Object.entries(BLANKS)) {
    for (const [who, user, thread] of writers) {
      await assert.rejects(write(user, thread, body), refused('P0001', WRITE_A_MESSAGE), `${who}: ${label}`);
    }
  }
  assert.deepEqual(await messagesOn(id.applicationThread), []);
  assert.deepEqual(await messagesOn(id.placementThread), []);
  assert.equal(await told([id.placed, id.applicant, id.boss, id.tutor], 'message_received'), 0);
});

test('nor can a trusted role save one', async () => {
  await assert.rejects(
    ownerRows('insert into public.messages (thread_id, sender_id, body) values ($1, $2, $3)', [id.placementThread, id.boss, cp(0x2800)]),
    refused('P0001', WRITE_A_MESSAGE));
});

test('someone who cannot read a thread gets the same answer whether it exists or not', async () => {
  for (const thread of [id.placementThread, randomUUID()]) {
    await assert.rejects(write(id.outsider, thread, ' '), refused('P0001', WRITE_A_MESSAGE));
    await assert.rejects(write(id.outsider, thread, 'Hello.'), refused('42501', /row-level security/));
  }
});

test('a concern with nothing to read is refused, on a placement, on a listing or on nothing in particular', async () => {
  const raisers = [
    ['the employer, on the placement', id.boss, { placement_id: id.placement }],
    ['the placed student, on the placement', id.placed, { placement_id: id.placement }],
    ['the applicant, on the listing', id.applicant, { listing_id: id.listing }],
    ['college staff, on the placement', id.tutor, { placement_id: id.placement }],
    ['T-Placement, on the listing', id.admin, { listing_id: id.listing }],
    ['an employer elsewhere, on nothing in particular', id.outsider, {}],
  ];
  const before = await concernCount();
  for (const [label, body] of Object.entries(BLANKS)) {
    for (const [who, user, about] of raisers) {
      await assert.rejects(report(user, { ...about, category: 'safeguarding', body }), refused('P0001', SAY_WHAT_HAPPENED), `${who}: ${label}`);
    }
  }
  assert.equal(await concernCount(), before);
  assert.equal(await told([id.admin, id.tutor, id.approver], 'report_raised'), 0);
  await assert.rejects(
    ownerRows("insert into public.reports (raised_by, category, body) values ($1, 'other', $2)", [id.boss, cp(0x200b)]),
    refused('P0001', SAY_WHAT_HAPPENED));
});

test('words with spaces or invisible characters around them still go, and so does an emoji on its own', async () => {
  const sent = [`${cp(0x200b)}See you at nine.  `, cp(0x1f44d), 'Ok'];
  for (const body of sent) await write(id.boss, id.placementThread, body);
  assert.deepEqual(await messagesOn(id.placementThread), sent);
  assert.equal(await told([id.placed], 'message_received'), 1);

  const before = await concernCount();
  await report(id.placed, { placement_id: id.placement, category: 'safeguarding', body: `  ${cp(0x2800)}Someone shouted at me.` });
  assert.equal(await concernCount(), before + 1);
  assert.ok(await told([id.admin], 'report_raised') >= 1);
});
