// End-to-end checks of the database rules, run as each kind of user.
// The steps run in order and build on each other: sign-ups, listings, applications,
// college approval, hours, messages, invitations and national figures.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { makeVerifiable, makeListing, setListingStatus, setOrganisationStatus } from './helpers.mjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
after(() => pool.end());

// Run fn as a signed-in user (or anon when userId is null), exactly as the API would.
async function as(userId, fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`set local role ${userId ? 'authenticated' : 'anon'}`);
    const claims = userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' };
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const result = await fn((text, params) => client.query(text, params));
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// Run fn as the database owner (setup only).
async function asOwner(fn) {
  const client = await pool.connect();
  try {
    return await fn((text, params) => client.query(text, params));
  } finally {
    client.release();
  }
}

const rows = async (userId, text, params) => (await as(userId, (q) => q(text, params))).rows;
const rpc = async (userId, fn, args = {}) => {
  const names = Object.keys(args);
  const call = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`;
  return (await rows(userId, call, Object.values(args)))[0].result;
};

async function createUser(email, fullName) {
  return asOwner(async (q) => {
    const { rows: [u] } = await q(
      'insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id',
      [email, { full_name: fullName }],
    );
    return u.id;
  });
}

const today = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const daysFromToday = (n) => iso(new Date(today.getTime() + n * 864e5));

const id = {};

test('setup: colleges, DfE and an admin, created by T-Placement', async () => {
  id.admin = await createUser('admin@tplacement.co.uk', 'Admin');
  id.dfeUser = await createUser('analyst@education.gov.uk', 'DfE Analyst');
  id.staffX = await createUser('placements@bedford.ac.uk', 'Bedford Staff');
  id.staffY = await createUser('placements@oxford.ac.uk', 'Oxford Staff');

  await asOwner(async (q) => {
    await q("update public.profiles set role = 'admin' where id = $1", [id.admin]);
    const org = async (type, name, region) =>
      (await q(
        "insert into public.organisations (type, name, region, status) values ($1, $2, $3, 'verified') returning id",
        [type, name, region],
      )).rows[0].id;
    id.collegeX = await org('college', 'Bedford College', 'east_of_england');
    id.collegeY = await org('college', 'City of Oxford College', 'south_east');
    id.dfe = await org('dfe', 'Department for Education', null);
    await q("insert into public.colleges (organisation_id, email_domains) values ($1, '{bedford.ac.uk}'), ($2, '{oxford.ac.uk}')",
      [id.collegeX, id.collegeY]);
    for (const [user, org, role] of [[id.staffX, id.collegeX, 'college'], [id.staffY, id.collegeY, 'college'], [id.dfeUser, id.dfe, 'dfe']]) {
      await q('update public.profiles set role = $2 where id = $1', [user, role]);
      await q("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'admin')", [user, org]);
    }
  });
});

test('anon can read routes and still join the waitlist, but nothing else', async () => {
  const routes = await rows(null, 'select count(*)::int as n from public.routes');
  assert.equal(routes[0].n, 15);
  await as(null, (q) => q("insert into public.waitlist (email, role) values ('someone@example.com', 'student')"));
  await assert.rejects(rows(null, 'select * from public.listings'), /permission denied/);
  await assert.rejects(rows(null, 'select * from public.profiles'), /permission denied/);
  await assert.rejects(rpc(null, 'apply_to_listing', { p_listing_id: '00000000-0000-0000-0000-000000000000' }), /permission denied/);
});

test('students onboard; a college email address confirms the college link', async () => {
  id.studentA = await createUser('ab123@bedford.ac.uk', 'Alex Student');
  id.studentB = await createUser('bailey@gmail.com', 'Bailey Student');
  id.studentC = await createUser('casey@oxford.ac.uk', 'Casey Student');
  const onboard = (user, college) => rpc(user, 'complete_student_onboarding', {
    p_full_name: 'Student', p_date_of_birth: '2009-05-01', p_college_id: college,
    p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });

  assert.equal(await onboard(id.studentA, id.collegeX), 'confirmed');
  assert.equal(await onboard(id.studentB, id.collegeX), 'pending');
  assert.equal(await onboard(id.studentC, id.collegeY), 'confirmed');

  const tooYoung = await createUser('kid@example.com', 'Kid');
  await assert.rejects(
    rpc(tooYoung, 'complete_student_onboarding', {
      p_full_name: 'Kid', p_date_of_birth: daysFromToday(-365 * 13), p_college_id: id.collegeX,
      p_route_id: 9, p_t_level_subject: 'Engineering', p_year_of_study: 1, p_postcode: 'MK40 1AA',
    }),
    /at least 15/,
  );
});

test('college staff see their own students only, and confirm pending links', async () => {
  const seenByX = (await rows(id.staffX, 'select profile_id from public.students')).map((r) => r.profile_id).sort();
  assert.deepEqual(seenByX, [id.studentA, id.studentB].sort());
  const seenByY = (await rows(id.staffY, 'select profile_id from public.students')).map((r) => r.profile_id);
  assert.deepEqual(seenByY, [id.studentC]);

  const notes = await rows(id.staffX, "select * from public.notifications where kind = 'student_link_requested'");
  assert.equal(notes.length, 1);

  await assert.rejects(rpc(id.staffY, 'set_student_college_link', { p_student_id: id.studentB, p_status: 'confirmed' }), /college/);
  await rpc(id.staffX, 'set_student_college_link', { p_student_id: id.studentB, p_status: 'confirmed' });
  const [b] = await rows(id.studentB, 'select college_link_status from public.students');
  assert.equal(b.college_link_status, 'confirmed');
});

test('nobody can give themselves a different role', async () => {
  await assert.rejects(rows(id.studentA, "update public.profiles set role = 'admin' where id = $1", [id.studentA]), /permission denied/);
  await assert.rejects(rows(id.studentA, "update public.students set college_link_status = 'confirmed'"), /permission denied/);
  await assert.rejects(rpc(id.studentA, 'create_employer_organisation', { p_name: 'Fake Ltd', p_postcode: 'MK40 1AA', p_region: 'east_of_england' }), /already set up as student/);
  await assert.rejects(rpc(id.studentA, 'admin_set_organisation_status', { p_organisation_id: id.collegeX, p_status: 'suspended', p_note: 'x' }), /admins/);
});

test('employers sign up, but cannot publish until verified', async () => {
  id.employerUser = await createUser('hr@acme-engineering.co.uk', 'Erin Employer');
  id.unverifiedUser = await createUser('boss@unverified.co.uk', 'Frank Unverified');
  id.employer = await rpc(id.employerUser, 'create_employer_organisation', {
    p_name: 'Acme Engineering', p_postcode: 'MK42 9AA', p_region: 'east_of_england', p_sector: 'Engineering', p_size_band: '50-249',
  });
  id.unverified = await rpc(id.unverifiedUser, 'create_employer_organisation', {
    p_name: 'Unverified Ltd', p_postcode: 'MK42 9AB', p_region: 'east_of_england',
  });

  const adminNotes = await rows(id.admin, "select * from public.notifications where kind = 'employer_signed_up'");
  assert.equal(adminNotes.length, 2);

  // New listings are always drafts now, and status is changed with set_listing_status
  // rather than written to the table.
  await assert.rejects(makeListing(id.employerUser, id.employer, { status: 'live' }), /permission denied/);
  await assert.rejects(makeListing(id.employerUser, id.unverified), /row-level security/);

  id.listing = await makeListing(id.employerUser, id.employer);
  id.hiddenListing = await makeListing(id.unverifiedUser, id.unverified);
  await assert.rejects(rows(id.employerUser, "update public.listings set status = 'live' where id = $1", [id.listing]), /permission denied/);
  await assert.rejects(setListingStatus(id.employerUser, id.listing, 'live'), /verified/);

  // Verifying an employer now needs a safeguarding lead and checked documents first.
  const verify = () => setOrganisationStatus(id.admin, id.employer, 'verified');
  await assert.rejects(verify(), /cannot be verified yet/);
  await makeVerifiable(id.employerUser, id.employer, id.admin);
  await verify();
  await setListingStatus(id.employerUser, id.listing, 'live');

  const [published] = await rows(id.employerUser, 'select status, published_at from public.listings where id = $1', [id.listing]);
  assert.equal(published.status, 'live');
  assert.ok(published.published_at);
});

test('students anywhere see live listings from verified employers only', async () => {
  for (const student of [id.studentA, id.studentC]) {
    const seen = (await rows(student, 'select id from public.listings')).map((r) => r.id);
    assert.deepEqual(seen, [id.listing]);
  }
  const employerOrgs = (await rows(id.studentA, "select name from public.organisations where type = 'employer'")).map((r) => r.name);
  assert.deepEqual(employerOrgs, ['Acme Engineering']);
});

test('a student applies; the employer and their college see it, others do not', async () => {
  id.application = await rpc(id.studentA, 'apply_to_listing', { p_listing_id: id.listing, p_cover_note: 'I wire panels at home.' });
  await assert.rejects(rpc(id.studentA, 'apply_to_listing', { p_listing_id: id.listing }), /already applied/);
  await assert.rejects(rpc(id.studentA, 'apply_to_listing', { p_listing_id: id.hiddenListing }), /not open/);

  const count = async (user) => (await rows(user, 'select count(*)::int as n from public.applications'))[0].n;
  assert.equal(await count(id.employerUser), 1);
  assert.equal(await count(id.staffX), 1);
  assert.equal(await count(id.staffY), 0);
  assert.equal(await count(id.unverifiedUser), 0);
  assert.equal(await count(id.studentC), 0);

  // Employers see the applicant's name but never the student record (date of birth, phone, needs).
  const names = (await rows(id.employerUser, 'select full_name from public.profiles where id = $1', [id.studentA]));
  assert.equal(names.length, 1);
  assert.equal((await rows(id.employerUser, 'select * from public.students')).length, 0);
  assert.equal((await rows(id.employerUser, 'select * from public.profiles where id = $1', [id.studentB])).length, 0);

  await assert.rejects(rows(id.employerUser, "update public.applications set status = 'offered'"), /permission denied/);
});

test('employers move applications on, with reasons for rejections', async () => {
  await assert.rejects(rpc(id.employerUser, 'set_application_status', { p_application_id: id.application, p_status: 'rejected' }), /reason/);
  // Another employer cannot see the application, so it is told there is no such application.
  await assert.rejects(rpc(id.unverifiedUser, 'set_application_status', { p_application_id: id.application, p_status: 'offered' }), /Application not found/);
  // The student can see it, and is told this step is the employer's.
  await assert.rejects(rpc(id.studentA, 'set_application_status', { p_application_id: id.application, p_status: 'offered' }), /Only the employer/);
  await assert.rejects(rpc(id.employerUser, 'set_application_status', { p_application_id: id.application, p_status: 'accepted' }), /cannot go/);
  await rpc(id.employerUser, 'set_application_status', { p_application_id: id.application, p_status: 'shortlisted' });
  await rpc(id.employerUser, 'set_application_status', { p_application_id: id.application, p_status: 'offered' });

  const kinds = (await rows(id.studentA, 'select kind from public.notifications order by created_at')).map((r) => r.kind);
  assert.deepEqual(kinds, ['application_shortlisted', 'application_offered']);
});

test('accepting an offer creates a placement that waits for the college', async () => {
  await assert.rejects(rpc(id.studentC, 'accept_offer', { p_application_id: id.application }), /not found/);
  id.placement = await rpc(id.studentA, 'accept_offer', { p_application_id: id.application });

  const [p] = await rows(id.studentA, 'select status, source, hours_target from public.placements');
  assert.deepEqual(p, { status: 'awaiting_approval', source: 'platform', hours_target: 315 });

  // The only place is taken, so the listing closes.
  const [l] = await rows(id.employerUser, 'select status from public.listings where id = $1', [id.listing]);
  assert.equal(l.status, 'closed');
  await assert.rejects(rpc(id.studentB, 'apply_to_listing', { p_listing_id: id.listing }), /not open/);

  const waiting = await rows(id.staffX, "select * from public.notifications where kind = 'placement_awaiting_approval'");
  assert.equal(waiting.length, 1);
});

test('only the student\'s own college can approve, and nothing starts before it does', async () => {
  await assert.rejects(rpc(id.employerUser, 'set_placement_status', { p_placement_id: id.placement, p_status: 'in_progress' }), /cannot move/);
  // Another college cannot see the placement at all. The employer can, but the decision is the college's.
  await assert.rejects(rpc(id.staffY, 'decide_placement', { p_placement_id: id.placement, p_approve: true }), /Placement not found/);
  await assert.rejects(rpc(id.employerUser, 'decide_placement', { p_placement_id: id.placement, p_approve: true }), /college/);
  await assert.rejects(rpc(id.staffX, 'decide_placement', { p_placement_id: id.placement, p_approve: false }), /reason/);
  await rpc(id.staffX, 'decide_placement', { p_placement_id: id.placement, p_approve: true });
  await rpc(id.employerUser, 'set_placement_status', { p_placement_id: id.placement, p_status: 'in_progress' });
  const [p] = await rows(id.studentA, 'select status from public.placements');
  assert.equal(p.status, 'in_progress');
});

test('hours: the student logs, the employer confirms, completion needs the full target', async () => {
  // Hours count from the day the college approved the placement: here, some weeks ago.
  await asOwner((q) => q("update public.placements set college_decided_at = now() - interval '40 days' where id = $1", [id.placement]));
  await assert.rejects(rpc(id.studentA, 'log_hours', { p_placement_id: id.placement, p_work_date: daysFromToday(1), p_hours: 7 }), /future/);
  const log = await rpc(id.studentA, 'log_hours', { p_placement_id: id.placement, p_work_date: daysFromToday(-1), p_hours: 7.5 });

  await assert.rejects(rpc(id.studentA, 'review_hours', { p_hours_log_id: log, p_confirm: true }), /Only the employer/);
  await assert.rejects(rpc(id.employerUser, 'review_hours', { p_hours_log_id: log, p_confirm: false }), /checking/);
  await rpc(id.employerUser, 'review_hours', { p_hours_log_id: log, p_confirm: true, p_expected_hours: 7.5 });
  await assert.rejects(rpc(id.studentA, 'log_hours', { p_placement_id: id.placement, p_work_date: daysFromToday(-1), p_hours: 8 }), /already confirmed/);

  await assert.rejects(rpc(id.employerUser, 'set_placement_status', { p_placement_id: id.placement, p_status: 'complete' }), /7\.50 of 315/);

  // Fill in the rest of the hours directly (28 days x 11.25 = 315), then completion is allowed.
  await asOwner((q) => q(
    `insert into public.hours_logs (placement_id, work_date, hours, status)
     select $1, d::date, 11.25, 'confirmed' from generate_series($2::date, $2::date + 27, '1 day') d`,
    [id.placement, daysFromToday(-29)],
  ));
  await rpc(id.employerUser, 'set_placement_status', { p_placement_id: id.placement, p_status: 'complete' });
  const [p] = await rows(id.staffX, 'select status from public.placements where id = $1', [id.placement]);
  assert.equal(p.status, 'complete');
});

test('self-found placements go through the same approval, and the college confirms hours', async () => {
  id.selfFound = await rpc(id.studentB, 'log_self_found_placement', {
    p_role_title: 'Workshop assistant', p_start_date: daysFromToday(-10), p_end_date: daysFromToday(60),
    p_employer_name: 'Local Garage', p_employer_email: 'owner@localgarage.co.uk',
  });
  assert.equal((await rows(id.employerUser, 'select * from public.placements where id = $1', [id.selfFound])).length, 0);

  await rpc(id.staffX, 'decide_placement', { p_placement_id: id.selfFound, p_approve: true });
  await rpc(id.staffX, 'set_placement_status', { p_placement_id: id.selfFound, p_status: 'in_progress' });
  await asOwner((q) => q("update public.placements set college_decided_at = now() - interval '5 days' where id = $1", [id.selfFound]));
  const log = await rpc(id.studentB, 'log_hours', { p_placement_id: id.selfFound, p_work_date: daysFromToday(-2), p_hours: 6 });
  await rpc(id.staffX, 'review_hours', { p_hours_log_id: log, p_confirm: true, p_expected_hours: 6 });
  await assert.rejects(
    rpc(id.studentB, 'log_self_found_placement', {
      p_role_title: 'Second job', p_start_date: daysFromToday(0), p_end_date: daysFromToday(5),
      p_employer_name: 'Other', p_employer_email: 'x@other.co.uk',
    }),
    /already have a placement/,
  );
});

test('messages are private to the student, the employer and the student\'s college', async () => {
  const [thread] = await rows(id.studentA, 'select id from public.message_threads where placement_id = $1', [id.placement]);
  await rows(id.studentA, 'insert into public.messages (thread_id, body) values ($1, $2)', [thread.id, 'Thanks for having me!']);

  const read = async (user) => (await rows(user, 'select body from public.messages where thread_id = $1', [thread.id])).length;
  assert.equal(await read(id.employerUser), 1);
  assert.equal(await read(id.staffX), 1);
  assert.equal(await read(id.staffY), 0);
  assert.equal(await read(id.studentC), 0);
  await assert.rejects(rows(id.studentC, 'insert into public.messages (thread_id, body) values ($1, $2)', [thread.id, 'hi']), /row-level security/);
  await assert.rejects(
    rows(id.studentA, 'insert into public.messages (thread_id, body, sender_id) values ($1, $2, $3)', [thread.id, 'spoof', id.employerUser]),
    /permission denied/,
  );
});

test('invitations only work for the address they were sent to', async () => {
  const invitation = await rpc(id.staffX, 'invite_to_organisation', {
    p_organisation_id: id.collegeX, p_email: 'Coordinator@Bedford.ac.uk', p_user_role: 'college',
  });
  await assert.rejects(rpc(id.staffY, 'invite_to_organisation', { p_organisation_id: id.collegeX, p_email: 'x@y.com', p_user_role: 'college' }), /admins/);
  await assert.rejects(rpc(id.staffX, 'invite_to_organisation', { p_organisation_id: id.collegeX, p_email: 'x@y.com', p_user_role: 'admin' }), /cannot invite/);

  const token = await asOwner(async (q) => (await q('select token from public.invitations where id = $1', [invitation])).rows[0].token);
  const stranger = await createUser('stranger@example.com', 'Stranger');
  await assert.rejects(rpc(stranger, 'accept_invitation', { p_token: token }), /different email/);

  const coordinator = await createUser('coordinator@bedford.ac.uk', 'Coordinator');
  assert.equal(await rpc(coordinator, 'accept_invitation', { p_token: token }), 'college');
  assert.equal((await rows(coordinator, 'select * from public.students')).length, 2);
  await assert.rejects(rpc(coordinator, 'accept_invitation', { p_token: token }), /invalid or has expired/);
});

test('DfE sees national figures only, with small numbers hidden', async () => {
  await assert.rejects(rpc(id.studentA, 'national_placement_stats'), /DfE/);
  await assert.rejects(rows(id.dfeUser, 'select * from public.students').then((r) => { if (r.length) throw new Error('saw students'); throw new Error('permission denied'); }), /permission denied/);

  const stats = await rows(id.dfeUser, 'select * from public.national_placement_stats()');
  assert.ok(stats.length > 0);
  for (const row of stats) {
    for (const key of ['live_listings', 'places_available', 'applications', 'students_seeking', 'placements_running', 'placements_complete']) {
      const n = row[key] === null ? null : Number(row[key]);
      assert.ok(n === null || n === 0 || n >= 5, `${key} shows a small number: ${n}`);
    }
  }
});

test('every change is in the audit log, which only admins can read', async () => {
  const [{ n }] = await rows(id.admin, "select count(*)::int as n from public.audit_log where table_name = 'placements'");
  assert.ok(n >= 5);
  assert.equal((await rows(id.staffX, 'select * from public.audit_log')).length, 0);
  const tokens = await rows(id.admin, "select count(*)::int as n from public.audit_log where new_row ? 'token'");
  assert.equal(tokens[0].n, 0);
});

test('suspending an employer takes its listings down', async () => {
  // The first listing closed when its only place was filled, and closed is final now, so
  // the employer publishes a second listing.
  await assert.rejects(setListingStatus(id.employerUser, id.listing, 'live'), /cannot go from closed to live/);
  const second = await makeListing(id.employerUser, id.employer, { places: 2 });
  await setListingStatus(id.employerUser, second, 'live');
  assert.equal((await rows(id.studentC, 'select id from public.listings')).length, 1);
  await assert.rejects(rpc(id.admin, 'admin_set_organisation_status', { p_organisation_id: id.employer, p_status: 'suspended' }), /reason/);
  await rpc(id.admin, 'admin_set_organisation_status', { p_organisation_id: id.employer, p_status: 'suspended', p_note: 'Insurance lapsed' });
  assert.equal((await rows(id.studentC, 'select id from public.listings')).length, 0);
  await assert.rejects(setListingStatus(id.employerUser, second, 'live'), /verified/);
});
