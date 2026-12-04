// Who adds and removes an organisation's documents (its admins only), and what holds at the
// moment a file is really written.
//
// The Storage API checks an upload by running the insert as the signed-in user, and then
// writes the row itself with its own trusted role. Through a signed upload URL the first
// step happened when the URL was made, up to two hours earlier, and only the trusted write
// happens when the file arrives. So the rules that must hold when a file lands are checked
// here the way Storage writes: as the database owner, naming the uploader in `owner`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BUCKET, pool, sleep, asOwner, open, rows, count, ownerRows, rpc, refused, daysFromToday,
  makeAdmin, makeCollege, makeStudent, makeEmployer, joinOrganisation,
  newPath, upload, visibleFiles, removeFile, addDocument, uploadDocument, storeFile,
} from './helpers.mjs';

const id = {};
const path = {};

const NOT_AN_ADMIN = /Only an organisation's admins can add its documents/;

const fileVersion = async (name) =>
  (await ownerRows('select version from storage.objects where bucket_id = $1 and name = $2', [BUCKET, name]))[0]?.version;
const filesIn = async (org) =>
  (await ownerRows("select count(*)::int as n from storage.objects where bucket_id = $1 and name like $2 || '/%'", [BUCKET, org]))[0].n;

test('setup: an employer with an admin, a second admin and a plain member; another employer; a college; a T-Placement admin', async () => {
  id.admin = await makeAdmin('files-admin@example.test');
  const college = await makeCollege('Files College', 'files-college.example.test', 'staff@files-college.example.test');
  id.college = college.org;
  id.staff = college.staff;
  id.student = await makeStudent('student@files-college.example.test', id.college);
  ({ user: id.boss, org: id.org } = await makeEmployer('files-boss@example.test', 'Files Ltd'));
  id.deputy = await joinOrganisation('files-deputy@example.test', id.org, 'admin');
  id.member = await joinOrganisation('files-member@example.test', id.org, 'member');
  ({ user: id.rival, org: id.rivalOrg } = await makeEmployer('files-rival@example.test', 'Files Rival Ltd'));
});

// ---------------------------------------------------------------------------
// Only an organisation's admins add and remove its documents
// ---------------------------------------------------------------------------

test('an organisation admin uploads a file, saves the document, and deletes an unchecked document and a spare file', async () => {
  const doc = await uploadDocument(id.boss, id.org, 'other');
  path.spare = newPath(id.org, 'png');
  await upload(id.boss, path.spare);

  assert.equal(await count(id.boss, 'delete from public.documents where id = $1', [doc.id]), 1);
  assert.equal(await removeFile(id.boss, doc.path), 1);
  assert.equal(await removeFile(id.boss, path.spare), 1);

  // What the rest of this file works with: an insurance document, a risk assessment and a
  // file no document points at.
  ({ id: id.insurance, path: path.insurance } = await uploadDocument(id.boss, id.org, 'insurance', daysFromToday(200)));
  ({ id: id.risk, path: path.risk } = await uploadDocument(id.deputy, id.org, 'risk_assessment'));
  path.spare = newPath(id.org, 'jpg');
  await upload(id.boss, path.spare);
});

test('a plain member cannot upload a file, save a document, delete an unchecked document or delete a spare file', async () => {
  await assert.rejects(upload(id.member, newPath(id.org)), refused('42501', NOT_AN_ADMIN));
  await assert.rejects(addDocument(id.member, id.org, 'other', path.spare), refused('42501', NOT_AN_ADMIN));
  assert.equal(await count(id.member, 'delete from public.documents where id = $1', [id.risk]), 0);
  assert.equal(await removeFile(id.member, path.spare), 0);

  assert.equal(await filesIn(id.org), 3);
  assert.equal((await ownerRows('select 1 from public.documents where organisation_id = $1', [id.org])).length, 2);
});

test('a plain member still reads the documents and the files', async () => {
  const seen = await rows(id.member, 'select id from public.documents where organisation_id = $1 order by created_at', [id.org]);
  assert.deepEqual(seen.map((d) => d.id), [id.insurance, id.risk]);
  assert.deepEqual(await visibleFiles(id.member), [path.insurance, path.risk, path.spare].sort());
});

test('nobody outside the organisation adds or removes its documents, T-Placement admins included', async () => {
  for (const [who, user] of Object.entries({
    'another employer': id.rival, 'a student': id.student, 'college staff': id.staff, 'a T-Placement admin': id.admin,
  })) {
    await assert.rejects(upload(user, newPath(id.org)), refused('42501', NOT_AN_ADMIN), `${who} uploaded`);
    await assert.rejects(addDocument(user, id.org, 'other', path.spare), refused('42501', NOT_AN_ADMIN), `${who} saved a document`);
    assert.equal(await count(user, 'delete from public.documents where id = $1', [id.risk]), 0, `${who} deleted a document`);
    assert.equal(await removeFile(user, path.spare), 0, `${who} deleted a file`);
  }
  await assert.rejects(upload(null, newPath(id.org)), /row-level security/);
  await assert.rejects(addDocument(null, id.org, 'other', path.spare), /permission denied/);
});

