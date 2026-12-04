// Hours that can be trusted.
//   * The reviewer confirms the number they were shown, not whatever is stored by then.
//   * A student is not asked to check hours once the placement is over, because they could
//     not send them again. What was logged before the end can still be confirmed.
//   * A day is logged only from the day the college approved the placement.
//   * An employer confirms or queries hours only while it is active.
//   * A confirmation carries no note, and a day is queried once until the student sends it again.
//   * Missing or impossible values get a plain refusal.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  rows, ownerRows, rpc, call, overlap, refused, daysFromToday, todayIso,
  createUser, makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, makeLiveListing, joinOrganisation, placeStudent,
  setOrganisationStatus,
} from './helpers.mjs';

const id = {};
let n = 0;

const hoursRow = async (log) =>
  (await ownerRows('select hours::float8 as hours, status, review_note, reviewed_by from public.hours_logs where id = $1', [log]))[0];
const log = (student, placement, daysAgo, hours, note) =>
  rpc(student, 'log_hours', { p_placement_id: placement, p_work_date: daysFromToday(-daysAgo), p_hours: hours, ...(note ? { p_note: note } : {}) });
const confirm = (user, hoursLog, expected) =>
  rpc(user, 'review_hours', { p_hours_log_id: hoursLog, p_confirm: true, ...(expected === undefined ? {} : { p_expected_hours: expected }) });
const query = (user, hoursLog, note = 'Were you in that day?') =>
  rpc(user, 'review_hours', { p_hours_log_id: hoursLog, p_confirm: false, p_note: note });

// A placement that the college approved some days ago and the employer has started: at A
// unless another employer ({ user, org }) is given.
const running = async ({ approvedDaysAgo = 10, start = true, employer = { user: id.a, org: id.orgA } } = {}) => {
  n += 1;
  const student = await makeStudent(`hours-${n}@hours.example.test`, id.college);
  const listing = await makeLiveListing(employer.user, employer.org, { title: `Hours placement ${n}` });
  const { placement } = await placeStudent(student, employer.user, listing);
  await rpc(id.tutor, 'decide_placement', { p_placement_id: placement, p_approve: true });
  if (approvedDaysAgo > 0) {
    await ownerRows('update public.placements set college_decided_at = now() - make_interval(days => $2) where id = $1', [placement, approvedDaysAgo]);
  }
  if (start) await rpc(employer.user, 'set_placement_status', { p_placement_id: placement, p_status: 'in_progress' });
  return { student, placement };
};

before(async () => {
  id.admin = await makeAdmin('hours-admin@example.test');
  const college = await makeCollege('Hours College', 'hours.example.test', 'tutor@hours.example.test');
  id.college = college.org;
  id.tutor = college.staff;
  const other = await makeCollege('Other Hours College', 'otherhours.example.test', 'tutor@otherhours.example.test');
  id.otherTutor = other.staff;
  const a = await makeVerifiedEmployer('hours-a@example.test', 'Hours A Ltd', id.admin);
  id.a = a.user;
  id.orgA = a.org;
  id.memberOfA = await joinOrganisation('hours-a-member@example.test', id.orgA);
  id.b = (await makeVerifiedEmployer('hours-b@example.test', 'Hours B Ltd', id.admin)).user;
  id.nobody = await createUser('hours-nobody@example.test', 'No Role');
});

test('the employer confirms the hours it was shown, not what the student sent since', async () => {
  const { student, placement } = await running();
  const day = await log(student, placement, 1, 2);
  // The employer opens the page and sees 2 hours. The student sends the day again.
  assert.equal(await log(student, placement, 1, 12), day, 'sending a day again should change the same row');

  // Confirming without saying what was seen is refused: it would confirm 12.
  await assert.rejects(confirm(id.a, day), refused('P0001', /^Say how many hours you are confirming\.$/));
  await assert.rejects(confirm(id.a, day, 2), refused('P0001', /^These hours have changed since you opened the page\. Check them and try again\.$/));
  assert.deepEqual(await hoursRow(day), { hours: 12, status: 'submitted', review_note: null, reviewed_by: null });

  // A query about hours that have changed is refused too, when the reviewer says what they saw.
  await assert.rejects(
    rpc(id.a, 'review_hours', { p_hours_log_id: day, p_confirm: false, p_note: 'Only 2 hours?', p_expected_hours: 2 }),
    refused('P0001', /These hours have changed since you opened the page/));

  await confirm(id.memberOfA, day, 12);
  assert.deepEqual(await hoursRow(day), { hours: 12, status: 'confirmed', review_note: null, reviewed_by: id.memberOfA });
  await assert.rejects(confirm(id.a, day, 12), refused('P0001', /^These hours are already confirmed\.$/));
});

