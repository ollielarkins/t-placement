// Estimated counts. With the header `Prefer: count=planned` the API answers with the number
// of rows Postgres expects a query to return (what EXPLAIN says), not the number it does
// return. Postgres works that number out from statistics it keeps about every row of a
// table, and row-level security does not stop it using them. So where a person may not read
// the rows, the estimate must be the same whatever the hidden rows hold.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  as, rows, ownerRows, rpc, refused,
  createUser, makeAdmin, makeCollege, makeStudent, makeEmployer, makeVerifiedEmployer, makeLiveListing,
} from './helpers.mjs';

const id = {};

// What `count=planned` would put in Content-Range for this person and this filter, and what
// they can really read.
const planned = async (user, table, where, params = []) => {
  const result = await as(user, (q) => q(`explain (format json) select 1 from public.${table} where ${where}`, params));
  return result.rows[0]['QUERY PLAN'][0].Plan['Plan Rows'];
};
const readable = async (user, table, where, params = []) =>
  (await rows(user, `select count(*)::int as n from public.${table} where ${where}`, params))[0].n;

// Postgres gathers statistics by itself once enough rows have changed. Done by hand here so
// that the tests do not depend on timing.
const analyse = (...tables) => ownerRows(tables.map((t) => `analyze public.${t}`).join('; '));

// Twelve concerns, written straight to the table and spread over twelve days.
const raiseTwelve = async (report) => {
  const columns = Object.keys(report);
  for (let i = 0; i < 12; i += 1) {
    await ownerRows(
      `insert into public.reports (${columns.join(', ')}, category, body, created_at)
       values (${columns.map((_, n) => `$${n + 1}`).join(', ')}, 'conduct', $${columns.length + 1}, now() - make_interval(days => $${columns.length + 2}))`,
      [...Object.values(report), `Concern ${i} (made up for a test).`, i + 1]);
  }
};

// The columns that must keep no statistics:
//   * every column that points at a person, unless each person can only appear in it once;
//   * every column of text, because Postgres compares text for the planner whoever asks, so
//     a run of "how many come after this word?" questions finds what is stored. The
//     exceptions are in KEEPS;
//   * the ones named here.
const NAMED = [
  ['students', 'date_of_birth'], ['students', 'latitude'], ['students', 'longitude'],
  ['reports', 'placement_id'], ['reports', 'listing_id'],
  ['audit_log', 'actor_id'], ['audit_log', 'record_id'],
  // Whoever holds an invitation's token can open the invitation.
  ['invitations', 'token'],
];
// Text that keeps its statistics, because it only ever holds one of a fixed list of words,
// or a public reference, or ids.
const KEEPS = new Set([
  'audit_log.action', 'audit_log.table_name',           // the kind of change and the table's name
  'colleges.approval_mode', 'employers.size_band',      // one of a fixed list
  'messages.sender_side', 'placements.paused_by_side',  // one of a fixed list
  'notifications.kind',                                 // one of a fixed list
  'routes.slug', 'routes.name',                         // the T Level routes, which anyone may read
  'colleges.ukprn',                                     // a number from the public register of providers
  'documents.storage_path',                             // an organisation's id and a random name
]);
// The live site's own tables, which these migrations leave alone.
const NOT_OURS = ['waitlist', 'partner_applications'];
const guarded = async () => {
  const pointing = await ownerRows(
    `select c.relname as table_name, a.attname as column_name
     from pg_constraint k
     join pg_class c on c.oid = k.conrelid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.conkey[1]
     where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1
       and k.confrelid in ('public.profiles'::regclass, 'public.students'::regclass, 'auth.users'::regclass)
       and not exists (
         select 1 from pg_index i
         where i.indrelid = c.oid and i.indisunique and i.indpred is null
           and i.indnkeyatts = 1 and i.indkey[0] = a.attnum)`);
  const words = await ownerRows(
    `select c.relname as table_name, a.attname as column_name
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname <> all ($1)
       and a.atttypid in ('text'::regtype, 'varchar'::regtype, 'bpchar'::regtype, 'name'::regtype, 'bytea'::regtype)`,
    [NOT_OURS]);
  const all = [
    ...pointing.map((r) => [r.table_name, r.column_name]),
    ...words.map((r) => [r.table_name, r.column_name]).filter(([t, c]) => !KEEPS.has(`${t}.${c}`)),
    ...NAMED,
  ];
  return [...new Map(all.map((pair) => [pair.join('.'), pair])).values()];
};
const stored = async (table, column) =>
  (await ownerRows("select 1 from pg_stats where schemaname = 'public' and tablename = $1 and attname = $2", [table, column])).length;
