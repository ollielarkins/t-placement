-- Employer verification: what "verified" requires, what is fixed once an organisation has
-- been checked, and how a rejected organisation asks to be looked at again.

-- ---------------------------------------------------------------------------
-- Verified means verified
-- ---------------------------------------------------------------------------

-- Same as before, plus: an employer can only be marked verified when it has
--   * a safeguarding lead with a name and an email address,
--   * a checked insurance document that has not expired, and
--   * a checked risk assessment.
-- The message says which of these is missing. Colleges and DfE are not affected. The
-- organisation row is locked while this runs, so an employer cannot change the details
-- being judged in the same instant (see the identity lock below).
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
  employer public.employers;
  missing text[] := '{}';
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status in ('rejected', 'suspended') and coalesce(trim(p_note), '') = '' then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  select * into org from public.organisations o where o.id = p_organisation_id for no key update;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;

  if p_status = 'verified' and org.type = 'employer' then
    select * into employer from public.employers e where e.organisation_id = org.id;
    if coalesce(trim(employer.safeguarding_lead_name), '') = ''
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
  end if;

  update public.organisations set
    status = p_status,
    status_note = p_note,
    verified_at = case when p_status = 'verified' then now() else verified_at end,
    verified_by = case when p_status = 'verified' then uid else verified_by end
  where id = org.id;

  -- A suspended or rejected employer's listings stop being visible straight away.
  if p_status in ('rejected', 'suspended') then
    update public.listings set status = 'paused' where employer_id = org.id and status = 'live';
  end if;

  perform private.notify_org(org.id, 'organisation_' || p_status::text,
    jsonb_build_object('organisation_id', org.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Identity lock
-- ---------------------------------------------------------------------------
-- T-Placement verifies a named organisation with a Companies House or charity number. Once
-- it is verified (or suspended), its members can no longer change the name or those numbers:
-- otherwise a checked organisation could turn into a different one. T-Placement admins and
-- trusted database roles (no signed-in user) can still make the change for them.

create function private.check_organisation_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.name is distinct from old.name
     and old.status in ('verified', 'suspended')
     and (select auth.uid()) is not null
     and not private.is_admin() then
    raise exception 'Your organisation''s name cannot be changed once it has been checked. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_organisation_identity before update on public.organisations
  for each row execute function private.check_organisation_identity();

-- The same for the employer's numbers. A verified employer must also keep a safeguarding
-- lead: the name and email address can be changed to someone else's, but not emptied.
-- Reading the organisation's status takes a share lock on its row, so this waits for an
-- admin who is changing the status at the same moment and then sees the new status.
create function private.check_employer_identity()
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

  select o.status into org_status from public.organisations o where o.id = new.organisation_id for share;

  if numbers_changed and org_status in ('verified', 'suspended') then
    raise exception 'Your Companies House and charity numbers cannot be changed once your organisation has been checked. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  if lead_changed and org_status = 'verified' and (
    coalesce(trim(new.safeguarding_lead_name), '') = ''
    or not private.is_valid_email(lower(trim(new.safeguarding_lead_email::text)))
  ) then
    raise exception 'A verified employer needs a safeguarding lead with a name and an email address.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_employer_identity before update on public.employers
  for each row execute function private.check_employer_identity();

revoke all on function private.check_organisation_identity(), private.check_employer_identity()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Resubmitting
-- ---------------------------------------------------------------------------

-- An organisation admin has dealt with the reason for a rejection and asks T-Placement to
-- look again: the organisation goes back to pending and T-Placement admins are told. The
-- note keeps the last rejection reason until the next decision replaces it.
create function public.resubmit_organisation(p_organisation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status public.verification_status;
begin
  perform private.require_user();
  if not exists (select 1 from public.organisations o where o.id = p_organisation_id) then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;
  if not private.is_org_admin(p_organisation_id) then
    raise exception 'Only organisation admins can do that.' using errcode = '42501';
  end if;

  select o.status into current_status
  from public.organisations o where o.id = p_organisation_id for no key update;
  if current_status is distinct from 'rejected' then
    raise exception 'Only a rejected organisation can be sent for checking again.' using errcode = 'P0001';
  end if;

  update public.organisations set status = 'pending' where id = p_organisation_id;

  perform private.notify_admins('organisation_resubmitted',
    jsonb_build_object('organisation_id', p_organisation_id));
end;
$$;

revoke all on function public.resubmit_organisation(uuid) from public, anon;
grant execute on function public.resubmit_organisation(uuid) to authenticated, service_role;