test('a confirmation and a change sent at the same moment cannot give confirmed hours nobody saw', async () => {
  const { student, placement } = await running();
  const day = await log(student, placement, 1, 2);
  // The student's change is in flight when the employer confirms the 2 hours on the page.
  const outcome = await overlap(
    { user: student, ...call('log_hours', { p_placement_id: placement, p_work_date: daysFromToday(-1), p_hours: 12 }) },
    { user: id.a, ...call('review_hours', { p_hours_log_id: day, p_confirm: true, p_expected_hours: 2 }) },
  );
  assert.match(outcome.error?.message ?? 'the confirmation went through', /These hours have changed since you opened the page/);
  assert.deepEqual(await hoursRow(day), { hours: 12, status: 'submitted', review_note: null, reviewed_by: null });

  // The other way round: the confirmation is in flight when the change arrives.
  const other = await log(student, placement, 2, 3);
  const late = await overlap(
    { user: id.a, ...call('review_hours', { p_hours_log_id: other, p_confirm: true, p_expected_hours: 3 }) },
    { user: student, ...call('log_hours', { p_placement_id: placement, p_work_date: daysFromToday(-2), p_hours: 12 }) },
  );
  assert.match(late.error?.message ?? 'the change went through', /already confirmed/);
  assert.equal((await hoursRow(other)).hours, 3);
});

test('hours are not queried once a placement is over, and can still be confirmed', async () => {
  for (const [ending, how] of [['ended_early', 'The workshop has closed.'], ['complete', undefined]]) {
    const { student, placement } = await running({ approvedDaysAgo: 40 });
    const first = await log(student, placement, 2, 7);
    const second = await log(student, placement, 1, 7);
    if (ending === 'complete') {
      // Enough confirmed hours for the placement to be marked complete.
      await ownerRows(
        `insert into public.hours_logs (placement_id, work_date, hours, status, submitted_by)
         select $1, current_date - 3 - g, 12, 'confirmed', $2 from generate_series(1, 27) g`, [placement, student]);
    }
    await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: ending, ...(how ? { p_reason: how } : {}) });

    // The student could not answer: they cannot send hours for a placement that is over.
    await assert.rejects(query(id.a, first),
      refused('P0001', /^Hours can only be queried while a placement is in progress or paused\.$/));
    assert.equal((await hoursRow(first)).status, 'submitted');
    await assert.rejects(log(student, placement, 1, 8), refused('P0001', /Hours can only be logged while a placement is in progress/));

    await confirm(id.a, first, 7);
    await confirm(id.memberOfA, second, 7);
    assert.equal((await hoursRow(second)).status, 'confirmed');
  }

  // While a placement is paused the student can be asked: they answer when it starts again.
  const { student, placement } = await running();
  const day = await log(student, placement, 1, 7);
  await rpc(id.a, 'set_placement_status', { p_placement_id: placement, p_status: 'paused', p_reason: 'Closed for a week.' });
  await query(id.a, day);
  assert.equal((await hoursRow(day)).status, 'queried');
});