const target = async (table, column) =>
  (await ownerRows(
    `select coalesce(a.attstattarget, -1)::int as target from pg_attribute a
     where a.attrelid = ('public.' || $1)::regclass and a.attname = $2`, [table, column]))[0].target;

before(async () => {
  id.admin = await makeAdmin('planned-admin@example.test');
  const college = await makeCollege('Planned College', 'planned.example.test', 'tutor@planned.example.test');
  id.college = college.org;

  // Sixty students, written straight to the tables for speed. Forty share a subject, a date
  // of birth, a phone number and a postcode. Fifteen have the same words about their needs
  // and the other forty-five have none. Twenty have no location.
  for (let i = 0; i < 60; i += 1) {
    const student = await createUser(`planned-student-${i}@example.test`, `Planned Student ${i}`);
    await ownerRows("update public.profiles set role = 'student' where id = $1", [student]);
    const shared = i < 40;
    await ownerRows(
      `insert into public.students (profile_id, college_id, college_link_status, route_id, year_of_study,
                                    t_level_subject, date_of_birth, phone, postcode, latitude, longitude, needs_notes)
       values ($1, $2, 'confirmed', 9, 1, $3, $4, $5, $6, $7, $8, $9)`,
      [student, id.college,
        shared ? 'Shared subject' : `Subject ${i}`,
        shared ? '2009-05-01' : `2008-0${1 + (i % 9)}-${10 + (i % 18)}`,
        shared ? '07000 000000' : `07000 1000${i}`,
        shared ? 'MK40 1AA' : `ZZ${i} 1ZZ`,
        shared ? 52.135 : null, shared ? -0.468 : null,
        i % 4 === 0 ? 'Shared words about needs' : null]);
  }

  // Two employers. The busy student applies to twelve of A's listings and to B's; the quiet
  // student only to B's.
  const a = await makeVerifiedEmployer('planned-a@example.test', 'Planned A Ltd', id.admin);
  const b = await makeVerifiedEmployer('planned-b@example.test', 'Planned B Ltd', id.admin);
  id.a = a.user;
  id.b = b.user;
  id.orgOfA = a.org;
  id.busy = await makeStudent('busy@planned.example.test', id.college);
  id.quiet = await makeStudent('quiet@planned.example.test', id.college);
  id.listingsOfA = [];
  for (let i = 0; i < 12; i += 1) {
    const listing = await makeLiveListing(a.user, a.org, { title: `Placement ${i} at A` });
    id.listingsOfA.push(listing);
    await rpc(id.busy, 'apply_to_listing', { p_listing_id: listing });
  }
  const listingOfB = await makeLiveListing(b.user, b.org, { title: 'Placement at B', places: 5 });
  await rpc(id.busy, 'apply_to_listing', { p_listing_id: listingOfB });
  const application = await rpc(id.quiet, 'apply_to_listing', { p_listing_id: listingOfB });

  // The quiet student's application becomes a placement at B.
  await rpc(b.user, 'set_application_status', { p_application_id: application, p_status: 'offered' });
  id.placement = await rpc(id.quiet, 'accept_offer', { p_application_id: application });

  // Concerns: twelve about one person, twelve raised by one person, twelve about one of A's
  // listings and twelve about the placement.
  id.subject = await createUser('planned-subject@example.test', 'Planned Subject');
  id.raiser = await createUser('planned-raiser@example.test', 'Planned Raiser');
  id.nobody = await createUser('planned-nobody@example.test', 'Planned Nobody');
  await raiseTwelve({ raised_by: id.nobody, about_user_id: id.subject });
  await raiseTwelve({ raised_by: id.raiser });
  await raiseTwelve({ raised_by: id.nobody, listing_id: id.listingsOfA[0] });
  await raiseTwelve({ raised_by: id.nobody, placement_id: id.placement });

  // Forty invitations to join A, waiting to be accepted.
  await ownerRows(
    `insert into public.invitations (email, organisation_id, user_role, membership_role, invited_by)
     select 'planned-invited-' || g || '@example.test', $1, 'employer', 'member', $2 from generate_series(1, 40) g`,
    [id.orgOfA, id.a]);

  await analyse('students', 'reports', 'applications', 'notifications', 'placements', 'messages', 'audit_log',
    'profiles', 'invitations', 'organisations', 'listings');
});

