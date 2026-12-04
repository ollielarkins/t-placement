-- T-Placement verifies exactly the details it was shown, and a check on a document does not
-- outlive the identity it was made for.
--
-- What was wrong:
--   * An admin read an employer's page and pressed Verify. Whatever the employer had changed
--     between those two moments (the address, the safeguarding lead, a number) was verified
--     unseen.
--   * While an organisation was pending or rejected its admin could change its name and its
--     Companies House or charity number, and the documents T-Placement had checked for the
--     old identity still counted. A rejected employer could rename itself, resubmit and be
--     verified with no document looked at again.
--   * Insurance could be checked with an expiry date thousands of years away.
--
-- Now:
--   * employers carry an updated_at like organisations do. admin_verify_employer takes the
--     two versions the admin's page read and refuses if either row has changed since. It is
--     the only way to mark an employer verified; admin_set_organisation_status keeps
--     everything else it did.
--   * when a member changes the organisation's name or the employer's numbers (only possible
--     while pending or rejected), every check on its documents is cleared, so T-Placement
--     looks at them again for the new identity.
--   * insurance is not accepted with an expiry date more than 5 years away.
--
-- Lock order here: organisation, then employer, then documents. The employer trigger no
-- longer locks the organisation's row (it took a share lock to wait for a verification under
-- way; admin_verify_employer now locks the employer's own row, which makes the employer's
-- change wait instead, with no risk of the two waiting for each other).

-- ---------------------------------------------------------------------------
-- A version for the employer's own details
-- ---------------------------------------------------------------------------

-- Users cannot write it: updates are granted column by column and this one is not granted.
alter table public.employers add column updated_at timestamptz not null default now();

create trigger touch_updated_at before update on public.employers
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Changing an organisation's status
-- ---------------------------------------------------------------------------

