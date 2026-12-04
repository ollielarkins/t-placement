// Document files: who can upload, read and delete them, how a documents row is tied to its
// file, and the admin check. The Storage API checks permissions by running an insert, select
// or delete on storage.objects as the signed-in role, so that is what these tests do.
// An organisation's admins add and remove its documents; its plain members only read them
// (document-files.test.mjs has the tests for that rule and for what holds when a file is
// really written).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BUCKET, asOwner, sleep, rows, count, ownerRows, rpc, daysFromToday, todayIso,
  createUser, makeAdmin, makeCollege, makeStudent, makeEmployer,
  newPath, upload, visibleFiles, removeFile, addDocument, uploadDocument,
} from './helpers.mjs';

const id = {};
const path = {};

const NOT_AN_ADMIN = /Only an organisation's admins can add its documents/;

// Remove file rows the way the Storage API can and plain SQL cannot.
const storageDelete = (where, params) => asOwner(async (q) => {
  await q('begin');
  await q("select set_config('storage.allow_delete_query', 'true', true)");
  await q(`delete from storage.objects where bucket_id = '${BUCKET}' and ${where}`, params);
  await q('commit');
});

test('setup: two employers, a second team member, a college, a student and a T-Placement admin', async () => {
  id.admin = await makeAdmin('docs-admin@example.test');
  const college = await makeCollege('Docs College', 'docs-college.example.test', 'staff@docs-college.example.test');
  id.college = college.org;
  id.staff = college.staff;
  id.student = await makeStudent('student@docs-college.example.test', id.college);
  ({ user: id.userA, org: id.orgA } = await makeEmployer('docs-a@example.test', 'Docs A Ltd'));
  ({ user: id.userB, org: id.orgB } = await makeEmployer('docs-b@example.test', 'Docs B Ltd'));
  // A colleague in organisation A who is a plain member, not an organisation admin.
  id.memberA = await createUser('docs-a-colleague@example.test');
  await ownerRows("update public.profiles set role = 'employer' where id = $1", [id.memberA]);
  await ownerRows("insert into public.memberships (user_id, organisation_id, role) values ($1, $2, 'member')", [id.memberA, id.orgA]);
});

test('the bucket is private, capped at 10 MB and takes PDF, JPEG and PNG only', async () => {
  const [bucket] = await ownerRows('select * from storage.buckets where id = $1', [BUCKET]);
  assert.equal(bucket.public, false);
  assert.equal(Number(bucket.file_size_limit), 10 * 1024 * 1024);
  assert.deepEqual(bucket.allowed_mime_types, ['application/pdf', 'image/jpeg', 'image/png']);
});

test('organisation admins upload into their own organisation folder and nowhere else', async () => {
  path.insurance = newPath(id.orgA);
  path.risk = newPath(id.orgA, 'jpg');
  path.spare = newPath(id.orgA, 'png');
  path.orgB = newPath(id.orgB);
  await upload(id.userA, path.insurance);
  await upload(id.userA, path.risk);
  await upload(id.userA, path.spare);
  await upload(id.userB, path.orgB);

  for (const [who, user] of Object.entries({
    'a plain member': id.memberA, 'another employer': id.userB, 'a student': id.student, 'college staff': id.staff,
    'a T-Placement admin': id.admin,
  })) {
    await assert.rejects(upload(user, newPath(id.orgA)), NOT_AN_ADMIN, `${who} uploaded into organisation A's folder`);
  }
  await assert.rejects(upload(null, newPath(id.orgA)), /row-level security/, 'someone signed out uploaded');
  await assert.rejects(upload(id.userA, newPath(id.orgA), 'some-other-bucket'), /row-level security|foreign key/);

  // The college's admin is an admin of the college, so the college has a folder of its own.
  path.college = newPath(id.college);
  await upload(id.staff, path.college);
  await assert.rejects(upload(id.userA, newPath(id.college)), NOT_AN_ADMIN);
});

