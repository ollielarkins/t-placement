-- One answer for someone outside an organisation (the last part of #37).
--
-- resubmit_organisation looked the organisation up before it checked who was asking, so
-- anyone signed in could tell a real organisation id ("Only organisation admins can do
-- that.") from a made-up one ("Organisation not found."), including an organisation that
-- is pending or rejected and so hidden from them. Now anyone who is not in the organisation
-- is told "Organisation not found." whether it exists or not, before any other answer.
-- Someone in it who is not one of its admins is still told why not, and so is a T-Placement
-- admin, who can read every organisation anyway.
--
-- Every other function that takes an id, and every table a signed-in user may write to,
-- already gives one answer: tests/db/one-answer.test.mjs checks them all.

create or replace function public.resubmit_organisation(p_organisation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status public.verification_status;
begin
  perform private.require_user();
  if not (private.is_member(p_organisation_id) or private.is_admin())
     or not exists (select 1 from public.organisations o where o.id = p_organisation_id) then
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

-- create or replace keeps the grants; restated so this file reads on its own.
revoke all on function public.resubmit_organisation(uuid) from public, anon;
grant execute on function public.resubmit_organisation(uuid) to authenticated, service_role;
