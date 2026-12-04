// The person a concern is about cannot read it (#2, #23), and cannot count it either.
//
// With `Prefer: count=planned` the API returns the number of rows Postgres expects a query to
// give. For a whole table that is its size times a factor set by the policy's text, the same
// for everyone. An admin reads every concern except those about themselves, so the size of
// the table less what they can read was the number of concerns about them, and the same for
// the audit log. Nobody signed in can now plan a query on either table: concerns are read
// through public.concerns() and the audit log through public.audit_entries(), whose estimates
// are fixed numbers. The audit log's entries are also not numbered, since gaps in the
// numbers they can read would count the entries hidden from them.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  as, rows, ownerRows, rpc, refused, raiseConcern,
  makeAdmin, makeCollege, makeStudent, makeVerifiedEmployer, makeLiveListing, placeStudent,
} from './helpers.mjs';

const id = {};

const analyse = () => ownerRows('analyze public.reports; analyze public.audit_log');
const plannedRows = async (user, from) => {
  const result = await as(user, (q) => q(`explain (format json) select 1 from ${from}`));
  return result.rows[0]['QUERY PLAN'][0].Plan['Plan Rows'];
};

// Everything a person can learn about how many rows there are, through each way of reading
// them: the estimate (count=planned) and the exact count (count=exact).
async function whatTheyCanCount(user, routes) {
  const seen = {};
  for (const [route, from] of routes) {
    try {
      seen[route] = {
        planned: await plannedRows(user, from),
        exact: (await rows(user, `select count(*)::int as n from ${from}`))[0].n,
      };
    } catch (error) {
      // Refused, or (before this rule) no such function.
      if (!['42501', '42883'].includes(error.code)) throw error;
      seen[route] = error.code === '42501' ? 'refused' : 'missing';
    }
  }
  return seen;
}
const CONCERNS = [['table', 'public.reports'], ['function', 'public.concerns()']];
const AUDIT = [['table', 'public.audit_log'], ['function', 'public.audit_entries()']];

// Concerns written straight to the table, as if raised over time.
const raiseMany = async (n, report) => {
  for (let i = 0; i < n; i += 1) {
    await ownerRows(
      `insert into public.reports (raised_by, about_user_id, category, body)
       values ($1, $2, 'conduct', $3)`,
      [report.raised_by, report.about_user_id ?? null, `Concern ${i} (made up for a test).`]);
  }
};

before(async () => {
  id.subject = await makeAdmin('counts-subject-admin@example.test');
  id.colleague = await makeAdmin('counts-colleague-admin@example.test');
  const college = await makeCollege('Counts College', 'counts.example.test', 'tutor@counts.example.test');
  id.tutor = college.staff;
  const employer = await makeVerifiedEmployer('counts-employer@example.test', 'Counts Works Ltd', id.colleague);
  id.employer = employer.user;
  id.student = await makeStudent('student@counts.example.test', college.org);
  const listing = await makeLiveListing(employer.user, employer.org);
  id.placement = (await placeStudent(id.student, employer.user, listing)).placement;
  await raiseMany(30, { raised_by: id.employer });
  await analyse();
});

test('concerns raised about an admin change nothing that admin can count', async () => {
  const before = await whatTheyCanCount(id.subject, CONCERNS);
  await raiseMany(6, { raised_by: id.employer, about_user_id: id.subject });
  await analyse();
  assert.deepEqual(await whatTheyCanCount(id.subject, CONCERNS), before);
});

test('nor anything in the audit log that admin can count', async () => {
  const before = await whatTheyCanCount(id.subject, AUDIT);
  const report = await raiseConcern(id.employer, { about_user_id: id.subject, category: 'conduct', body: 'Rude on the phone.' });
  await rpc(id.colleague, 'admin_set_report_status', { p_report_id: report, p_status: 'investigating' });
  await analyse();
  assert.deepEqual(await whatTheyCanCount(id.subject, AUDIT), before);
});

test('nobody signed in can ask for an estimate of the concerns or the audit log as tables', async () => {
  for (const user of [id.subject, id.colleague, id.employer, id.student, id.tutor]) {
    for (const table of ['public.reports', 'public.audit_log']) {
      await assert.rejects(plannedRows(user, table), refused('42501', /^permission denied for table (reports|audit_log)$/), table);
      await assert.rejects(rows(user, `select count(*) from ${table}`), refused('42501', /^permission denied/), table);
    }
  }
});

test('the audit log entries an admin reads are not numbered, so gaps cannot count what is hidden', async () => {
  const [entry] = await rows(id.colleague, "select * from public.audit_entries('reports') limit 1");
  assert.ok(entry);
  assert.equal(Object.hasOwn(entry, 'id'), false);
});

test('the estimates through the functions are fixed numbers, whoever asks and whatever is stored', async () => {
  const estimates = new Set();
  for (const user of [id.subject, id.colleague, id.employer, id.student, id.tutor]) {
    estimates.add(await plannedRows(user, 'public.concerns()'));
    estimates.add(await plannedRows(user, 'public.audit_entries()'));
  }
  await raiseMany(25, { raised_by: id.employer });
  await analyse();
  estimates.add(await plannedRows(id.colleague, 'public.concerns()'));
  estimates.add(await plannedRows(id.colleague, 'public.audit_entries()'));
  assert.equal(estimates.size, 1, `estimates seen: ${[...estimates].join(', ')}`);
});