test('a day before the college approved the placement cannot be logged', async () => {
  // Approved today, with a start date weeks ago (the listing's).
  const today = await running({ approvedDaysAgo: 0 });
  await ownerRows("update public.placements set start_date = current_date - 40, end_date = current_date + 40 where id = $1", [today.placement]);
  await assert.rejects(log(today.student, today.placement, 1, 12),
    refused('P0001', /^You cannot log hours for a day before your college approved the placement\.$/));
  let logged = 0;
  for (let daysAgo = 30; daysAgo >= 1; daysAgo -= 1) {
    await log(today.student, today.placement, daysAgo, 12).then(() => { logged += 1; }, () => {});
  }
  assert.equal(logged, 0, `${logged} days before the approval were logged`);
  await log(today.student, today.placement, 0, 7);

  // Approved three days ago: that day and the days since can be logged, the day before cannot.
  const earlier = await running({ approvedDaysAgo: 3 });
  await log(earlier.student, earlier.placement, 3, 7);
  await assert.rejects(log(earlier.student, earlier.placement, 4, 7), refused('P0001', /before your college approved/));

  // No dates at all (a placement the student found): still nothing before the approval.
  await ownerRows('update public.placements set start_date = null, end_date = null where id = $1', [earlier.placement]);
  for (const date of ['1900-01-01', '-infinity', daysFromToday(-1095)]) {
    await assert.rejects(rpc(earlier.student, 'log_hours', { p_placement_id: earlier.placement, p_work_date: date, p_hours: 7 }),
      refused('P0001', /before your college approved/));
  }
  await assert.rejects(rpc(earlier.student, 'log_hours', { p_placement_id: earlier.placement, p_work_date: 'infinity', p_hours: 7 }),
    refused('P0001', /future date/));
  // The start date still counts when it is later than the approval.
  await ownerRows('update public.placements set start_date = current_date - 1 where id = $1', [earlier.placement]);
  await assert.rejects(log(earlier.student, earlier.placement, 2, 7), refused('P0001', /^That date is outside the placement\.$/));
});

test('missing and impossible values are refused in plain words', async () => {
  const { student, placement } = await running();
  const args = { p_placement_id: placement, p_work_date: todayIso(), p_hours: 7 };
  for (const missing of ['p_work_date', 'p_hours']) {
    await assert.rejects(rpc(student, 'log_hours', { ...args, [missing]: null }),
      refused('P0001', /^Give the date and the number of hours\.$/));
  }
  for (const hours of [0, -1, 12.5, 'NaN', 1e6]) {
    await assert.rejects(rpc(student, 'log_hours', { ...args, p_hours: hours }),
      refused('P0001', /^Hours for one day must be more than 0 and no more than 12\.$/));
  }
  const day = await rpc(student, 'log_hours', args);

  // Neither confirm nor query.
  await assert.rejects(rpc(id.a, 'review_hours', { p_hours_log_id: day, p_confirm: null }),
    refused('P0001', /^Choose whether to confirm the hours or ask the student to check them\.$/));
  assert.equal((await hoursRow(day)).status, 'submitted');
  await assert.rejects(rpc(id.a, 'review_hours', { p_hours_log_id: null, p_confirm: true, p_expected_hours: 7 }),
    refused('P0001', /^Hours not found\.$/));
  // A query still needs words, and not only spaces or characters that cannot be seen.
  for (const blank of [undefined, '', '   ', '\t​']) {
    await assert.rejects(rpc(id.a, 'review_hours', { p_hours_log_id: day, p_confirm: false, ...(blank === undefined ? {} : { p_note: blank }) }),
      refused('P0001', /^Say what needs checking\.$/));
  }

  // The table itself refuses a date that is not a real day.
  for (const date of ['-infinity', 'infinity', '1900-01-01']) {
    await assert.rejects(
      ownerRows('insert into public.hours_logs (placement_id, work_date, hours, submitted_by) values ($1, $2, 7, $3)', [placement, date, student]),
      refused('23514', /hours_logs_work_date_check/));
  }
});

test('someone who cannot see the hours gets the same answer whether they exist or not', async () => {
  const { student, placement } = await running();
  const day = await log(student, placement, 1, 7);
  const madeUp = '00000000-0000-4000-8000-000000000001';
  for (const user of [id.b, id.nobody, id.otherTutor]) {
    for (const hoursLog of [day, madeUp]) {
      await assert.rejects(confirm(user, hoursLog, 7), refused('P0001', /^Hours not found\.$/));
      await assert.rejects(query(user, hoursLog), refused('P0001', /^Hours not found\.$/));
    }
  }
  // People on the placement who are not the reviewer are told so.
  for (const user of [student, id.tutor]) {
    await assert.rejects(confirm(user, day, 7), refused('42501', /^Only the employer can confirm these hours\.$/));
  }
  assert.equal((await hoursRow(day)).status, 'submitted');
});