test('an estimate says nothing about the students an employer cannot read', async () => {
  const employer = (await makeEmployer('planned-prober@example.test', 'Planned Prober Ltd')).user;
  assert.equal(await readable(employer, 'students', 'true'), 0);

  const questions = [
    ['needs_notes', "needs_notes = 'Shared words about needs'", "needs_notes = 'Words nobody has'"],
    ['date_of_birth', "date_of_birth = '2009-05-01'", "date_of_birth = '1999-01-01'"],
    ['date_of_birth (a range)', "date_of_birth >= '2009-01-01'", "date_of_birth >= '2030-01-01'"],
    ['postcode', "postcode = 'MK40 1AA'", "postcode = 'ZZ99 9ZZ'"],
    ['phone', "phone = '07000 000000'", "phone = '07999 999999'"],
    ['t_level_subject', "t_level_subject = 'Shared subject'", "t_level_subject = 'A subject nobody takes'"],
  ];
  for (const [column, held, unheld] of questions) {
    const many = await planned(employer, 'students', held);
    const none = await planned(employer, 'students', unheld);
    assert.equal(many, none, `${column}: the estimate is ${many} for a value many students have and ${none} for one nobody has`);
  }

  // How many students have anything written about their needs, or a location on record.
  const before = {
    needs: await planned(employer, 'students', 'needs_notes is not null'),
    located: await planned(employer, 'students', 'latitude is null'),
  };
  await ownerRows("update public.students set needs_notes = 'Now everybody has some', latitude = 52, longitude = 0");
  await analyse('students');
  assert.equal(await planned(employer, 'students', 'needs_notes is not null'), before.needs,
    'the estimate followed how many students have needs written down');
  assert.equal(await planned(employer, 'students', 'latitude is null'), before.located,
    'the estimate followed how many students have a location');
});

// Concerns are read through public.concerns(); nobody signed in can ask about the reports
// table itself, not even for an estimate (concern-counts.test.mjs).
const CONCERNS = 'concerns()';

test('an estimate does not tell someone that concerns have been raised about them', async () => {
  await assert.rejects(planned(id.subject, 'reports', 'about_user_id = $1', [id.subject]),
    refused('42501', /^permission denied for table reports$/));
  assert.equal(await readable(id.subject, CONCERNS, 'about_user_id = $1', [id.subject]), 0);
  const named = await planned(id.subject, CONCERNS, 'about_user_id = $1', [id.subject]);
  const notNamed = await planned(id.nobody, CONCERNS, 'about_user_id = $1', [id.nobody]);
  assert.equal(named, notNamed, `the estimate is ${named} for the person twelve concerns are about and ${notNamed} for a person with none`);
});

test('nor who has been raising concerns, nor which listing or placement they are about', async () => {
  const by = await planned(id.subject, CONCERNS, 'raised_by = $1', [id.raiser]);
  const byNobody = await planned(id.subject, CONCERNS, 'raised_by = $1', [id.subject]);
  assert.equal(by, byNobody, `raised_by: ${by} for someone who raised twelve, ${byNobody} for someone who raised none`);

  // Asked by the employer the listing belongs to, who cannot read any of the concerns.
  assert.equal(await readable(id.a, CONCERNS, 'true'), 0);
  const listing = await planned(id.a, CONCERNS, 'listing_id = $1', [id.listingsOfA[0]]);
  const quietListing = await planned(id.a, CONCERNS, 'listing_id = $1', [id.listingsOfA[1]]);
  assert.equal(listing, quietListing, `listing_id: ${listing} for a listing with twelve concerns, ${quietListing} for one with none`);

  const placement = await planned(id.b, CONCERNS, 'placement_id = $1', [id.placement]);
  const noPlacement = await planned(id.b, CONCERNS, 'placement_id = $1', [id.subject]);
  assert.equal(placement, noPlacement, `placement_id: ${placement} for a placement with twelve concerns, ${noPlacement} for an id with none`);
});

test('an estimate does not tell an employer how widely a student has applied elsewhere', async () => {
  // B reads one application from each student.
  assert.equal(await readable(id.b, 'applications', 'student_id = $1', [id.busy]), 1);
  assert.equal(await readable(id.b, 'applications', 'student_id = $1', [id.quiet]), 1);
  const busy = await planned(id.b, 'applications', 'student_id = $1', [id.busy]);
  const quiet = await planned(id.b, 'applications', 'student_id = $1', [id.quiet]);
  assert.equal(busy, quiet, `the estimate is ${busy} for the student with thirteen applications and ${quiet} for the student with one`);
});

test('nor how much reaches somebody else', async () => {
  // A's admin has been told about twelve applications. B can read none of that.
  assert.equal(await readable(id.b, 'notifications', 'user_id = $1', [id.a]), 0);
  const busy = await planned(id.b, 'notifications', 'user_id = $1', [id.a]);
  const quiet = await planned(id.b, 'notifications', 'user_id = $1', [id.nobody]);
  assert.equal(busy, quiet, `notifications: ${busy} for someone with many, ${quiet} for someone with none`);
});

