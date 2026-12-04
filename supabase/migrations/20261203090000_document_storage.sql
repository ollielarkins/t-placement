-- Files for the documents table: one private Storage bucket, who can upload, read and delete
-- in it, how a documents row is tied to its file, and the admin step that marks a document
-- as checked.
--
-- A file lives at  <organisation id>/<random id>.<pdf|jpg|png>  in the bucket, and the same
-- text is stored in documents.storage_path. Users can call Storage directly with their own
-- token, so these policies (not the app) are the security boundary.

-- ---------------------------------------------------------------------------
-- The bucket
-- ---------------------------------------------------------------------------

-- Private, 10 MB per file, and only PDF, JPEG and PNG. Storage checks the size for real but
-- only checks the type the uploader *claims*, so whatever serves a file to a browser must
-- still treat it as untrusted.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'organisation-documents',
  'organisation-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Helpers for the policies
-- ---------------------------------------------------------------------------

-- The organisation a file belongs to, read from its path. Returns null (never an error) when
-- the path is not exactly <uuid>/<uuid>.<pdf|jpg|png>, so a badly named file is simply refused.
create function private.document_path_org(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$'
      then left(path, 36)::uuid
  end
$$;

-- True while a documents row points at this file.
create function private.document_path_in_use(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.documents d where d.storage_path = path)
$$;

-- An organisation's folder holds about 200 files (2 GB). Anyone can sign up and create an
-- organisation, so without a limit one account could fill the bucket. The count is taken
-- when an upload starts, so uploads started at the same moment can overshoot it by a few;
-- after that every upload is refused until files are deleted.
-- To change the limit, replace this function in a new migration.
create function private.document_folder_has_room(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) < 200
  from storage.objects o
  where o.bucket_id = 'organisation-documents'
    -- every name that starts with "<org>/" ("0" is the character after "/")
    and o.name collate "C" >= org::text || '/'
    and o.name collate "C" < org::text || '0'
$$;

revoke all on function
  private.document_path_org(text), private.document_path_in_use(text), private.document_folder_has_room(uuid)
from public, anon, authenticated;
-- Storage runs the policies below as the signed-in user, so they need execute.
grant execute on function
  private.document_path_org(text), private.document_path_in_use(text), private.document_folder_has_room(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Who can do what with the files
-- ---------------------------------------------------------------------------
-- No policy for anon, and no update policy at all: a file cannot be replaced, moved or renamed.
-- Membership is checked against the folder name, so a college or another employer cannot
-- reach an employer's files, and removing someone from the organisation cuts them off.

create policy "Members upload their organisation's documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'organisation-documents'
    and private.is_member(private.document_path_org(name))
    and private.document_folder_has_room(private.document_path_org(name))
  );

create policy "Members and admins read organisation documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'organisation-documents'
    and (private.is_member(private.document_path_org(name)) or private.is_admin())
  );

-- A file can only go once no documents row points at it. Rows can only be deleted while
-- unchecked ("Members delete unchecked documents"), so a checked document's file is safe.
create policy "Members delete files no document points to" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'organisation-documents'
    and private.is_member(private.document_path_org(name))
    and not private.document_path_in_use(name)
  );

-- ---------------------------------------------------------------------------
-- Keeping documents rows and files in step
-- ---------------------------------------------------------------------------

-- One row per file.
create unique index documents_storage_path_key on public.documents (storage_path);

-- A row can only name a file in its own organisation's folder.
alter table public.documents
  add constraint documents_storage_path_in_own_folder
  check (starts_with(storage_path, organisation_id::text || '/'));

-- The name shown next to the file is typed by the uploader, so keep it to a sensible length.
alter table public.documents
  add constraint documents_file_name_length
  check (char_length(file_name) between 1 and 255);

-- The file has to be uploaded before the row is saved.
create function private.check_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.document_path_org(new.storage_path) is distinct from new.organisation_id then
    raise exception 'That file does not belong to this organisation.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'organisation-documents' and o.name = new.storage_path
  ) then
    raise exception 'Upload the file before saving the document.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_document before insert or update of organisation_id, storage_path on public.documents
  for each row execute function private.check_document();

-- Deleting an organisation removes its documents rows, but SQL cannot delete files from
-- Storage. Without this, the files would stay in the bucket for good with nobody able to
-- delete them. So an organisation cannot be deleted while its folder still holds files:
-- whoever closes the account removes the files through the Storage API first.
create function private.check_organisation_has_no_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'organisation-documents'
      and o.name collate "C" >= old.id::text || '/'
      and o.name collate "C" < old.id::text || '0'
  ) then
    raise exception 'This organisation still has files in storage. Delete them through Storage first.'
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

create trigger check_organisation_has_no_files before delete on public.organisations
  for each row execute function private.check_organisation_has_no_files();

revoke all on function private.check_document(), private.check_organisation_has_no_files()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin check
-- ---------------------------------------------------------------------------

-- A T-Placement admin has looked at the document and accepts it. The admin can correct the
-- expiry date while checking. The file must still be there, so a checked document always
-- has a file (after this, neither the row nor the file can be deleted by the organisation).
-- Insurance needs an expiry date that has not passed; the employer record then shows the
-- latest expiry date of all its checked insurance documents. A checked risk assessment
-- stamps the employer record with today's date.
create function public.admin_check_document(p_document_id uuid, p_expires_on date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  doc public.documents;
  expiry date;
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;

  select * into doc from public.documents d where d.id = p_document_id for update;
  if not found then
    raise exception 'Document not found.' using errcode = 'P0001';
  end if;
  if doc.checked_at is not null then
    raise exception 'This document has already been checked.' using errcode = 'P0001';
  end if;
  -- The share lock makes this wait for a delete of the file that is already under way, and
  -- then see that the file has gone.
  perform 1 from storage.objects o
  where o.bucket_id = 'organisation-documents' and o.name = doc.storage_path
  for share;
  if not found then
    raise exception 'The file for this document is missing. Ask the organisation to upload it again.'
      using errcode = 'P0001';
  end if;

  expiry := coalesce(p_expires_on, doc.expires_on);
  if doc.kind = 'insurance' and (expiry is null or expiry < current_date) then
    raise exception 'Insurance needs an expiry date that has not passed.' using errcode = 'P0001';
  end if;

  update public.documents
  set checked_by = uid, checked_at = now(), expires_on = expiry
  where id = doc.id;

  if doc.kind = 'insurance' then
    update public.employers e
    set insurance_expires_on = (
      select max(d.expires_on) from public.documents d
      where d.organisation_id = doc.organisation_id and d.kind = 'insurance' and d.checked_at is not null
    )
    where e.organisation_id = doc.organisation_id;
  elsif doc.kind = 'risk_assessment' then
    update public.employers set risk_assessment_on = current_date where organisation_id = doc.organisation_id;
  end if;

  perform private.notify_org(doc.organisation_id, 'document_checked',
    jsonb_build_object('document_id', doc.id, 'kind', doc.kind));
end;
$$;

revoke all on function public.admin_check_document(uuid, date) from public, anon;
grant execute on function public.admin_check_document(uuid, date) to authenticated, service_role;
