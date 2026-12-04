// T-Placement verifies exactly the details it was shown (admin_verify_employer and its two
// versions), and a check on a document does not outlive the identity it was made for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  asOwner, rows, count, ownerRows, rpc, overlap, refused, daysFromToday, sleep,
  makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation, uploadDocument, makeVerifiable,
  setOrganisationStatus, employerVersions, verifyCall,
} from './helpers.mjs';

const id = {};
let n = 0;

const CHANGED = 'These details changed after you opened this page. Check them again.';
const changed = (error) => {
  assert.equal(error.code, 'P0001');
  assert.equal(error.message, CHANGED);
  return true;
};
const verifyWith = (admin, org, versions) => rpc(admin, 'admin_verify_employer', {
  p_organisation_id: org, p_organisation_version: versions.organisation, p_employer_version: versions.employer,
});
const organisation = async (org) =>
  (await ownerRows(
    `select o.name, o.status, (select n.note from public.organisation_status_notes n where n.organisation_id = o.id) as status_note,
            o.verified_by, o.verified_at is not null as stamped
     from public.organisations o where o.id = $1`, [org]))[0];
const statusOf = async (org) => (await organisation(org)).status;
const checkedDocuments = async (org) =>
  (await ownerRows('select kind from public.documents where organisation_id = $1 and checked_at is not null order by kind', [org])).map((d) => d.kind);
const stamps = async (org) =>
  (await ownerRows('select insurance_expires_on is not null as insurance, risk_assessment_on is not null as risk from public.employers where organisation_id = $1', [org]))[0];

// An employer with everything T-Placement asks for, its documents checked, not yet verified.
async function readyEmployer() {
  n += 1;
  const employer = await makeEmployer(`versions-${n}@example.test`, `Versions ${n} Ltd`);
  employer.documents = await makeVerifiable(employer.user, employer.org, id.admin);
  return employer;
}

// A statement run as the database owner but carrying a signed-in user's identity.
const ownerActingAs = (userId, text, params) => asOwner(async (q) => {
  await q('begin');
  try {
    await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated' })]);
    const result = await q(text, params);
    await q('commit');
    return result;
  } catch (error) {
    await q('rollback');
    throw error;
  }
});

test('setup: a T-Placement admin, a college and a student', async () => {
  id.admin = await makeAdmin('versions-admin@example.test');
  ({ org: id.college, staff: id.staff } = await makeCollege('Versions College', 'versions-college.example.test', 'staff@versions-college.example.test'));
  id.student = await makeStudent('student@versions-college.example.test', id.college);
});

// ---------------------------------------------------------------------------
// Checks belong to the identity they were made for
// ---------------------------------------------------------------------------

test('renaming an organisation that is waiting to be verified clears the checks on its documents', async () => {
  const employer = await readyEmployer();
  assert.deepEqual(await checkedDocuments(employer.org), ['insurance', 'risk_assessment']);

  // Saving the same name again, or another detail, is not a change of identity.
  assert.equal(await count(employer.user, 'update public.organisations set name = name, town = $2 where id = $1', [employer.org, 'Bedford']), 1);
  assert.deepEqual(await checkedDocuments(employer.org), ['insurance', 'risk_assessment']);

  assert.equal(await count(employer.user, "update public.organisations set name = 'Somebody Else Entirely Ltd' where id = $1", [employer.org]), 1);
  assert.deepEqual(await checkedDocuments(employer.org), []);
  assert.deepEqual(await stamps(employer.org), { insurance: false, risk: false });
  const [document] = await ownerRows('select checked_by from public.documents where id = $1', [employer.documents.insurance.id]);
  assert.equal(document.checked_by, null);

  await assert.rejects(setOrganisationStatus(id.admin, employer.org, 'verified'), refused('P0001',
    /^This employer cannot be verified yet\. It still needs: a checked insurance document that has not expired; a checked risk assessment\.$/));

  // T-Placement looks at the same files again, for the new name.
  await rpc(id.admin, 'admin_check_document', { p_document_id: employer.documents.insurance.id });
  await rpc(id.admin, 'admin_check_document', { p_document_id: employer.documents.risk.id });
  await setOrganisationStatus(id.admin, employer.org, 'verified');
  assert.equal(await statusOf(employer.org), 'verified');
});

test('so does a new Companies House or charity number', async () => {
  for (const change of ["companies_house_number = '76543210'", "charity_number = '1234567'"]) {
    const employer = await readyEmployer();
    assert.equal(await count(employer.user, "update public.employers set sector = 'Engineering' where organisation_id = $1", [employer.org]), 1);
    assert.deepEqual(await checkedDocuments(employer.org), ['insurance', 'risk_assessment'], 'a change of sector is not a change of identity');

    assert.equal(await count(employer.user, `update public.employers set ${change} where organisation_id = $1`, [employer.org]), 1);
    assert.deepEqual(await checkedDocuments(employer.org), [], change);
    assert.deepEqual(await stamps(employer.org), { insurance: false, risk: false });
  }
});