test('a badly named file is refused cleanly, never with a cast error', async () => {
  const file = `${randomUUID()}.pdf`;
  const bad = [
    `not-a-uuid/${file}`,                       // folder is not an organisation id
    file,                                       // no folder
    `${id.orgA}/holiday photo.pdf`,             // not a generated name
    `${id.orgA}/${randomUUID()}.html`,          // not an allowed extension
    `${id.orgA}/${randomUUID()}.PDF`,           // upper case
    `${id.orgA}/${randomUUID()}.pdf.exe`,       // something after the extension
    `${id.orgA}/nested/${file}`,                // extra folder
    `${id.orgA.toUpperCase()}/${file}`,         // upper-case organisation id
    `${id.orgA}/../${id.orgB}/${file}`,         // path tricks
    `${id.orgB}/../${id.orgA}/${file}`,
    ` ${id.orgA}/${file}`,                      // leading space
    `${id.orgA}/${file}\n`,                     // trailing newline
    `${id.orgA}//${file}`,
    '',
  ];
  for (const name of bad) {
    await assert.rejects(upload(id.userA, name), /not a name a document file can have/, `accepted or threw oddly: ${JSON.stringify(name)}`);
  }
});

test('members read their own files, admins read all, everyone else sees nothing of them', async () => {
  const ofA = [path.insurance, path.risk, path.spare].sort();
  assert.deepEqual(await visibleFiles(id.userA), ofA);
  assert.deepEqual(await visibleFiles(id.memberA), ofA);
  assert.deepEqual(await visibleFiles(id.userB), [path.orgB]);
  assert.deepEqual(await visibleFiles(id.staff), [path.college]);
  assert.deepEqual(await visibleFiles(id.admin), [...ofA, path.orgB, path.college].sort());
  assert.deepEqual(await visibleFiles(id.student), []);
  assert.deepEqual(await visibleFiles(null), []);
});

test('nobody can replace, move or rename a file', async () => {
  for (const user of [id.userA, id.memberA, id.userB, id.staff, id.admin, id.student, null]) {
    assert.equal(await count(user, "update storage.objects set name = name || '.x' where bucket_id = $1", [BUCKET]), 0);
    assert.equal(await count(user, "update storage.objects set metadata = '{}' where bucket_id = $1", [BUCKET]), 0);
    assert.equal(await count(user, 'update storage.objects set name = $2 where bucket_id = $1', [BUCKET, newPath(id.orgB)]), 0);
  }
});

test('a documents row needs an uploaded file in its own organisation folder', async () => {
  await assert.rejects(addDocument(id.userA, id.orgA, 'insurance', newPath(id.orgA)), /Upload the file/);
  // Ben cannot register Ada's file, under either organisation.
  await assert.rejects(addDocument(id.userB, id.orgB, 'insurance', path.insurance), /does not belong/);
  await assert.rejects(addDocument(id.userB, id.orgA, 'insurance', path.insurance), NOT_AN_ADMIN);
  // Ada cannot register Ben's file as hers, and college staff cannot register an employer's.
  await assert.rejects(addDocument(id.userA, id.orgA, 'insurance', path.orgB), /does not belong/);
  await assert.rejects(addDocument(id.staff, id.college, 'other', path.insurance), /does not belong/);
  await assert.rejects(addDocument(id.staff, id.orgA, 'other', path.insurance), NOT_AN_ADMIN);
  await assert.rejects(addDocument(id.student, id.orgA, 'other', path.insurance), NOT_AN_ADMIN);
  await assert.rejects(addDocument(id.admin, id.orgA, 'other', path.insurance), NOT_AN_ADMIN);
  await assert.rejects(addDocument(id.memberA, id.orgA, 'other', path.insurance), NOT_AN_ADMIN);
  await assert.rejects(addDocument(null, id.orgA, 'other', path.insurance), /permission denied/);

  id.insurance = await addDocument(id.userA, id.orgA, 'insurance', path.insurance, daysFromToday(200));
  id.risk = await addDocument(id.userA, id.orgA, 'risk_assessment', path.risk);
  await assert.rejects(addDocument(id.userA, id.orgA, 'other', path.insurance), /documents_storage_path_key/);

  const [doc] = await rows(id.userA, 'select uploaded_by, checked_at from public.documents where id = $1', [id.insurance]);
  assert.deepEqual(doc, { uploaded_by: id.userA, checked_at: null });
});

