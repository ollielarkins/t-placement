// Shared helpers for the database tests: run SQL as each kind of user, exactly as the API
// would, and build the people and organisations a test needs. All test data is fake
// (@example.test addresses).

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
after(() => pool.end());

export const BUCKET = 'organisation-documents';

async function becomeUser(client, userId) {
  await client.query(`set local role ${userId ? 'authenticated' : 'anon'}`);
  const claims = userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' };
  await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  // The Storage API sets this on its own connections; without it Storage refuses deletes.
  await client.query("select set_config('storage.allow_delete_query', 'true', true)");
}

// Run fn as a signed-in user (or signed out when userId is null), in one transaction.
export async function as(userId, fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await becomeUser(client, userId);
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

// An open transaction as a signed-in user, for tests where two people act at the same moment.
export async function open(userId) {
  const client = await pool.connect();
  await client.query('begin');
  await becomeUser(client, userId);
  const end = (command) => async () => {
    try {
      await client.query(command);
    } finally {
      client.release();
    }
  };
  return { q: (text, params) => client.query(text, params), commit: end('commit'), rollback: end('rollback') };
}

// Run fn as the database owner (setup, and looking at what really happened).
export async function asOwner(fn) {
  const client = await pool.connect();
  try {
    return await fn((text, params) => client.query(text, params));
  } finally {
    client.release();
  }
}

export const rows = async (userId, text, params) => (await as(userId, (q) => q(text, params))).rows;
export const count = async (userId, text, params) => (await as(userId, (q) => q(text, params))).rowCount;
export const ownerRows = async (text, params) => (await asOwner((q) => q(text, params))).rows;

// Call a public function the way supabase.rpc() does. For functions that return rows, use
// rows(user, 'select * from public.fn(...)') instead.
export const rpc = async (userId, fn, args = {}) => {
  const names = Object.keys(args);
  const call = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`;
  return (await rows(userId, call, Object.values(args)))[0].result;
};

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The database limits how often one person can send messages and reports, log placements,
// choose a college and send invitations (see 20261204101500). Tests do in a second what
// people do over days, so files that do a lot as one person forget the counts before each test.
export const forgetLimits = () => ownerRows('delete from private.rate_counts');

// The SQL for calling a public function, for use inside open() or overlap().
export const call = (fn, args = {}) => ({
  text: `select public.${fn}(${Object.keys(args).map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`,
  params: Object.values(args),
});

// Two people act at the same moment: the first statement has run but not yet committed when
// the second starts. Each is { user, text, params }. Returns what happened to the second:
// { rows, rowCount } if it went through, { error } if it was refused.
export async function overlap(first, second) {
  const a = await open(first.user);
  const b = await open(second.user);
  try {
    await a.q(first.text, first.params);
  } catch (error) {
    await a.rollback();
    await b.rollback();
    throw error;
  }
  const waiting = b.q(second.text, second.params).then(
    (result) => ({ rows: result.rows, rowCount: result.rowCount }),
    (error) => ({ error }),
  );
  await sleep(200);
  await a.commit();
  const outcome = await waiting;
  if (outcome.error) await b.rollback(); else await b.commit();
  return outcome;
}

// For assert.rejects: the error has this code (P0001 = a rule was broken, 42501 = not
// allowed) and its message matches.
export const refused = (code, message) => (error) => {
  assert.equal(error.code, code, `wrong error code for: ${error.message}`);
  assert.match(error.message, message);
  return true;
};

const iso = (d) => d.toISOString().slice(0, 10);
export const daysFromToday = (n) => iso(new Date(Date.now() + n * 864e5));
export const todayIso = () => iso(new Date());

// ---------------------------------------------------------------------------
// People and organisations
// ---------------------------------------------------------------------------

// A user whose email address is already confirmed, as Auth creates them once they have
// clicked the link in their email.
export async function createUser(email, fullName = 'Test Person') {
  const [u] = await ownerRows(
    'insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id',
    [email, { full_name: fullName }],
  );
  return u.id;
}

export async function makeAdmin(email) {
  const user = await createUser(email, 'Platform Admin');
  await ownerRows("update public.profiles set role = 'admin' where id = $1", [user]);
  return user;
}

// Colleges are set up by T-Placement, already verified. Returns { org, staff }: staff is the
// college's first admin.
export async function makeCollege(name, emailDomain, staffEmail) {
  const [o] = await ownerRows(
    "insert into public.organisations (type, name, region, status) values ('college', $1, 'east_of_england', 'verified') returning id",
    [name],
  );
  await ownerRows('insert into public.colleges (organisation_id, email_domains) values ($1, $2)', [o.id, [emailDomain]]);
  const staff = staffEmail ? await makeCollegeStaff(staffEmail, o.id, 'admin') : null;
  return { org: o.id, staff };
}

export async function makeCollegeStaff(email, college, role = 'member') {
  const user = await createUser(email, 'College Staff');
  await ownerRows("update public.profiles set role = 'college' where id = $1", [user]);
  await ownerRows('insert into public.memberships (user_id, organisation_id, role) values ($1, $2, $3)', [user, college, role]);
  return user;
}

// A student who has finished onboarding. An email address on the college's domain confirms
// the college link straight away; any other address leaves it pending.
export async function makeStudent(email, college, subject = 'Engineering') {
  const user = await createUser(email, 'Test Student');
  await rpc(user, 'complete_student_onboarding', {
    p_full_name: 'Test Student', p_date_of_birth: '2009-05-01', p_college_id: college,
    p_route_id: 9, p_t_level_subject: subject, p_year_of_study: 1, p_postcode: 'MK40 1AA',
  });
  return user;
}

// An employer who has just signed up: { user, org }, organisation pending, user its admin.
export async function makeEmployer(email, name) {
  const user = await createUser(email, 'Test Employer');
  const org = await rpc(user, 'create_employer_organisation', {
    p_name: name, p_postcode: 'MK42 9AA', p_region: 'east_of_england',
  });
  return { user, org };
}

// Someone who joins an organisation by accepting an invitation sent to their address.
export async function joinOrganisation(email, organisation, membershipRole = 'member', userRole = 'employer') {
  const user = await createUser(email);
  const [inv] = await ownerRows(
    'insert into public.invitations (email, organisation_id, user_role, membership_role) values ($1, $2, $3, $4) returning token',
    [email, organisation, userRole, membershipRole],
  );
  await rpc(user, 'accept_invitation', { p_token: inv.token });
  return user;
}

// ---------------------------------------------------------------------------
// Documents and files
// ---------------------------------------------------------------------------

export const newPath = (organisation, ext = 'pdf') => `${organisation}/${randomUUID()}.${ext}`;

// What the Storage API does for an upload, a listing and a delete.
export const upload = (userId, path, bucket = BUCKET) =>
  rows(userId, 'insert into storage.objects (bucket_id, name, owner) values ($1, $2, $3)', [bucket, path, userId]);
export const visibleFiles = async (userId) =>
  (await rows(userId, 'select name from storage.objects where bucket_id = $1 order by name', [BUCKET])).map((r) => r.name);
export const removeFile = (userId, path) =>
  count(userId, 'delete from storage.objects where bucket_id = $1 and name = $2', [BUCKET, path]);

// What the Storage API does once the bytes of an upload have arrived: it writes the row
// itself, with its own trusted role (no signed-in user), naming the uploader as the owner and
// replacing a file of the same name. Through a signed upload URL this is the only step that
// runs when the file arrives: the check as the user was made when the URL was signed.
export const storeFile = (uploader, path, bucket = BUCKET) =>
  ownerRows(
    `insert into storage.objects (bucket_id, name, owner, owner_id, version)
     values ($1, $2, $3::uuid, ($3::uuid)::text, gen_random_uuid()::text)
     on conflict (bucket_id, name) do update
       set version = excluded.version, owner = excluded.owner, owner_id = excluded.owner_id`,
    [bucket, path, uploader]);

export const addDocument = (userId, organisation, kind, path, expiresOn = null) =>
  rows(userId,
    `insert into public.documents (organisation_id, kind, storage_path, file_name, expires_on)
     values ($1, $2, $3, $4, $5) returning id`,
    [organisation, kind, path, `${kind}.pdf`, expiresOn]).then((r) => r[0].id);

// Upload a file and save its documents row, as a member would. Returns { id, path }.
export async function uploadDocument(userId, organisation, kind, expiresOn = null) {
  const path = newPath(organisation);
  await upload(userId, path);
  return { id: await addDocument(userId, organisation, kind, path, expiresOn), path };
}

// ---------------------------------------------------------------------------
// Verifying an employer
// ---------------------------------------------------------------------------

export const setSafeguardingLead = (employerAdmin, org, name = 'Safeguarding Lead', email = 'safeguarding@example.test') =>
  rows(employerAdmin,
    'update public.employers set safeguarding_lead_name = $2, safeguarding_lead_email = $3 where organisation_id = $1',
    [org, name, email]);

// Everything T-Placement needs before it can verify an employer: a safeguarding lead,
// checked insurance that has not expired and a checked risk assessment.
export async function makeVerifiable(employerAdmin, org, admin) {
  await setSafeguardingLead(employerAdmin, org);
  const insurance = await uploadDocument(employerAdmin, org, 'insurance', daysFromToday(300));
  const risk = await uploadDocument(employerAdmin, org, 'risk_assessment');
  await rpc(admin, 'admin_check_document', { p_document_id: insurance.id });
  await rpc(admin, 'admin_check_document', { p_document_id: risk.id });
  return { insurance, risk };
}

// The versions of an employer's details as a page read by this person shows them: when the
// organisation's row and the employer's row last changed. Kept as text, because a JavaScript
// date drops the microseconds.
export async function employerVersions(reader, org) {
  const [seen] = await rows(reader,
    `select o.updated_at::text as organisation, e.updated_at::text as employer
     from public.organisations o left join public.employers e on e.organisation_id = o.id
     where o.id = $1`, [org]);
  return seen ?? { organisation: null, employer: null };
}

// The call that verifies an employer with the versions given, for rpc-style use and overlap().
export const verifyCall = (org, versions) => call('admin_verify_employer', {
  p_organisation_id: org, p_organisation_version: versions.organisation, p_employer_version: versions.employer,
});

// Changes an organisation's status as a T-Placement admin would. An employer is verified
// from its page: with the versions of the details the admin has just read.
export async function setOrganisationStatus(admin, org, status, note) {
  if (status === 'verified') {
    const [found] = await ownerRows('select type from public.organisations where id = $1', [org]);
    if (found?.type === 'employer') {
      const seen = await employerVersions(admin, org);
      return rpc(admin, 'admin_verify_employer', {
        p_organisation_id: org, p_organisation_version: seen.organisation, p_employer_version: seen.employer,
      });
    }
  }
  return rpc(admin, 'admin_set_organisation_status', {
    p_organisation_id: org, p_status: status, ...(note === undefined ? {} : { p_note: note }),
  });
}

export async function verifyEmployer(employerAdmin, org, admin) {
  const documents = await makeVerifiable(employerAdmin, org, admin);
  await setOrganisationStatus(admin, org, 'verified');
  return documents;
}

// An employer that T-Placement has verified: { user, org }.
export async function makeVerifiedEmployer(email, name, admin) {
  const employer = await makeEmployer(email, name);
  await verifyEmployer(employer.user, employer.org, admin);
  return employer;
}

// ---------------------------------------------------------------------------
// Listings, applications and placements
// ---------------------------------------------------------------------------

// A new listing saved the way the app does it: always a draft. Returns its id.
export async function makeListing(userId, employer, overrides = {}) {
  const listing = {
    employer_id: employer,
    title: 'Electrical engineering placement',
    description: 'Work alongside our maintenance engineers on panel wiring, testing and fault finding across the site.',
    route_id: 9, postcode: 'MK42 9AA', region: 'east_of_england', places: 1, hours_total: 315,
    start_date: daysFromToday(-30), end_date: daysFromToday(90), closing_date: daysFromToday(14),
    ...overrides,
  };
  const columns = Object.keys(listing);
  const [row] = await rows(userId,
    `insert into public.listings (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(listing));
  return row.id;
}

export const setListingStatus = (userId, listing, status) =>
  rpc(userId, 'set_listing_status', { p_listing_id: listing, p_status: status });

export async function makeLiveListing(userId, employer, overrides) {
  const listing = await makeListing(userId, employer, overrides);
  await setListingStatus(userId, listing, 'live');
  return listing;
}

export const listingStatus = async (listing) =>
  (await ownerRows('select status from public.listings where id = $1', [listing]))[0]?.status;

// The student applies, the employer offers, the student accepts. Returns { application, placement }.
export async function placeStudent(student, employerUser, listing) {
  const application = await rpc(student, 'apply_to_listing', { p_listing_id: listing });
  await rpc(employerUser, 'set_application_status', { p_application_id: application, p_status: 'offered' });
  const placement = await rpc(student, 'accept_offer', { p_application_id: application });
  return { application, placement };
}

export const threadOf = async (column, value) =>
  (await ownerRows(`select id from public.message_threads where ${column} = $1`, [value]))[0].id;

// A concern raised as the app raises one: inserted by the person, with nothing returned (they
// cannot select from reports). Gives its id, found here as the database owner.
export async function raiseConcern(userId, report) {
  const columns = Object.keys(report);
  await rows(userId,
    `insert into public.reports (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(report));
  const [row] = await ownerRows(
    'select id from public.reports where raised_by = $1 order by created_at desc, id desc limit 1', [userId]);
  return row.id;
}