test('rejected, renamed and resubmitted: nothing is verified until the documents are checked again', async () => {
  const employer = await readyEmployer();
  await setOrganisationStatus(id.admin, employer.org, 'rejected', 'We could not confirm this company.');
  assert.deepEqual(await checkedDocuments(employer.org), ['insurance', 'risk_assessment']);

  assert.equal(await count(employer.user, "update public.organisations set name = 'Brand New Name Ltd' where id = $1", [employer.org]), 1);
  await rpc(employer.user, 'resubmit_organisation', { p_organisation_id: employer.org });
  assert.deepEqual(await checkedDocuments(employer.org), []);
  await assert.rejects(setOrganisationStatus(id.admin, employer.org, 'verified'), refused('P0001', /It still needs: a checked insurance document/));
  assert.equal(await statusOf(employer.org), 'pending');

  // One that had been verified cannot change its details at all once T-Placement has
  // stopped it (on-hold.test.mjs), so its old checks never meet a new name.
  const stopped = await readyEmployer();
  await setOrganisationStatus(id.admin, stopped.org, 'verified');
  await setOrganisationStatus(id.admin, stopped.org, 'rejected', 'We no longer accept this company.');
  await assert.rejects(count(stopped.user, "update public.organisations set name = 'Another New Name Ltd' where id = $1", [stopped.org]),
    refused('P0001', /^Your organisation's details cannot be changed while it is not verified\. Contact T-Placement\.$/));
  assert.deepEqual(await checkedDocuments(stopped.org), ['insurance', 'risk_assessment']);
});

test('a change made by T-Placement itself leaves the checks alone', async () => {
  const employer = await readyEmployer();
  await ownerActingAs(id.admin, "update public.organisations set name = 'Corrected By T-Placement Ltd' where id = $1", [employer.org]);
  await ownerRows("update public.employers set companies_house_number = '01010101' where organisation_id = $1", [employer.org]);
  assert.deepEqual(await checkedDocuments(employer.org), ['insurance', 'risk_assessment']);
});

test('insurance is not accepted with an expiry date more than 5 years away', async () => {
  const employer = await makeEmployer('versions-forever@example.test', 'Versions Forever Ltd');
  const tooFar = refused('P0001', /^That expiry date is more than 5 years away\. Check the certificate\.$/);
  // A date that is not a real day cannot even be saved (input-bounds.test.mjs).
  await assert.rejects(uploadDocument(employer.user, employer.org, 'insurance', 'infinity'),
    refused('23514', /documents_expires_on_real/));
  const forever = await uploadDocument(employer.user, employer.org, 'insurance', '2200-12-31');
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: forever.id }), tooFar);
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: forever.id, p_expires_on: '9999-12-31' }), tooFar);
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: forever.id, p_expires_on: daysFromToday(5 * 366 + 2) }), tooFar);
  await rpc(id.admin, 'admin_check_document', { p_document_id: forever.id, p_expires_on: daysFromToday(4 * 365) });
  const [row] = await ownerRows('select insurance_expires_on::text as until from public.employers where organisation_id = $1', [employer.org]);
  assert.equal(row.until, daysFromToday(4 * 365));
});

// ---------------------------------------------------------------------------
// Verifying what was shown
// ---------------------------------------------------------------------------