test('an estimate does not spell out names, or what people have written', async () => {
  // Asked by an account with no role, which reads its own profile and nobody else's concerns.
  assert.equal(await readable(id.nobody, 'profiles', "full_name like 'Planned Student%'"), 0);
  assert.equal(await readable(id.nobody, CONCERNS, 'raised_by <> $1', [id.nobody]), 0);

  // "How many come at or after this word?", for a word before the stored ones and a word
  // after them all. A difference between the two answers, asked again with longer words,
  // is enough to find what is stored: outright for a value several rows share, and more
  // and more closely for the rest.
  const questions = [
    ['profiles', 'full_name', 'Planned Student', 'Zzz'],
    [CONCERNS, 'body', 'Concern', 'Zzz'],
    ['organisations', 'name', 'Planned', 'Zzz'],
    ['listings', 'title', 'Placement', 'Zzz'],
  ];
  for (const [table, column, early, late] of questions) {
    const some = await planned(id.nobody, table, `${column} >= $1`, [early]);
    const none = await planned(id.nobody, table, `${column} >= $1`, [late]);
    assert.equal(some, none, `${table}.${column}: the estimate is ${some} at or after "${early}" and ${none} at or after "${late}"`);
  }
});

test('nor the token that opens an invitation', async () => {
  assert.equal(await readable(id.nobody, 'invitations', 'true'), 0);
  const all = await planned(id.nobody, 'invitations', "token >= '00000000-0000-0000-0000-000000000000'");
  const none = await planned(id.nobody, 'invitations', "token >= 'ffffffff-ffff-ffff-ffff-ffffffffffff'");
  assert.equal(all, none, `the estimate is ${all} for every token and ${none} for none of them`);
});

test('every column that points at a person, every column of words and each sensitive one keeps no statistics', async () => {
  await ownerRows('analyze');
  for (const [table, column] of await guarded()) {
    assert.equal(await target(table, column), 0,
      `public.${table}.${column} keeps statistics: call private.keep_no_statistics('public.${table}', '${column}') in the migration that adds it` +
        ' (or, for text that only ever holds one of a fixed list of words, add it to KEEPS in this test)');
    assert.equal(await stored(table, column), 0, `statistics are stored for public.${table}.${column}`);
  }
});

test('statistics gathered earlier are thrown away, and the policies are left as they were', async () => {
  const snapshot = async () => ({
    policies: await ownerRows(
      `select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check
       from pg_policies order by 1, 2, 3`),
    constraints: await ownerRows(
      `select conrelid::regclass::text as on_table, conname, pg_get_constraintdef(oid) as definition
       from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`),
    indexes: await ownerRows("select indexname, indexdef from pg_indexes where schemaname = 'public' order by 1"),
  });
  const before = await snapshot();

  // As things stood before this rule: statistics kept and gathered. One of these columns is
  // used by a policy on its own table and one by policies on other tables.
  const columns = [['reports', 'about_user_id'], ['placements', 'student_id'], ['students', 'needs_notes']];
  for (const [table, column] of columns) {
    await ownerRows(`alter table public.${table} alter column ${column} set statistics 100`);
  }
  await analyse('reports', 'placements', 'students');
  for (const [table, column] of columns) assert.equal(await stored(table, column), 1, `${table}.${column} should have statistics by now`);

  // Turning statistics off is not enough by itself: what was gathered stays.
  await ownerRows('alter table public.reports alter column about_user_id set statistics 0');
  await analyse('reports');
  assert.equal(await stored('reports', 'about_user_id'), 1);

  for (const [table, column] of columns) {
    await ownerRows('select private.keep_no_statistics($1::regclass, $2)', [`public.${table}`, column]);
    assert.equal(await stored(table, column), 0, `statistics are still stored for ${table}.${column}`);
    assert.equal(await target(table, column), 0);
  }
  await analyse('reports', 'placements', 'students');
  for (const [table, column] of columns) assert.equal(await stored(table, column), 0);

  assert.deepEqual(await snapshot(), before);
});

test('only the database owner can turn statistics off', async () => {
  await assert.rejects(
    rows(id.a, "select private.keep_no_statistics('public.reports'::regclass, 'body')"),
    refused('42501', /permission denied/));
  await assert.rejects(
    ownerRows("select private.keep_no_statistics('public.reports'::regclass, 'no_such_column')"),
    /no column/);
});