test('an employer that is not active confirms and queries nothing; its hours wait', async () => {
  // Suspended by T-Placement while a placement is running.
  const c = await makeVerifiedEmployer('hours-c@example.test', 'Hours C Ltd', id.admin);
  const atC = await running({ employer: c });
  const dayAtC = await log(atC.student, atC.placement, 1, 7);
  await setOrganisationStatus(id.admin, c.org, 'suspended', 'Under review.');
  await assert.rejects(confirm(c.user, dayAtC, 7),
    refused('P0001', /^You cannot do that while your organisation is not verified\.$/));
  await assert.rejects(query(c.user, dayAtC),
    refused('P0001', /^You cannot do that while your organisation is not verified\.$/));
  assert.deepEqual(await hoursRow(dayAtC), { hours: 7, status: 'submitted', review_note: null, reviewed_by: null });

  // Its insurance runs out while a placement is running.
  const d = await makeVerifiedEmployer('hours-d@example.test', 'Hours D Ltd', id.admin);
  const atD = await running({ employer: d });
  const dayAtD = await log(atD.student, atD.placement, 1, 6);
  await ownerRows("update public.documents set expires_on = current_date - 1 where organisation_id = $1 and kind = 'insurance'", [d.org]);
  await assert.rejects(confirm(d.user, dayAtD, 6),
    refused('P0001', /^You cannot do that until T-Placement has checked your insurance and it has not run out\.$/));
  assert.equal((await hoursRow(dayAtD)).status, 'submitted');

  // In date again: the hours that waited can be confirmed.
  await ownerRows("update public.documents set expires_on = current_date + 200 where organisation_id = $1 and kind = 'insurance'", [d.org]);
  await confirm(d.user, dayAtD, 6);
  assert.equal((await hoursRow(dayAtD)).status, 'confirmed');
});

test('a confirmation carries no note, and a day is queried once until the student sends it again', async () => {
  const { student, placement } = await running();
  const day = await log(student, placement, 1, 7);
  await rpc(id.a, 'review_hours', { p_hours_log_id: day, p_confirm: true, p_expected_hours: 7, p_note: 'We know where you live.' });
  assert.deepEqual(await hoursRow(day), { hours: 7, status: 'confirmed', review_note: null, reviewed_by: id.a });
  assert.deepEqual(await rows(student, 'select review_note from public.hours_logs where id = $1', [day]), [{ review_note: null }]);

  const other = await log(student, placement, 2, 7);
  await query(id.a, other, 'Were you in that day?');
  const asked = async () => (await ownerRows(
    "select count(*)::int as n from public.notifications where user_id = $1 and kind = 'hours_queried'", [student]))[0].n;
  assert.equal(await asked(), 1);
  await assert.rejects(query(id.memberOfA, other, 'Really?'), refused('P0001', /^These hours have already been queried\.$/));
  assert.equal((await hoursRow(other)).review_note, 'Were you in that day?');
  assert.equal(await asked(), 1);

  // Once the student sends the day again it can be queried again, and they are told again.
  await rows(student, "update public.notifications set read_at = now() where read_at is null and kind = 'hours_queried'");
  await log(student, placement, 2, 6.5, 'I left early.');
  await query(id.a, other, 'Who signed you out?');
  assert.equal(await asked(), 2);
});

test('notes over 1,000 characters are refused before anything is written', async () => {
  const { student, placement } = await running();
  await assert.rejects(log(student, placement, 1, 7, 'x'.repeat(1001)),
    refused('P0001', /^Write a shorter note, 1,000 characters or fewer\.$/));
  // Spaces around a note do not count.
  const day = await log(student, placement, 1, 7, `  ${'x'.repeat(1000)}  `);
  await assert.rejects(query(id.a, day, 'y'.repeat(1001)), refused('P0001', /^Write a shorter note, 1,000 characters or fewer\.$/));
  assert.equal((await hoursRow(day)).status, 'submitted');
  await query(id.a, day, `${'y'.repeat(1000)}\n`);
  assert.equal((await hoursRow(day)).review_note.length, 1000);
  await assert.rejects(
    ownerRows("update public.hours_logs set review_note = repeat('z', 1001) where id = $1", [day]),
    refused('23514', /hours_logs_review_note_check/));
});