test('the uploader cannot mark a document as checked or choose who uploaded it', async () => {
  const insert = (columns, values, params) => rows(id.userA,
    `insert into public.documents (organisation_id, kind, storage_path, file_name, ${columns}) values ($1, 'other', $2, 'x.pdf', ${values})`,
    [id.orgA, path.spare, ...params]);
  await assert.rejects(insert('checked_at', 'now()', []), /permission denied/);
  await assert.rejects(insert('checked_by', '$3', [id.admin]), /permission denied/);
  await assert.rejects(insert('uploaded_by', '$3', [id.memberA]), /permission denied/);
  await assert.rejects(rows(id.userA, 'update public.documents set checked_at = now() where id = $1', [id.insurance]), /permission denied/);
  await assert.rejects(rows(id.userA, "update public.documents set kind = 'other' where id = $1", [id.insurance]), /permission denied/);
  await assert.rejects(rows(id.userA, 'update public.documents set storage_path = $2 where id = $1', [id.insurance, path.spare]), /permission denied/);
  await assert.rejects(
    rows(id.userA, "insert into public.documents (organisation_id, kind, storage_path, file_name) values ($1, 'other', $2, $3)",
      [id.orgA, path.spare, 'x'.repeat(256)]),
    /documents_file_name_length/,
  );
});

test('documents rows are private to the organisation and T-Placement admins', async () => {
  const seen = async (user) => (await rows(user, 'select id from public.documents where organisation_id = $1', [id.orgA])).length;
  assert.equal(await seen(id.userA), 2);
  assert.equal(await seen(id.memberA), 2);
  assert.equal(await seen(id.admin), 2);
  assert.equal(await seen(id.userB), 0);
  assert.equal(await seen(id.staff), 0);
  assert.equal(await seen(id.student), 0);
  await assert.rejects(rows(null, 'select id from public.documents'), /permission denied/);
});

test('a file cannot be deleted while a document points to it', async () => {
  assert.equal(await removeFile(id.userA, path.insurance), 0);
  assert.equal(await removeFile(id.memberA, path.risk), 0);
  for (const user of [id.memberA, id.userB, id.staff, id.admin, id.student, null]) {
    assert.equal(await removeFile(user, path.spare), 0);
  }
  // No document points at the spare file, so the organisation's admin can clear it up.
  assert.equal(await removeFile(id.userA, path.spare), 1);
});

test('only T-Placement admins can check a document', async () => {
  for (const user of [id.userA, id.memberA, id.userB, id.staff, id.student]) {
    await assert.rejects(rpc(user, 'admin_check_document', { p_document_id: id.insurance }), /Only T-Placement admins/);
  }
  await assert.rejects(rpc(null, 'admin_check_document', { p_document_id: id.insurance }), /permission denied/);
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: randomUUID() }), /Document not found/);
});