test('an admin who has just been made a plain member loses all four straight away, and gets them back as an admin', async () => {
  await rpc(id.boss, 'set_membership_role', { p_organisation_id: id.org, p_user_id: id.deputy, p_role: 'member' });

  await assert.rejects(upload(id.deputy, newPath(id.org)), refused('42501', NOT_AN_ADMIN));
  await assert.rejects(addDocument(id.deputy, id.org, 'other', path.spare), refused('42501', NOT_AN_ADMIN));
  assert.equal(await count(id.deputy, 'delete from public.documents where id = $1', [id.risk]), 0);
  assert.equal(await removeFile(id.deputy, path.spare), 0);
  assert.deepEqual(await visibleFiles(id.deputy), [path.insurance, path.risk, path.spare].sort());

  await rpc(id.boss, 'set_membership_role', { p_organisation_id: id.org, p_user_id: id.deputy, p_role: 'admin' });
  const doc = await uploadDocument(id.deputy, id.org, 'other');
  assert.equal(await count(id.deputy, 'delete from public.documents where id = $1', [doc.id]), 1);
  assert.equal(await removeFile(id.deputy, doc.path), 1);
});

test('someone who cannot add documents gets one answer whether or not the file exists', async () => {
  // The rival names the organisation and a path in its folder: a file that is there, and one that is not.
  const answers = [];
  for (const target of [path.spare, newPath(id.org)]) {
    const error = await addDocument(id.rival, id.org, 'other', target).then(() => null, (e) => e);
    answers.push([error?.code, error?.message]);
  }
  assert.deepEqual(answers[0], answers[1]);
  assert.match(answers[0][1], NOT_AN_ADMIN);
});

// ---------------------------------------------------------------------------
// What holds when Storage really writes the file
// ---------------------------------------------------------------------------

test('a file is written once: nothing can replace, move or rename it, not even Storage itself', async () => {
  const before = await fileVersion(path.spare);
  const replaced = /A file that has been uploaded cannot be replaced, moved or renamed/;

  // An upload over a file that exists (how a signed upload URL made earlier is used).
  await assert.rejects(storeFile(id.boss, path.spare), refused('42501', replaced));
  // A trusted role with no uploader named fares no better.
  await assert.rejects(storeFile(null, path.spare), refused('42501', replaced));
  for (const change of [
    'version = gen_random_uuid()::text',
    `name = '${newPath(id.org)}'`,
    `name = '${newPath(id.rivalOrg)}'`,
  ]) {
    await assert.rejects(
      ownerRows(`update storage.objects set ${change} where bucket_id = $1 and name = $2`, [BUCKET, path.spare]),
      refused('42501', replaced), change);
  }
  assert.equal(await fileVersion(path.spare), before);

  // Housekeeping that leaves the file alone is not in the way.
  await ownerRows('update storage.objects set last_accessed_at = now() where bucket_id = $1 and name = $2', [BUCKET, path.spare]);
});

test('the file under a checked document cannot be swapped through an upload link made before it existed', async () => {
  // The boss prepares: a path with no file yet (a signed upload URL for it would pass every
  // check today). Then the genuine certificate goes there and T-Placement checks it.
  const target = newPath(id.org);
  await upload(id.boss, target);
  const doc = await addDocument(id.boss, id.org, 'insurance', target, daysFromToday(300));
  await rpc(id.admin, 'admin_check_document', { p_document_id: doc });
  const checkedVersion = await fileVersion(target);

  // The old link is used now: Storage writes with its own role, naming the boss as uploader.
  await assert.rejects(storeFile(id.boss, target), refused('42501', /cannot be replaced/));
  assert.equal(await fileVersion(target), checkedVersion);
  const [row] = await ownerRows('select checked_at is not null as checked from public.documents where id = $1', [doc]);
  assert.equal(row.checked, true);
});

test('a file that arrives through an old upload link is refused once its uploader is no longer an admin of the organisation', async () => {
  // While they are an admin, the write goes through.
  await storeFile(id.deputy, newPath(id.org));

  // Made a plain member: refused, although the link was made while they were an admin.
  await rpc(id.boss, 'set_membership_role', { p_organisation_id: id.org, p_user_id: id.deputy, p_role: 'member' });
  await assert.rejects(storeFile(id.deputy, newPath(id.org)), refused('42501', NOT_AN_ADMIN));

  // Removed from the organisation altogether: refused.
  assert.equal(await count(id.boss, 'delete from public.memberships where user_id = $1 and organisation_id = $2', [id.deputy, id.org]), 1);
  await assert.rejects(storeFile(id.deputy, newPath(id.org)), refused('42501', NOT_AN_ADMIN));

  // An admin of another organisation, a file with a made-up name, an uploader that is no user.
  await assert.rejects(storeFile(id.rival, newPath(id.org)), refused('42501', NOT_AN_ADMIN));
  await assert.rejects(storeFile(id.boss, `${id.org}/notes.pdf`), refused('42501', /not a name a document file can have/));
  await assert.rejects(storeFile(randomUUID(), newPath(id.org)), refused('42501', NOT_AN_ADMIN));
});

