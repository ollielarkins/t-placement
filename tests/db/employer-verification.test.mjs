// Employer verification: what an employer needs before it can be verified, what is fixed
// once it has been checked, and resubmitting after a rejection.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  as, asOwner, rows, count, ownerRows, rpc, call, overlap, refused, daysFromToday,
  makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation,
  uploadDocument, setSafeguardingLead, makeVerifiable, setOrganisationStatus, verifyEmployer,
  employerVersions, verifyCall,
} from './helpers.mjs';

const id = {};

const statusOf = async (org) => (await ownerRows('select status from public.organisations where id = $1', [org]))[0].status;
const verify = (org) => setOrganisationStatus(id.admin, org, 'verified');
const cannotVerify = (org, ...missing) => assert.rejects(verify(org), (error) => {
  assert.equal(error.code, 'P0001');
  assert.equal(error.message, `This employer cannot be verified yet. It still needs: ${missing.join('; ')}.`);
  return true;
});
const LEAD = 'a safeguarding lead name and email address';
const INSURANCE = 'a checked insurance document that has not expired';
const RISK = 'a checked risk assessment';

// Run a statement as the database owner but with a signed-in user's identity, to show the
// triggers hold even where table permissions and row-level security are not in the way.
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

test('setup: employers, a colleague, a college, a student and a T-Placement admin', async () => {
  id.admin = await makeAdmin('verify-admin@example.test');
  ({ user: id.userA, org: id.orgA } = await makeEmployer('verify-a@example.test', 'Verify A Ltd'));
  id.memberA = await joinOrganisation('verify-a-colleague@example.test', id.orgA, 'member');
  ({ user: id.userB, org: id.orgB } = await makeEmployer('verify-b@example.test', 'Verify B Ltd'));
  ({ org: id.college, staff: id.staff } = await makeCollege('Verify College', 'verify-college.example.test', 'staff@verify-college.example.test'));
  id.student = await makeStudent('student@verify-college.example.test', id.college);
});

// ---------------------------------------------------------------------------
// Verified means verified
// ---------------------------------------------------------------------------

test('an employer with nothing in place cannot be verified, and the message lists what is missing', async () => {
  await cannotVerify(id.orgA, LEAD, INSURANCE, RISK);
  assert.equal(await statusOf(id.orgA), 'pending');
});

test('a safeguarding lead needs both a name and a real-looking email address', async () => {
  await setSafeguardingLead(id.userA, id.orgA, 'Safeguarding Lead', null);
  await cannotVerify(id.orgA, LEAD, INSURANCE, RISK);
  await setSafeguardingLead(id.userA, id.orgA, '   ', 'safeguarding@example.test');
  await cannotVerify(id.orgA, LEAD, INSURANCE, RISK);
  await setSafeguardingLead(id.userA, id.orgA, 'Safeguarding Lead', 'not an email address');
  await cannotVerify(id.orgA, LEAD, INSURANCE, RISK);
  await setSafeguardingLead(id.userA, id.orgA, 'Safeguarding Lead', 'Safeguarding@Example.Test');
  await cannotVerify(id.orgA, INSURANCE, RISK);
});

test('uploaded documents do not count until a T-Placement admin has checked them', async () => {
  id.insurance = await uploadDocument(id.userA, id.orgA, 'insurance', daysFromToday(60));
  id.risk = await uploadDocument(id.userA, id.orgA, 'risk_assessment');
  await cannotVerify(id.orgA, INSURANCE, RISK);
  await rpc(id.admin, 'admin_check_document', { p_document_id: id.insurance.id });
  await cannotVerify(id.orgA, RISK);
  // Another kind of checked document is not a risk assessment.
  const other = await uploadDocument(id.userA, id.orgA, 'other');
  await rpc(id.admin, 'admin_check_document', { p_document_id: other.id });
  await cannotVerify(id.orgA, RISK);
});

test('insurance that has run out does not count', async () => {
  await rpc(id.admin, 'admin_check_document', { p_document_id: id.risk.id });
  // Time passes: the checked certificate expired yesterday.
  await ownerRows('update public.documents set expires_on = $2 where id = $1', [id.insurance.id, daysFromToday(-1)]);
  await cannotVerify(id.orgA, INSURANCE);
  // Insurance that runs out today still counts today.
  await ownerRows('update public.documents set expires_on = current_date where id = $1', [id.insurance.id]);
  await verify(id.orgA);
  assert.equal(await statusOf(id.orgA), 'verified');
});

test('verifying records who did it and tells the organisation', async () => {
  const [org] = await ownerRows('select verified_by, verified_at is not null as stamped from public.organisations where id = $1', [id.orgA]);
  assert.deepEqual(org, { verified_by: id.admin, stamped: true });
  for (const user of [id.userA, id.memberA]) {
    const notes = await rows(user, "select payload from public.notifications where kind = 'organisation_verified'");
    assert.deepEqual(notes.map((n) => n.payload), [{ organisation_id: id.orgA }]);
  }
});