test('checking insurance needs an expiry date that has not passed, and copies it to the employer', async () => {
  await assert.rejects(
    rpc(id.admin, 'admin_check_document', { p_document_id: id.insurance, p_expires_on: daysFromToday(-1) }),
    /expiry date that has not passed/,
  );
  // The admin corrects the date the employer typed.
  const corrected = daysFromToday(180);
  await rpc(id.admin, 'admin_check_document', { p_document_id: id.insurance, p_expires_on: corrected });

  const [doc] = await rows(id.userA, 'select checked_by, checked_at is not null as checked, expires_on::text from public.documents where id = $1', [id.insurance]);
  assert.deepEqual(doc, { checked_by: id.admin, checked: true, expires_on: corrected });
  const [employer] = await rows(id.userA, 'select insurance_expires_on::text, risk_assessment_on from public.employers where organisation_id = $1', [id.orgA]);
  assert.deepEqual(employer, { insurance_expires_on: corrected, risk_assessment_on: null });

  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: id.insurance }), /already been checked/);

  // Everyone in the organisation is told, and nobody else.
  for (const user of [id.userA, id.memberA]) {
    const notes = await rows(user, "select payload from public.notifications where kind = 'document_checked'");
    assert.deepEqual(notes.map((n) => n.payload), [{ document_id: id.insurance, kind: 'insurance' }]);
  }
  assert.equal((await rows(id.userB, "select 1 from public.notifications where kind = 'document_checked'")).length, 0);
});

test('insurance with no expiry date cannot be checked', async () => {
  const doc = await uploadDocument(id.userB, id.orgB, 'insurance');
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: doc.id }), /expiry date that has not passed/);
});

test('the employer record shows the latest expiry of all checked insurance', async () => {
  // An older certificate checked afterwards does not pull the date back.
  const older = await uploadDocument(id.userA, id.orgA, 'insurance', daysFromToday(30));
  await rpc(id.admin, 'admin_check_document', { p_document_id: older.id });
  let [employer] = await rows(id.userA, 'select insurance_expires_on::text from public.employers where organisation_id = $1', [id.orgA]);
  assert.equal(employer.insurance_expires_on, daysFromToday(180));

  const renewed = await uploadDocument(id.userA, id.orgA, 'insurance', daysFromToday(500));
  await rpc(id.admin, 'admin_check_document', { p_document_id: renewed.id });
  [employer] = await rows(id.userA, 'select insurance_expires_on::text from public.employers where organisation_id = $1', [id.orgA]);
  assert.equal(employer.insurance_expires_on, daysFromToday(500));
});

test('checking a risk assessment stamps the employer record with today', async () => {
  await rpc(id.admin, 'admin_check_document', { p_document_id: id.risk });
  const [employer] = await rows(id.userA, 'select risk_assessment_on::text from public.employers where organisation_id = $1', [id.orgA]);
  assert.equal(employer.risk_assessment_on, todayIso());
});

test('employers cannot set the insurance or risk assessment dates themselves', async () => {
  await assert.rejects(rows(id.userA, 'update public.employers set insurance_expires_on = $1', [daysFromToday(999)]), /permission denied/);
  await assert.rejects(rows(id.userA, 'update public.employers set risk_assessment_on = current_date'), /permission denied/);
});

test('a checked document and its file can no longer be deleted by the organisation', async () => {
  for (const user of [id.userA, id.memberA]) {
    assert.equal(await count(user, 'delete from public.documents where id = $1', [id.insurance]), 0);
    assert.equal(await removeFile(user, path.insurance), 0);
  }
  assert.equal(await count(id.admin, 'delete from public.documents where id = $1', [id.insurance]), 0);
  assert.ok((await visibleFiles(id.userA)).includes(path.insurance));
});

test('deleting an unchecked document: the row first, then the file', async () => {
  const doc = await uploadDocument(id.userA, id.orgA, 'other');
  assert.equal(await removeFile(id.userA, doc.path), 0);
  for (const user of [id.memberA, id.userB, id.staff, id.student, id.admin]) {
    assert.equal(await count(user, 'delete from public.documents where id = $1', [doc.id]), 0);
  }
  assert.equal(await count(id.userA, 'delete from public.documents where id = $1', [doc.id]), 1);
  assert.equal(await removeFile(id.memberA, doc.path), 0);
  assert.equal(await removeFile(id.userA, doc.path), 1);
});

test('a document whose file has gone cannot be checked', async () => {
  const doc = await uploadDocument(id.userB, id.orgB, 'risk_assessment');
  await storageDelete('name = $1', [doc.path]);
  await assert.rejects(rpc(id.admin, 'admin_check_document', { p_document_id: doc.id }), /file for this document is missing/);
  const [row] = await ownerRows('select checked_at from public.documents where id = $1', [doc.id]);
  assert.equal(row.checked_at, null);
});

