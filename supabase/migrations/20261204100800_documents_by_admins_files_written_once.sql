-- An organisation's documents are added and removed by its admins only, and the rules about
-- its files hold at the moment a file is really written.
--
-- What was wrong:
--   * Any member could upload, save and delete an organisation's documents. The product
--     rule is that its admins look after them; plain members read them.
--   * The policies on the bucket are only tested when Storage asks "may this user upload?".
--     For a signed upload URL that question is asked when the URL is made. The file can
--     arrive up to two hours later, and Storage then writes it with its own trusted role,
--     replacing a file of the same name, with no question asked. So a URL made for an empty
--     path could later
--       - replace the file under a document T-Placement had already checked (the document
--         still said "checked"),
--       - put files into a folder that was already full (206 URLs made while it was empty),
--       - put files into the folder after its maker had been removed from the organisation,
--     and it worked for anyone holding the URL, signed in or not.
--   * Saving a document looked for its file without waiting for a delete of that file
--     already under way, so a document could be left pointing at nothing. And someone with
--     no right to add documents could tell from the answer whether a file existed.
--
-- Now:
--   * Uploading a file, saving a document, deleting an unchecked document and deleting a
--     spare file need an admin of the organisation. Reading is as before: its members and
--     T-Placement admins.
--   * Two triggers on storage.objects run on every write to this bucket, whoever makes it
--     (Storage's own role included):
--       - a file is written once. Nothing replaces, moves or renames it, so the file under
--         a document is the file that was uploaded and, later, checked;
--       - when a file arrives with an uploader named, that person must be an admin of the
--         folder's organisation at that moment and the folder must have room. Writes into
--         one folder take turns, so the limit of 200 files is exact.
--     A write that names no uploader comes from a trusted role (the service key) and is
--     only held to "written once".
--   * Saving a document refuses someone who is not an admin of the organisation before it
--     looks at anything, and waits for a delete of the file that is under way.
--
-- Storage shows a refusal with code 42501 as "403 Access denied" with the message below, as
-- it does for a policy, so the app's handling of a refused upload is unchanged.

-- ---------------------------------------------------------------------------
-- Who can do what with the files
-- ---------------------------------------------------------------------------

drop policy "Members upload their organisation's documents" on storage.objects;
create policy "Organisation admins upload their organisation's documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'organisation-documents'
    and private.is_org_admin(private.document_path_org(name))
    and private.document_folder_has_room(private.document_path_org(name))
  );

-- A file can only go once no documents row points at it. Rows can only be deleted while
-- unchecked, so a checked document's file is safe.
drop policy "Members delete files no document points to" on storage.objects;
create policy "Organisation admins delete files no document points to" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'organisation-documents'
    and private.is_org_admin(private.document_path_org(name))
    and not private.document_path_in_use(name)
  );

-- ---------------------------------------------------------------------------
-- Who can add and remove the documents rows
-- ---------------------------------------------------------------------------

drop policy "Members upload documents" on public.documents;
create policy "Organisation admins add documents" on public.documents
  for insert to authenticated with check (private.is_org_admin(organisation_id));

drop policy "Members delete unchecked documents" on public.documents;
create policy "Organisation admins delete unchecked documents" on public.documents
  for delete to authenticated using (private.is_org_admin(organisation_id) and checked_at is null);

-- ---------------------------------------------------------------------------
-- When a file is really written
-- ---------------------------------------------------------------------------

-- Runs before every insert into the documents bucket and before every update that touches
-- it. It is security definer because Storage's own role, which makes the real write, cannot
-- read memberships.
create function private.check_document_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uploader uuid;
  org uuid;
begin
  if tg_op = 'UPDATE' then
    if (new.bucket_id, new.name, new.version) is distinct from (old.bucket_id, old.name, old.version) then
      raise exception 'A file that has been uploaded cannot be replaced, moved or renamed.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Storage records the uploader in owner (a uuid) and owner_id (text). Neither is set
  -- when a trusted role writes with the service key.
  if new.owner is null and new.owner_id is null then
    return new;
  end if;
  uploader := coalesce(
    new.owner,
    case when new.owner_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then new.owner_id::uuid end
  );

  org := private.document_path_org(new.name);
  if org is null then
    raise exception 'That is not a name a document file can have.' using errcode = '42501';
  end if;

  if uploader is null or not exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = uploader and m.role = 'admin'
  ) then
    raise exception 'Only an organisation''s admins can add its documents.' using errcode = '42501';
  end if;

  -- One write at a time per folder from here to the end of the transaction, so two files
  -- arriving together cannot both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('organisation-documents/' || org::text, 0));
  if not private.document_folder_has_room(org) then
    raise exception 'This organisation''s folder is full. Delete files you no longer need, then try again.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.check_document_file() from public, anon, authenticated;

create trigger check_document_file_on_insert before insert on storage.objects
  for each row when (new.bucket_id = 'organisation-documents')
  execute function private.check_document_file();
create trigger check_document_file_on_update before update on storage.objects
  for each row when (old.bucket_id = 'organisation-documents' or new.bucket_id = 'organisation-documents')
  execute function private.check_document_file();

-- ---------------------------------------------------------------------------
-- Keeping documents rows and files in step
-- ---------------------------------------------------------------------------

-- The file has to be uploaded before the row is saved. Changes from before:
--   * a signed-in user who is not an admin of the organisation is refused first, with the
--     same answer whether or not the file exists;
--   * the look at the file takes a share lock on its row. A delete of the file that is
--     already under way finishes first, and the row is then refused; a delete that starts
--     afterwards waits for this row and then finds the file in use.
create or replace function private.check_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not private.is_org_admin(new.organisation_id) then
    raise exception 'Only an organisation''s admins can add its documents.' using errcode = '42501';
  end if;
  if private.document_path_org(new.storage_path) is distinct from new.organisation_id then
    raise exception 'That file does not belong to this organisation.' using errcode = '42501';
  end if;
  perform 1 from storage.objects o
  where o.bucket_id = 'organisation-documents' and o.name = new.storage_path
  for share;
  if not found then
    raise exception 'Upload the file before saving the document.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