test('only T-Placement admins can change an organisation\'s status', async () => {
  for (const [who, user] of Object.entries({ 'the employer\'s admin': id.userB, 'another employer': id.userA, 'college staff': id.staff, 'a student': id.student })) {
    await assert.rejects(setOrganisationStatus(user, id.orgB, 'verified'), refused('42501', /Only T-Placement admins can do that/), who);
  }
  await assert.rejects(setOrganisationStatus(null, id.orgB, 'verified'), /permission denied/);
  await assert.rejects(setOrganisationStatus(id.admin, id.orgB, null), refused('P0001', /^Choose a status\.$/));
  await assert.rejects(setOrganisationStatus(id.admin, randomUUID(), 'verified'), refused('P0001', /Organisation not found/));
  await assert.rejects(rows(id.userB, "update public.organisations set status = 'verified' where id = $1", [id.orgB]), /permission denied/);
  await assert.rejects(rows(id.userB, 'update public.organisations set verified_at = now() where id = $1', [id.orgB]), /permission denied/);
  assert.equal(await statusOf(id.orgB), 'pending');
});

test('colleges and DfE are verified without employer checks', async () => {
  await setOrganisationStatus(id.admin, id.college, 'suspended', 'Checking details');
  await verify(id.college);
  assert.equal(await statusOf(id.college), 'verified');
  const [dfe] = await ownerRows("insert into public.organisations (type, name) values ('dfe', 'Department (test)') returning id");
  await verify(dfe.id);
  assert.equal(await statusOf(dfe.id), 'verified');
});

test('a suspended employer needs everything in place again before it is verified again', async () => {
  await setOrganisationStatus(id.admin, id.orgA, 'suspended', 'Insurance has run out');
  await ownerRows('update public.documents set expires_on = $2 where id = $1', [id.insurance.id, daysFromToday(-1)]);
  await cannotVerify(id.orgA, INSURANCE);
  const renewed = await uploadDocument(id.userA, id.orgA, 'insurance', daysFromToday(365));
  await cannotVerify(id.orgA, INSURANCE);
  await rpc(id.admin, 'admin_check_document', { p_document_id: renewed.id });
  await verify(id.orgA);
  assert.equal(await statusOf(id.orgA), 'verified');
});

// ---------------------------------------------------------------------------
// Identity lock
// ---------------------------------------------------------------------------

const rename = (user, org, name) => count(user, 'update public.organisations set name = $2 where id = $1', [org, name]);
const setNumbers = (user, org, companiesHouse, charity) =>
  count(user, 'update public.employers set companies_house_number = $2, charity_number = $3 where organisation_id = $1', [org, companiesHouse, charity]);