test('an employer is verified with the versions the admin\'s page read', async () => {
  const employer = await readyEmployer();
  const colleague = await joinOrganisation(`versions-colleague-${n}@example.test`, employer.org, 'member');
  await ownerRows("insert into public.organisation_status_notes (organisation_id, note) values ($1, 'An old note')", [employer.org]);
  const seen = await employerVersions(id.admin, employer.org);
  assert.match(seen.organisation, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  assert.match(seen.employer, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);

  await verifyWith(id.admin, employer.org, seen);
  assert.deepEqual(await organisation(employer.org), {
    name: `Versions ${n} Ltd`, status: 'verified', status_note: null, verified_by: id.admin, stamped: true,
  });
  for (const user of [employer.user, colleague]) {
    const notes = await rows(user, "select payload from public.notifications where kind = 'organisation_verified'");
    assert.deepEqual(notes.map((note) => note.payload), [{ organisation_id: employer.org }]);
  }
});

test('a missing version is refused like a stale one', async () => {
  const employer = await readyEmployer();
  const seen = await employerVersions(id.admin, employer.org);
  await assert.rejects(verifyWith(id.admin, employer.org, { organisation: null, employer: seen.employer }), changed);
  await assert.rejects(verifyWith(id.admin, employer.org, { organisation: seen.organisation, employer: null }), changed);
  await assert.rejects(verifyWith(id.admin, employer.org, { organisation: null, employer: null }), changed);
  // The two the wrong way round are not the versions either.
  await assert.rejects(verifyWith(id.admin, employer.org, { organisation: '2020-01-01 00:00:00+00', employer: seen.employer }), changed);
  assert.equal(await statusOf(employer.org), 'pending');
});

test('anything the employer changes after the page was read stops the verification', async () => {
  const edits = [
    ['organisations', "address_line1 = '99 Other Street'", 'id'],
    ['organisations', "website = 'https://elsewhere.example.test'", 'id'],
    ['employers', "safeguarding_lead_name = 'Someone Else', safeguarding_lead_email = 'someone.else@example.test'", 'organisation_id'],
    ['employers', "sector = 'Something different'", 'organisation_id'],
  ];
  for (const [table, change, key] of edits) {
    const employer = await readyEmployer();
    const seen = await employerVersions(id.admin, employer.org);
    await sleep(5);
    assert.equal(await count(employer.user, `update public.${table} set ${change} where ${key} = $1`, [employer.org]), 1);
    await assert.rejects(verifyWith(id.admin, employer.org, seen), changed, change);
    assert.equal(await statusOf(employer.org), 'pending');
    // Read again, the admin sees the new details and can verify those.
    await verifyWith(id.admin, employer.org, await employerVersions(id.admin, employer.org));
    assert.equal(await statusOf(employer.org), 'verified');
  }
});

test('checking a document changes the employer\'s version too', async () => {
  n += 1;
  const employer = await makeEmployer(`versions-${n}@example.test`, `Versions ${n} Ltd`);
  await rows(employer.user, "update public.employers set safeguarding_lead_name = 'Lead', safeguarding_lead_email = 'lead@example.test' where organisation_id = $1", [employer.org]);
  const insurance = await uploadDocument(employer.user, employer.org, 'insurance', daysFromToday(200));
  const risk = await uploadDocument(employer.user, employer.org, 'risk_assessment');
  await rpc(id.admin, 'admin_check_document', { p_document_id: insurance.id });
  const seen = await employerVersions(id.admin, employer.org);
  await sleep(5);
  await rpc(id.admin, 'admin_check_document', { p_document_id: risk.id });
  await assert.rejects(verifyWith(id.admin, employer.org, seen), changed);
  await verifyWith(id.admin, employer.org, await employerVersions(id.admin, employer.org));
  assert.equal(await statusOf(employer.org), 'verified');
});

test('the requirements are the same as before, with the same message', async () => {
  n += 1;
  const employer = await makeEmployer(`versions-${n}@example.test`, `Versions ${n} Ltd`);
  await assert.rejects(verifyWith(id.admin, employer.org, await employerVersions(id.admin, employer.org)), (error) => {
    assert.equal(error.code, 'P0001');
    assert.equal(error.message, 'This employer cannot be verified yet. It still needs: a safeguarding lead name and email address; a checked insurance document that has not expired; a checked risk assessment.');
    return true;
  });
  // A name nobody can read is not a name.
  await rows(employer.user, "update public.employers set safeguarding_lead_name = U&'\\200B', safeguarding_lead_email = 'lead@example.test' where organisation_id = $1", [employer.org]);
  await assert.rejects(verifyWith(id.admin, employer.org, await employerVersions(id.admin, employer.org)),
    refused('P0001', /It still needs: a safeguarding lead name and email address; a checked insurance/));
  assert.equal(await statusOf(employer.org), 'pending');
});

test('only T-Placement admins verify, and only employers are verified this way', async () => {
  const employer = await readyEmployer();
  const seen = await employerVersions(id.admin, employer.org);
  for (const [who, user] of Object.entries({ 'the employer\'s own admin': employer.user, 'college staff': id.staff, 'a student': id.student })) {
    await assert.rejects(verifyWith(user, employer.org, seen), refused('42501', /^Only T-Placement admins can do that\.$/), who);
  }
  await assert.rejects(verifyWith(null, employer.org, seen), /permission denied for function admin_verify_employer/);
  assert.equal(await statusOf(employer.org), 'pending');

  const collegeVersion = (await ownerRows('select updated_at::text as at from public.organisations where id = $1', [id.college]))[0].at;
  await assert.rejects(verifyWith(id.admin, id.college, { organisation: collegeVersion, employer: collegeVersion }),
    refused('P0001', /^This organisation is not an employer\.$/));
  await assert.rejects(verifyWith(id.admin, randomUUID(), seen), refused('P0001', /^Organisation not found\.$/));
});

test('admin_set_organisation_status no longer verifies an employer, and does everything else it did', async () => {
  const employer = await readyEmployer();
  const set = (org, status, note) => rpc(id.admin, 'admin_set_organisation_status', {
    p_organisation_id: org, p_status: status, ...(note === undefined ? {} : { p_note: note }),
  });
  await assert.rejects(set(employer.org, 'verified'), refused('P0001', /^Verify an employer from its page, after checking its details\.$/));
  assert.equal(await statusOf(employer.org), 'pending');

  await assert.rejects(set(employer.org, 'suspended'), refused('P0001', /^Give a reason\.$/));
  await assert.rejects(set(employer.org, 'rejected', '\t​'), refused('P0001', /^Give a reason\.$/));
  await set(employer.org, 'rejected', 'The insurance is in another company\'s name.');
  assert.deepEqual(await organisation(employer.org), {
    name: `Versions ${n} Ltd`, status: 'rejected', status_note: 'The insurance is in another company\'s name.', verified_by: null, stamped: false,
  });
  await set(employer.org, 'suspended', 'Under review.');
  await set(employer.org, 'pending');
  assert.equal(await statusOf(employer.org), 'pending');

  // Colleges and DfE are still verified here.
  await set(id.college, 'suspended', 'Checking details.');
  await set(id.college, 'verified');
  assert.equal(await statusOf(id.college), 'verified');
  const [dfe] = await ownerRows("insert into public.organisations (type, name) values ('dfe', 'Department (versions test)') returning id");
  await set(dfe.id, 'verified');
  assert.equal(await statusOf(dfe.id), 'verified');
});

test('nobody signed in can write the employer\'s version, and every change moves it on', async () => {
  const employer = await readyEmployer();
  await assert.rejects(rows(employer.user, 'update public.employers set updated_at = now() where organisation_id = $1', [employer.org]), /permission denied/);
  await assert.rejects(rows(id.admin, 'update public.employers set updated_at = now() where organisation_id = $1', [employer.org]), /permission denied/);
  const before = (await employerVersions(id.admin, employer.org)).employer;
  await sleep(5);
  await rows(employer.user, "update public.employers set size_band = '10-49' where organisation_id = $1", [employer.org]);
  const after = (await employerVersions(id.admin, employer.org)).employer;
  assert.notEqual(after, before);
  assert.ok(new Date(after) >= new Date(before));
});

// ---------------------------------------------------------------------------
// At the same moment
// ---------------------------------------------------------------------------

test('a rename that lands first stops the verification; one that arrives second meets the identity lock', async () => {
  const first = await readyEmployer();
  const landed = await overlap(
    { user: first.user, text: "update public.organisations set name = 'Renamed In Time Ltd' where id = $1", params: [first.org] },
    { user: id.admin, ...verifyCall(first.org, await employerVersions(id.admin, first.org)) },
  );
  assert.ok(landed.error, 'the employer was verified under a name the admin never saw');
  changed(landed.error);
  assert.deepEqual((await organisation(first.org)).status, 'pending');
  assert.equal((await organisation(first.org)).name, 'Renamed In Time Ltd');
  assert.deepEqual(await checkedDocuments(first.org), []);

  const second = await readyEmployer();
  const late = await overlap(
    { user: id.admin, ...verifyCall(second.org, await employerVersions(id.admin, second.org)) },
    { user: second.user, text: "update public.organisations set name = 'Renamed Too Late Ltd' where id = $1", params: [second.org] },
  );
  assert.equal(late.error?.code, 'P0001');
  assert.match(late.error.message, /name cannot be changed once it has been checked/);
  const after = await organisation(second.org);
  assert.equal(after.status, 'verified');
  assert.notEqual(after.name, 'Renamed Too Late Ltd');
  assert.deepEqual(await checkedDocuments(second.org), ['insurance', 'risk_assessment']);
});

test('the same for the Companies House number', async () => {
  const number = async (org) =>
    (await ownerRows('select companies_house_number from public.employers where organisation_id = $1', [org]))[0].companies_house_number;

  const first = await readyEmployer();
  const landed = await overlap(
    { user: first.user, text: "update public.employers set companies_house_number = '22222222' where organisation_id = $1", params: [first.org] },
    { user: id.admin, ...verifyCall(first.org, await employerVersions(id.admin, first.org)) },
  );
  assert.ok(landed.error, 'the employer was verified with a number the admin never saw');
  changed(landed.error);
  assert.equal(await statusOf(first.org), 'pending');
  assert.equal(await number(first.org), '22222222');
  assert.deepEqual(await checkedDocuments(first.org), []);

  const second = await readyEmployer();
  const late = await overlap(
    { user: id.admin, ...verifyCall(second.org, await employerVersions(id.admin, second.org)) },
    { user: second.user, text: "update public.employers set companies_house_number = '33333333' where organisation_id = $1", params: [second.org] },
  );
  assert.equal(late.error?.code, 'P0001');
  assert.match(late.error.message, /numbers cannot be changed once your organisation has been checked/);
  assert.equal(await statusOf(second.org), 'verified');
  assert.equal(await number(second.org), null);
});
