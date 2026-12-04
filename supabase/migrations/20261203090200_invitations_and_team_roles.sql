-- Invitations (preview, cancel, tighter sending) and team roles.

-- ---------------------------------------------------------------------------
-- Email addresses
-- ---------------------------------------------------------------------------

-- True when the text looks like one ordinary email address: something@domain.tld, lower
-- case, no spaces or control characters, at most 254 characters. Addresses typed by users
-- end up in emails we send, so anything odd is refused. Pass it trimmed and lower-cased.
create function private.is_valid_email(address text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select address is not null
    and char_length(address) <= 254
    and address ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]{1,64}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
$$;

revoke all on function private.is_valid_email(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------

-- From now on only the newest unaccepted invitation for an organisation and address works.
-- Apply that to anything already in the table, then let the database enforce it.
delete from public.invitations older
using public.invitations newer
where older.accepted_at is null
  and newer.accepted_at is null
  and newer.organisation_id = older.organisation_id
  and lower(newer.email::text) = lower(older.email::text)
  and (newer.created_at, newer.id) > (older.created_at, older.id);

create unique index invitations_one_open_per_address
  on public.invitations (organisation_id, lower(email::text))
  where accepted_at is null;

-- Same as before, plus:
--   * the address must look like an email address;
--   * someone already in the organisation cannot be invited to it again;
--   * a new invitation replaces any earlier unaccepted one for the same address, so only
--     the newest link works;
--   * an organisation can have at most 100 unaccepted invitations (expired ones count until
--     they are cancelled), so the table and our outgoing email cannot be flooded.
create or replace function public.invite_to_organisation(
  p_organisation_id uuid,
  p_email text,
  p_user_role public.user_role,
  p_membership_role public.membership_role default 'member'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  org_type public.organisation_type;
  -- spaces, tabs and line breaks around the address are dropped; any inside it are refused below
  address text := lower(regexp_replace(p_email, '^\s+|\s+$', '', 'g'));
  invitation uuid;
begin
  select o.type into org_type from public.organisations o where o.id = p_organisation_id;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;
  if not (private.is_org_admin(p_organisation_id) or private.is_admin()) then
    raise exception 'Only organisation admins can send invitations.' using errcode = '42501';
  end if;
  if org_type = 'dfe' and not private.is_admin() then
    raise exception 'Only T-Placement admins can invite DfE users.' using errcode = '42501';
  end if;
  if p_user_role is null then
    raise exception 'Choose a role for the person you are inviting.' using errcode = 'P0001';
  end if;
  if not (
    (org_type = 'college' and p_user_role in ('college', 'student'))
    or (org_type = 'employer' and p_user_role = 'employer')
    or (org_type = 'dfe' and p_user_role = 'dfe')
  ) then
    raise exception 'A % organisation cannot invite a %.', org_type, p_user_role using errcode = 'P0001';
  end if;
  if not private.is_valid_email(address) then
    raise exception 'Enter a valid email address.' using errcode = 'P0001';
  end if;

  -- One invitation at a time per organisation from here, so two sent at the same moment
  -- cannot both slip under the limit or leave two open links for one address.
  perform 1 from public.organisations o where o.id = p_organisation_id for no key update;

  if exists (
    select 1
    from public.memberships m
    join auth.users u on u.id = m.user_id
    where m.organisation_id = p_organisation_id and lower(u.email) = address
  ) then
    raise exception 'That person is already in your organisation.' using errcode = 'P0001';
  end if;

  delete from public.invitations i
  where i.organisation_id = p_organisation_id
    and lower(i.email::text) = address
    and i.accepted_at is null;

  if (
    select count(*) from public.invitations i
    where i.organisation_id = p_organisation_id and i.accepted_at is null
  ) >= 100 then
    raise exception 'You have 100 invitations waiting. Cancel some before sending more.' using errcode = 'P0001';
  end if;

  insert into public.invitations (email, organisation_id, user_role, membership_role, invited_by)
  values (
    address, p_organisation_id, p_user_role,
    case when p_user_role = 'student' then null else coalesce(p_membership_role, 'member') end,
    uid
  )
  returning id into invitation;

  return invitation;
end;
$$;

-- What someone holding an invitation link is being offered, so the app can show it before
-- they accept. One row while the invitation can still be accepted; no row when the token is
-- unknown, already used, cancelled or expired. It says whether the invitation was sent to
-- the caller's own sign-in address, but never shows the invited address itself.
create function public.invitation_preview(p_token uuid)
returns table (
  organisation_name text,
  organisation_type public.organisation_type,
  user_role public.user_role,
  membership_role public.membership_role,
  email_matches boolean,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.name,
    o.type,
    i.user_role,
    i.membership_role,
    coalesce(
      lower(i.email::text) = (select lower(u.email) from auth.users u where u.id = (select auth.uid())),
      false
    ),
    i.expires_at
  from public.invitations i
  join public.organisations o on o.id = i.organisation_id
  where i.token = p_token
    and i.accepted_at is null
    and i.expires_at >= now()
$$;

-- Organisation admins (or T-Placement admins) withdraw an invitation nobody has accepted.
-- The row is removed, so its link stops working and it no longer counts towards the limit.
-- The audit log keeps the record.
create function public.cancel_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.invitations;
begin
  perform private.require_user();
  select * into inv from public.invitations i where i.id = p_invitation_id for update;
  if not found then
    raise exception 'Invitation not found.' using errcode = 'P0001';
  end if;
  if not (private.is_org_admin(inv.organisation_id) or private.is_admin()) then
    raise exception 'Only organisation admins can cancel invitations.' using errcode = '42501';
  end if;
  if inv.accepted_at is not null then
    raise exception 'This invitation has already been accepted.' using errcode = 'P0001';
  end if;

  delete from public.invitations where id = inv.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Team roles
-- ---------------------------------------------------------------------------

-- An organisation always keeps an admin. Whenever a signed-in user removes an admin or
-- makes one a plain member, this takes the organisation's row lock (so two such changes are
-- handled one after the other, each seeing the other's result) and refuses the change if it
-- would leave no admin. Without it, two admins removing or demoting each other at the same
-- moment would both succeed. Trusted database roles (no signed-in user) are not held to
-- this, for example when an account is closed or the whole organisation is deleted.
create function private.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return null;
  end if;
  perform 1 from public.organisations o where o.id = old.organisation_id for no key update;
  if not found then
    return null; -- the organisation itself is being deleted
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.organisation_id = old.organisation_id and m.role = 'admin'
  ) then
    raise exception 'An organisation needs at least one admin.' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

revoke all on function private.keep_an_admin() from public, anon, authenticated;

create trigger keep_an_admin_on_delete after delete on public.memberships
  for each row when (old.role = 'admin')
  execute function private.keep_an_admin();
create trigger keep_an_admin_on_update after update on public.memberships
  for each row when (old.role = 'admin' and new.role is distinct from 'admin')
  execute function private.keep_an_admin();

-- An organisation admin makes a colleague an admin or a plain member. Nobody can change
-- their own role, so the last admin cannot step down and leave the organisation stuck.
create function public.set_membership_role(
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
  if not private.is_org_admin(p_organisation_id) then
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
  if not private.is_org_admin(p_organisation_id) then
    raise exception 'Only organisation admins can change roles.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function permissions: signed-in users only
-- ---------------------------------------------------------------------------

revoke all on function
  public.invitation_preview(uuid), public.cancel_invitation(uuid),
  public.set_membership_role(uuid, uuid, public.membership_role)
from public, anon;
grant execute on function
  public.invitation_preview(uuid), public.cancel_invitation(uuid),
  public.set_membership_role(uuid, uuid, public.membership_role)
to authenticated, service_role;