const nameLocked = refused('P0001', /^Your organisation's name cannot be changed once it has been checked\. Contact T-Placement\.$/);
const numbersLocked = refused('P0001', /^Your Companies House and charity numbers cannot be changed once your organisation has been checked\. Contact T-Placement\.$/);

test('before it has been checked, an organisation\'s admin can correct its name and numbers', async () => {
  assert.equal(await rename(id.userB, id.orgB, 'Verify B Limited'), 1);
  assert.equal(await setNumbers(id.userB, id.orgB, '01234567', null), 1);
  // Plain members and outsiders cannot edit the organisation at all.
  assert.equal(await rename(id.memberA, id.orgA, 'Renamed by a member'), 0);
  assert.equal(await rename(id.userA, id.orgB, 'Renamed by a rival'), 0);
  assert.equal(await setNumbers(id.userA, id.orgB, '99999999', null), 0);
});

test('once verified, the name and the Companies House and charity numbers are fixed', async () => {
  await assert.rejects(rename(id.userA, id.orgA, 'Somebody Else Ltd'), nameLocked);
  await assert.rejects(setNumbers(id.userA, id.orgA, '07654321', null), numbersLocked);
  await assert.rejects(setNumbers(id.userA, id.orgA, null, '1234567'), numbersLocked);
  // Saving the same values again (a form that sends every field) is not a change.
  assert.equal(await rename(id.userA, id.orgA, 'Verify A Ltd'), 1);
  assert.equal(await setNumbers(id.userA, id.orgA, null, null), 1);
  const [org] = await ownerRows('select o.name, e.companies_house_number, e.charity_number from public.organisations o join public.employers e on e.organisation_id = o.id where o.id = $1', [id.orgA]);
  assert.deepEqual(org, { name: 'Verify A Ltd', companies_house_number: null, charity_number: null });
});

test('everything else about a verified employer can still be edited', async () => {
  assert.equal(await count(id.userA, "update public.organisations set address_line1 = '1 Test Street', town = 'Bedford', website = 'https://verify-a.example.test' where id = $1", [id.orgA]), 1);
  assert.equal(await count(id.userA, "update public.employers set sector = 'Engineering', size_band = '10-49', safeguarding_lead_phone = '01234 567890' where organisation_id = $1", [id.orgA]), 1);
});

test('a verified employer can change its safeguarding lead but not be left without one', async () => {
  await setSafeguardingLead(id.userA, id.orgA, 'New Lead', 'new-lead@example.test');
  const needsLead = refused('P0001', /^A verified employer needs a safeguarding lead with a name and an email address\.$/);
  await assert.rejects(setSafeguardingLead(id.userA, id.orgA, null, 'new-lead@example.test'), needsLead);
  await assert.rejects(setSafeguardingLead(id.userA, id.orgA, '  ', 'new-lead@example.test'), needsLead);
  await assert.rejects(setSafeguardingLead(id.userA, id.orgA, 'New Lead', null), needsLead);
  await assert.rejects(setSafeguardingLead(id.userA, id.orgA, 'New Lead', 'nonsense'), needsLead);
  const [employer] = await ownerRows('select safeguarding_lead_name, safeguarding_lead_email::text from public.employers where organisation_id = $1', [id.orgA]);
  assert.deepEqual(employer, { safeguarding_lead_name: 'New Lead', safeguarding_lead_email: 'new-lead@example.test' });
});

test('a suspended organisation is locked too; a rejected one can be corrected', async () => {
  await setOrganisationStatus(id.admin, id.orgA, 'suspended', 'Under review');
  await assert.rejects(rename(id.userA, id.orgA, 'Somebody Else Ltd'), nameLocked);
  await assert.rejects(setNumbers(id.userA, id.orgA, '07654321', null), numbersLocked);

  await setOrganisationStatus(id.admin, id.orgB, 'rejected', 'The company number does not match the name');
  assert.equal(await rename(id.userB, id.orgB, 'Verify B Trading Ltd'), 1);
  assert.equal(await setNumbers(id.userB, id.orgB, '07654321', null), 1);
});

test('colleges cannot rename themselves either', async () => {
  await assert.rejects(rename(id.staff, id.college, 'A Different College'), nameLocked);
  assert.equal(await count(id.staff, "update public.organisations set website = 'https://college.example.test' where id = $1", [id.college]), 1);
});

test('T-Placement admins and trusted database roles can still change a checked organisation', async () => {
  // Through the API an admin has no direct write access to these tables, so show the lock
  // itself: the same statement is refused for a member and allowed for a T-Placement admin.
  const renameSql = 'update public.organisations set name = $2 where id = $1';
  const numbersSql = "update public.employers set companies_house_number = '11111111' where organisation_id = $1";
  await assert.rejects(ownerActingAs(id.userA, renameSql, [id.orgA, 'Renamed by its admin']), nameLocked);
  await assert.rejects(ownerActingAs(id.userA, numbersSql, [id.orgA]), numbersLocked);
  await assert.rejects(ownerActingAs(id.memberA, renameSql, [id.orgA, 'Renamed by a member']), nameLocked);
  assert.equal((await ownerActingAs(id.admin, renameSql, [id.orgA, 'Verify A Group Ltd'])).rowCount, 1);
  assert.equal((await ownerActingAs(id.admin, numbersSql, [id.orgA])).rowCount, 1);
  // No signed-in user at all: a trusted database role.
  await ownerRows(renameSql, [id.orgA, 'Verify A Ltd']);
  await ownerRows('update public.employers set companies_house_number = null where organisation_id = $1', [id.orgA]);
  // A T-Placement admin signed in through the API still cannot write to the tables directly.
  assert.equal(await rename(id.admin, id.orgA, 'Renamed through the API'), 0);
});

test('a number changed at the very moment of verification does not slip through', async () => {
  const { user, org } = await makeEmployer('verify-race@example.test', 'Verify Race Ltd');
  await makeVerifiable(user, org, id.admin);
  const second = await overlap(
    { user: id.admin, ...verifyCall(org, await employerVersions(id.admin, org)) },
    { user, text: "update public.employers set companies_house_number = '22222222' where organisation_id = $1", params: [org] },
  );
  assert.equal(second.error?.code, 'P0001');
  assert.match(second.error.message, /cannot be changed once your organisation has been checked/);
  const [employer] = await ownerRows('select companies_house_number from public.employers where organisation_id = $1', [org]);
  assert.equal(employer.companies_house_number, null);

  // The same for the name: a rename that arrives while verification is going through waits
  // for it and is then refused.
  const renamed = await makeEmployer('verify-race-3@example.test', 'Verify Race Three Ltd');
  await makeVerifiable(renamed.user, renamed.org, id.admin);
  const rename = await overlap(
    { user: id.admin, ...verifyCall(renamed.org, await employerVersions(id.admin, renamed.org)) },
    { user: renamed.user, text: "update public.organisations set name = 'Somebody Else Ltd' where id = $1", params: [renamed.org] },
  );
  assert.equal(rename.error?.code, 'P0001');
  assert.match(rename.error.message, /name cannot be changed once it has been checked/);
  const [after] = await ownerRows('select name, status from public.organisations where id = $1', [renamed.org]);
  assert.deepEqual(after, { name: 'Verify Race Three Ltd', status: 'verified' });

  // The other way round: the employer empties its safeguarding lead first. Verification
  // waits for that change, then finds the details are no longer the ones the admin read.
  const other = await makeEmployer('verify-race-2@example.test', 'Verify Race Two Ltd');
  await makeVerifiable(other.user, other.org, id.admin);
  const verifying = await overlap(
    { user: other.user, text: 'update public.employers set safeguarding_lead_name = null where organisation_id = $1', params: [other.org] },
    { user: id.admin, ...verifyCall(other.org, await employerVersions(id.admin, other.org)) },
  );
  assert.equal(verifying.error?.code, 'P0001');
  assert.equal(verifying.error.message, 'These details changed after you opened this page. Check them again.');
  assert.equal(await statusOf(other.org), 'pending');
  // Read again, the page shows there is no safeguarding lead, and the database agrees.
  await cannotVerify(other.org, LEAD);
});

// ---------------------------------------------------------------------------
// Resubmitting
// ---------------------------------------------------------------------------

const resubmit = (user, org) => rpc(user, 'resubmit_organisation', { p_organisation_id: org });

test('only a rejected organisation can be resubmitted, and only by its own admin', async () => {
  const notRejected = refused('P0001', /^Only a rejected organisation can be sent for checking again\.$/);
  await assert.rejects(resubmit(id.userA, id.orgA), notRejected); // suspended
  const pending = await makeEmployer('verify-pending@example.test', 'Verify Pending Ltd');
  await assert.rejects(resubmit(pending.user, pending.org), notRejected);
  const verified = await makeEmployer('verify-done@example.test', 'Verify Done Ltd');
  await verifyEmployer(verified.user, verified.org, id.admin);
  await assert.rejects(resubmit(verified.user, verified.org), notRejected);

  // Organisation B is rejected. Nobody but its admin can resubmit it. Someone outside it is
  // not told that it exists (one-answer.test.mjs).
  const colleague = await joinOrganisation('verify-b-colleague@example.test', id.orgB, 'member');
  for (const [who, user] of Object.entries({ 'a plain member': colleague, 'a T-Placement admin': id.admin })) {
    await assert.rejects(resubmit(user, id.orgB), refused('42501', /^Only organisation admins can do that\.$/), who);
  }
  for (const [who, user] of Object.entries({ 'another employer': id.userA, 'college staff': id.staff, 'a student': id.student })) {
    await assert.rejects(resubmit(user, id.orgB), refused('P0001', /^Organisation not found\.$/), who);
  }
  await assert.rejects(resubmit(null, id.orgB), /permission denied/);
  await assert.rejects(resubmit(id.userB, randomUUID()), refused('P0001', /Organisation not found/));
  assert.equal(await statusOf(id.orgB), 'rejected');
});

test('resubmitting puts the organisation back to pending and tells T-Placement admins', async () => {
  const secondAdmin = await makeAdmin('verify-admin-2@example.test');
  await resubmit(id.userB, id.orgB);
  const [org] = await ownerRows(
    `select o.status, (select n.note from public.organisation_status_notes n where n.organisation_id = o.id) as status_note
     from public.organisations o where o.id = $1`, [id.orgB]);
  assert.deepEqual(org, { status: 'pending', status_note: 'The company number does not match the name' });
  for (const admin of [id.admin, secondAdmin]) {
    const notes = await rows(admin, "select payload from public.notifications where kind = 'organisation_resubmitted'");
    assert.deepEqual(notes.map((n) => n.payload), [{ organisation_id: id.orgB }]);
  }
  assert.equal((await rows(id.userB, "select 1 from public.notifications where kind = 'organisation_resubmitted'")).length, 0);
  // Once is enough: it is pending now.
  await assert.rejects(resubmit(id.userB, id.orgB), refused('P0001', /Only a rejected organisation/));
});

test('after resubmitting, the employer goes through the same checks', async () => {
  await cannotVerify(id.orgB, LEAD, INSURANCE, RISK);
  await verifyEmployer(id.userB, id.orgB, id.admin);
  assert.equal(await statusOf(id.orgB), 'verified');
  const [audit] = await as(id.admin, (q) => q(
    "select count(*)::int as n from public.audit_log where table_name = 'organisations' and record_id = $1 and action = 'update'", [id.orgB])).then((r) => r.rows);
  assert.ok(audit.n >= 4);
});