test('the folder limit holds when the file is written, however many uploads were let through earlier', async () => {
  const { user, org } = await makeEmployer('files-full@example.test', 'Files Full Ltd');
  await ownerRows(
    `insert into storage.objects (bucket_id, name)
     select $1, $2 || '/' || gen_random_uuid() || '.pdf' from generate_series(1, 198)`,
    [BUCKET, org]);

  // Two uploads were allowed to start while there was room for both; a third arrives too.
  await storeFile(user, newPath(org));
  await storeFile(user, newPath(org));
  await assert.rejects(storeFile(user, newPath(org)), refused('42501', /folder is full/));
  assert.equal(await filesIn(org), 200);

  // Other organisations are not affected, and deleting a file makes room again.
  await storeFile(id.rival, newPath(id.rivalOrg));
  const [gone] = await ownerRows("select name from storage.objects where bucket_id = $1 and name like $2 || '/%' limit 1", [BUCKET, org]);
  assert.equal(await removeFile(user, gone.name), 1);
  await storeFile(user, newPath(org));
  assert.equal(await filesIn(org), 200);
});

test('two files written at the same moment cannot both take the last place in a folder', async () => {
  const { user, org } = await makeEmployer('files-last-place@example.test', 'Files Last Place Ltd');
  await ownerRows(
    `insert into storage.objects (bucket_id, name)
     select $1, $2 || '/' || gen_random_uuid() || '.pdf' from generate_series(1, 199)`,
    [BUCKET, org]);

  const write = 'insert into storage.objects (bucket_id, name, owner, owner_id, version) values ($1, $2, $3::uuid, ($3::uuid)::text, gen_random_uuid()::text)';
  const first = await pool.connect();
  const second = await pool.connect();
  try {
    await first.query('begin');
    await second.query('begin');
    await first.query(write, [BUCKET, newPath(org), user]);
    const waiting = second.query(write, [BUCKET, newPath(org), user]).then(() => ({}), (error) => ({ error }));
    await sleep(200);
    await first.query('commit');
    const outcome = await waiting;
    await second.query(outcome.error ? 'rollback' : 'commit');
    assert.match(outcome.error?.message ?? 'the second file was written too', /folder is full/);
  } finally {
    first.release();
    second.release();
  }
  assert.equal(await filesIn(org), 200);
});

test('a trusted role that names no uploader can still put a file in place', async () => {
  const target = newPath(id.org);
  await storeFile(null, target);
  assert.ok((await visibleFiles(id.boss)).includes(target));
});

test('other buckets are left alone', async () => {
  await ownerRows("insert into storage.buckets (id, name) values ('files-other-bucket', 'files-other-bucket')");
  const [made] = await ownerRows(
    "insert into storage.objects (bucket_id, name, owner, version) values ('files-other-bucket', 'a.txt', $1, 'v1') returning id", [id.member]);
  await ownerRows("update storage.objects set version = 'v2', name = 'b.txt' where id = $1", [made.id]);
  // But nothing moves into the documents bucket from another one.
  await assert.rejects(
    ownerRows('update storage.objects set bucket_id = $2, name = $3 where id = $1', [made.id, BUCKET, newPath(id.org)]),
    refused('42501', /cannot be replaced, moved or renamed/));
});

// ---------------------------------------------------------------------------
// The row and the file stay in step
// ---------------------------------------------------------------------------

test('saving a document waits for a delete of its file that is under way, and is then refused', async () => {
  const target = newPath(id.org);
  await upload(id.boss, target);

  const deleting = await open(id.boss);
  await deleting.q('delete from storage.objects where bucket_id = $1 and name = $2', [BUCKET, target]);
  const saving = addDocument(id.boss, id.org, 'other', target).then((doc) => ({ doc }), (error) => ({ error }));
  await sleep(200);
  await deleting.commit();
  const outcome = await saving;

  assert.match(outcome.error?.message ?? 'the document was saved with no file', /Upload the file before saving the document/);
  assert.equal((await ownerRows('select 1 from public.documents where storage_path = $1', [target])).length, 0);
});

test('a file cannot be deleted while a document for it is being saved', async () => {
  const target = newPath(id.org);
  await upload(id.boss, target);

  const saving = await open(id.boss);
  await saving.q(
    "insert into public.documents (organisation_id, kind, storage_path, file_name) values ($1, 'other', $2, 'x.pdf')",
    [id.org, target]);
  // Storage locks the file's row before it tests whether the user may delete it.
  const deleting = asOwner(async (q) => {
    await q('begin');
    await q('select 1 from storage.objects where bucket_id = $1 and name = $2 for update', [BUCKET, target]);
    const [{ in_use: inUse }] = (await q('select private.document_path_in_use($1) as in_use', [target])).rows;
    await q('commit');
    return inUse;
  });
  await sleep(200);
  await saving.commit();
  assert.equal(await deleting, true, 'the delete was tested before the document was saved');
  assert.equal(await removeFile(id.boss, target), 0);
});