test('a file being deleted at the very moment of the check is noticed', async () => {
  const { user, org } = await makeEmployer('docs-race@example.test', 'Docs Race Ltd');
  const doc = await uploadDocument(user, org, 'insurance', daysFromToday(100));
  // The organisation cannot delete a file a document points at, so this is a trusted role
  // (someone closing the account, say). Its delete has started but not finished when the
  // admin checks the document.
  const outcome = await asOwner(async (q) => {
    await q('begin');
    await q("select set_config('storage.allow_delete_query', 'true', true)");
    await q('delete from storage.objects where bucket_id = $1 and name = $2', [BUCKET, doc.path]);
    const checking = rpc(id.admin, 'admin_check_document', { p_document_id: doc.id }).then(() => ({}), (error) => ({ error }));
    await sleep(200);
    await q('commit');
    return checking;
  });
  assert.match(outcome.error?.message ?? '', /file for this document is missing/);
  const [row] = await ownerRows('select checked_at from public.documents where id = $1', [doc.id]);
  assert.equal(row.checked_at, null);
});

test('an organisation folder holds at most 200 files', async () => {
  const { user, org } = await makeEmployer('docs-full@example.test', 'Docs Full Ltd');
  await ownerRows(
    `insert into storage.objects (bucket_id, name)
     select $1, $2 || '/' || gen_random_uuid() || '.pdf' from generate_series(1, 199)`,
    [BUCKET, org],
  );
  const last = newPath(org);
  await upload(user, last);
  await assert.rejects(upload(user, newPath(org)), /folder is full/);
  // Other organisations are not affected, and clearing a file makes room again.
  await upload(id.userB, newPath(id.orgB));
  assert.equal(await removeFile(user, last), 1);
  await upload(user, newPath(org));
});

test('someone removed from the organisation loses the files straight away', async () => {
  assert.equal(await count(id.userA, 'delete from public.memberships where user_id = $1 and organisation_id = $2', [id.memberA, id.orgA]), 1);
  assert.deepEqual(await visibleFiles(id.memberA), []);
  await assert.rejects(upload(id.memberA, newPath(id.orgA)), NOT_AN_ADMIN);
  assert.equal((await rows(id.memberA, 'select 1 from public.documents')).length, 0);
});

test('an organisation cannot be deleted while its folder still holds files', async () => {
  await assert.rejects(ownerRows('delete from public.organisations where id = $1', [id.orgB]), /still has files in storage/);
  await storageDelete("name like $1 || '/%'", [id.orgB]);
  await ownerRows('delete from public.organisations where id = $1', [id.orgB]);
  const [{ n }] = await ownerRows('select count(*)::int as n from public.documents where organisation_id = $1', [id.orgB]);
  assert.equal(n, 0);
  // Its former admin is left with nothing.
  assert.deepEqual(await visibleFiles(id.userB), []);
});

test('the check is in the audit log under the admin', async () => {
  const entries = await rows(id.admin,
    "select actor_id, new_row ->> 'checked_by' as checked_by from public.audit_log where table_name = 'documents' and action = 'update' and record_id = $1",
    [id.insurance]);
  assert.deepEqual(entries, [{ actor_id: id.admin, checked_by: id.admin }]);
  const employer = await rows(id.admin,
    "select actor_id from public.audit_log where table_name = 'employers' and action = 'update' and record_id = $1",
    [id.orgA]);
  assert.ok(employer.length >= 2);
  assert.ok(employer.every((e) => e.actor_id === id.admin));
});

test('SQL cannot delete files behind Storage\'s back', async () => {
  await assert.rejects(
    asOwner((q) => q('delete from storage.objects where bucket_id = $1', [BUCKET])),
    /Use the Storage API/,
  );
});
