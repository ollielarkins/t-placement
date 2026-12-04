-- Nobody is kept in an organisation (re-check new problems new-01 and new-03, low).
--
-- new-01: once an organisation's only admin was deleted (through Auth, allowed since
-- 20261204102000), its other members could not leave: private.keep_an_admin refused any
-- removal from an organisation with no admin, even of a plain member, whose leaving changes
-- nothing about who runs it. Nobody inside could invite or change roles, and T-Placement could
-- neither make one of them an admin (set_membership_role was for the organisation's own admins)
-- nor invite their address ("That person is already in your organisation."). Only a new person
-- invited by T-Placement got them out.
-- new-03: a verified employer's admin invited a student's address as an admin, the student
-- accepted, and the admin left. The student, the only admin and the only member, could not
-- leave ("An organisation needs at least one admin."), could not set up as a student and could
-- not step down; once T-Placement had suspended the organisation they could not invite anyone
-- to hand over to either.
--
-- Now:
--   * "An organisation needs at least one admin" is a rule about admins. It is checked when an
--     admin leaves, is removed or steps down, and only while someone else is still in the
--     organisation. A plain member can always leave. The only admin can leave when nobody else
--     is left; while others are, they make one of them an admin first (set_membership_role,
--     which works while the organisation is suspended too).
--   * T-Placement admins can change anyone's role in any organisation
--     (public.set_membership_role, same signature), so an organisation with no admin can have
--     one of its own members made its admin. They are held to the rule above like anyone else.
--   * When an organisation is left without an admin, by someone leaving or by an account being
--     deleted, T-Placement's admins are told (notification organisation_without_admin, payload
--     {organisation_id}): its listings, applications and placements have nobody to answer for
--     them until T-Placement makes a member an admin, invites one, or suspends it.

-- ---------------------------------------------------------------------------
-- The rule about admins
-- ---------------------------------------------------------------------------

-- As in 20261204100410, with the "needs an admin" check only for an admin's row and only
-- while the organisation has members, and T-Placement admins among those who may change roles.
create or replace function private.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    return null;
  end if;
  perform 1 from public.organisations o where o.id = old.organisation_id for no key update;
  if not found then
    return null; -- the organisation itself is being deleted
  end if;
  if old.role = 'admin'
     and not exists (
       select 1 from public.memberships m
       where m.organisation_id = old.organisation_id and m.role = 'admin'
     )
     and exists (
       select 1 from public.memberships m where m.organisation_id = old.organisation_id
     ) then
    raise exception 'An organisation needs at least one admin.' using errcode = 'P0001';
  end if;
  if not (tg_op = 'DELETE' and old.user_id = uid)
     and not private.is_admin()
     and not exists (
       select 1 from public.memberships m
       where m.organisation_id = old.organisation_id and m.user_id = uid and m.role = 'admin'
     ) then
    if tg_op = 'DELETE' then
      raise exception 'Only organisation admins can remove members.' using errcode = '42501';
    end if;
    raise exception 'Only organisation admins can change roles.' using errcode = '42501';
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- T-Placement can change roles
-- ---------------------------------------------------------------------------

-- As in 20261203090200, for T-Placement admins as well as the organisation's own admins.
create or replace function public.set_membership_role(
  p_organisation_id uuid,
  p_user_id uuid,
  p_role public.membership_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
begin
  if not (private.is_admin() or private.is_org_admin(p_organisation_id)) then
    raise exception 'Only organisation admins can change roles.' using errcode = '42501';
  end if;
  if p_user_id = uid then
    raise exception 'You cannot change your own role.' using errcode = 'P0001';
  end if;
  if p_role is null then
    raise exception 'Choose a role.' using errcode = 'P0001';
  end if;

  update public.memberships
  set role = p_role
  where organisation_id = p_organisation_id and user_id = p_user_id;
  if not found then
    raise exception 'That person is not in your organisation.' using errcode = 'P0001';
  end if;

  -- If another admin demoted or removed the caller a moment ago, their change went first:
  -- the caller is no longer an admin and this change is undone.
  if not (private.is_admin() or private.is_org_admin(p_organisation_id)) then
    raise exception 'Only organisation admins can change roles.' using errcode = '42501';
  end if;
end;
$$;

comment on function public.set_membership_role(uuid, uuid, public.membership_role) is
  'An organisation''s admin, or a T-Placement admin, makes a member an admin or a plain member. Nobody changes their own role, and an organisation with members keeps at least one admin.';

revoke all on function public.set_membership_role(uuid, uuid, public.membership_role) from public, anon;
grant execute on function public.set_membership_role(uuid, uuid, public.membership_role) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- T-Placement is told when an organisation has no admin
-- ---------------------------------------------------------------------------

-- Runs after a membership goes. It takes the organisation's row lock, as keep_an_admin does,
-- so that two people leaving at the same moment are looked at one after the other and the
-- second sees the first gone.
create function private.tell_tplacement_of_organisation_without_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.organisations o where o.id = old.organisation_id for no key update;
  if not found then
    return null; -- the organisation itself is being deleted
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.organisation_id = old.organisation_id and m.role = 'admin'
  ) then
    perform private.notify_admins('organisation_without_admin',
      pg_catalog.jsonb_build_object('organisation_id', old.organisation_id));
  end if;
  return null;
end;
$$;

revoke all on function private.tell_tplacement_of_organisation_without_admin() from public, anon, authenticated;

create trigger tell_tplacement_of_organisation_without_admin after delete on public.memberships
  for each row execute function private.tell_tplacement_of_organisation_without_admin();