-- What every status change does, whoever decided it: the new status and note, who verified
-- and when, live listings paused when the organisation is rejected or suspended, and the
-- organisation's members told. The callers check who is asking and whether the change is
-- allowed, and hold the lock on the organisation's row.
create function private.set_organisation_status(
  org uuid,
  new_status public.verification_status,
  note text,
  decided_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organisations set
    status = new_status,
    status_note = note,
    verified_at = case when new_status = 'verified' then now() else verified_at end,
    verified_by = case when new_status = 'verified' then decided_by else verified_by end
  where id = org;

  -- A suspended or rejected employer's listings stop being visible straight away.
  if new_status in ('rejected', 'suspended') then
    update public.listings set status = 'paused' where employer_id = org and status = 'live';
  end if;

  perform private.notify_org(org, 'organisation_' || new_status::text,
    jsonb_build_object('organisation_id', org));
end;
$$;

-- Rejecting, suspending, putting back to pending, and verifying colleges and DfE: as before.
-- An employer is no longer verified here, because this function is not told which details
-- the admin was looking at: admin_verify_employer is. A reason made only of spaces or
-- invisible characters is refused.
create or replace function public.admin_set_organisation_status(
  p_organisation_id uuid,
  p_status public.verification_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  org public.organisations;
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status in ('rejected', 'suspended') and private.is_blank(p_note) then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  select * into org from public.organisations o where o.id = p_organisation_id for no key update;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;
  if p_status = 'verified' and org.type = 'employer' then
    raise exception 'Verify an employer from its page, after checking its details.' using errcode = 'P0001';
  end if;

  perform private.set_organisation_status(org.id, p_status, p_note, uid);
end;
$$;

-- A T-Placement admin verifies an employer whose details they have just read. The two
-- versions are the updated_at of the organisation row and of the employer row, exactly as
-- the admin's page read them. Both rows are locked, organisation first, and the employer is
-- verified only if neither has changed since. An employer's own edit at the same moment
-- either lands first (and this refuses) or waits for this to finish and then meets the
-- rule that a checked organisation's identity is fixed.
--
-- The requirements are the ones admin_set_organisation_status used to apply: a safeguarding
-- lead with a name and an email address, a checked insurance document that has not expired
-- and a checked risk assessment. The message lists what is missing.
create function public.admin_verify_employer(
  p_organisation_id uuid,
  p_organisation_version timestamptz,
  p_employer_version timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  org public.organisations;
  employer public.employers;
  missing text[] := '{}';
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;

  select * into org from public.organisations o where o.id = p_organisation_id for no key update;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;
  if org.type <> 'employer' then
    raise exception 'This organisation is not an employer.' using errcode = 'P0001';
  end if;
  select * into employer from public.employers e where e.organisation_id = org.id for no key update;

  if employer.organisation_id is null
     or p_organisation_version is null or p_employer_version is null
     or org.updated_at <> p_organisation_version
     or employer.updated_at <> p_employer_version then
    raise exception 'These details changed after you opened this page. Check them again.' using errcode = 'P0001';
  end if;

  if private.is_blank(employer.safeguarding_lead_name)
     or not private.is_valid_email(lower(trim(employer.safeguarding_lead_email::text))) then
    missing := array_append(missing, 'a safeguarding lead name and email address');
  end if;
  if not exists (
    select 1 from public.documents d
    where d.organisation_id = org.id and d.kind = 'insurance'
      and d.checked_at is not null and d.expires_on >= current_date
  ) then
    missing := array_append(missing, 'a checked insurance document that has not expired');
  end if;
  if not exists (
    select 1 from public.documents d
    where d.organisation_id = org.id and d.kind = 'risk_assessment' and d.checked_at is not null
  ) then
    missing := array_append(missing, 'a checked risk assessment');
  end if;
  if cardinality(missing) > 0 then
    raise exception 'This employer cannot be verified yet. It still needs: %.', array_to_string(missing, '; ')
      using errcode = 'P0001';
  end if;

  perform private.set_organisation_status(org.id, 'verified', null, uid);
end;
$$;

revoke all on function private.set_organisation_status(uuid, public.verification_status, text, uuid)
  from public, anon, authenticated;
revoke all on function public.admin_verify_employer(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_verify_employer(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The employer's numbers and safeguarding lead
-- ---------------------------------------------------------------------------

-- The rules are as before: once the organisation is verified or suspended its members cannot
-- change the numbers, and a verified employer must keep a safeguarding lead with a name and
-- an email address. Two changes:
--   * the organisation's row is read without locking it (see the lock order at the top);
--   * a name made only of spaces or invisible characters counts as no name.
create or replace function private.check_employer_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  numbers_changed boolean := new.companies_house_number is distinct from old.companies_house_number
    or new.charity_number is distinct from old.charity_number;
  lead_changed boolean := new.safeguarding_lead_name is distinct from old.safeguarding_lead_name
    or new.safeguarding_lead_email::text is distinct from old.safeguarding_lead_email::text;
  org_status public.verification_status;
begin
  if not (numbers_changed or lead_changed) or (select auth.uid()) is null or private.is_admin() then
    return new;
  end if;

  select o.status into org_status from public.organisations o where o.id = new.organisation_id;

  if numbers_changed and org_status in ('verified', 'suspended') then
    raise exception 'Your Companies House and charity numbers cannot be changed once your organisation has been checked. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  if lead_changed and org_status = 'verified' and (
    private.is_blank(new.safeguarding_lead_name)
    or not private.is_valid_email(lower(trim(new.safeguarding_lead_email::text)))
  ) then
    raise exception 'A verified employer needs a safeguarding lead with a name and an email address.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- A new identity needs its documents checked again
-- ---------------------------------------------------------------------------

-- Runs after a member has changed the organisation's name or the employer's Companies House
-- or charity number. (Members can only do that while the organisation is pending or
-- rejected; T-Placement admins and trusted database roles answer for their own changes.)
-- T-Placement checked the documents against the old identity, so every check is cleared and
-- the dates copied onto the employer record go with them. The employer's row is touched
-- before the documents, to keep the lock order.
create function private.uncheck_documents_after_identity_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  if (select auth.uid()) is null or private.is_admin() then
    return null;
  end if;
  if tg_table_name = 'organisations' then
    org := new.id;
  else
    org := new.organisation_id;
  end if;

  update public.employers e
  set insurance_expires_on = null, risk_assessment_on = null
  where e.organisation_id = org
    and (e.insurance_expires_on is not null or e.risk_assessment_on is not null);

  update public.documents d
  set checked_at = null, checked_by = null
  where d.organisation_id = org and d.checked_at is not null;
  return null;
end;
$$;

create trigger uncheck_documents_on_rename after update of name on public.organisations
  for each row
  when (new.name is distinct from old.name)
  execute function private.uncheck_documents_after_identity_change();

create trigger uncheck_documents_on_new_numbers
  after update of companies_house_number, charity_number on public.employers
  for each row
  when (new.companies_house_number is distinct from old.companies_house_number
        or new.charity_number is distinct from old.charity_number)
  execute function private.uncheck_documents_after_identity_change();

revoke all on function private.uncheck_documents_after_identity_change() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Checking a document
-- ---------------------------------------------------------------------------

-- As before, with two changes:
--   * the employer's row is locked before the document's, to keep the lock order (this
--     function writes the insurance and risk assessment dates onto it);
--   * insurance is not accepted with an expiry date more than 5 years away (a mistyped year,
--     or "infinity", would otherwise keep an employer active for good).
create or replace function public.admin_check_document(p_document_id uuid, p_expires_on date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  doc public.documents;
  doc_org uuid;
  expiry date;
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;

  select d.organisation_id into doc_org from public.documents d where d.id = p_document_id;
  if not found then
    raise exception 'Document not found.' using errcode = 'P0001';
  end if;
  perform 1 from public.employers e where e.organisation_id = doc_org for no key update;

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
  if doc.kind = 'insurance' and expiry > (current_date + interval '5 years')::date then
    raise exception 'That expiry date is more than 5 years away. Check the certificate.' using errcode = 'P0001';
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
