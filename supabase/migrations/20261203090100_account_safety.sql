-- Account safety: a password chosen before an email address was proved is thrown away when
-- the address is proved, and a user belongs to at most one organisation.

-- ---------------------------------------------------------------------------
-- Passwords set before the address was proved
-- ---------------------------------------------------------------------------
-- The hole (tested against Supabase Auth): anyone can call the sign-up endpoint directly with
-- someone else's email address and a password of their own. The account sits there
-- unconfirmed. When the real owner later signs up and clicks the link in the confirmation
-- email, Auth confirms that same account and keeps the password already on it, so the
-- attacker can sign in to the owner's account.
--
-- The fix: at the moment an account's address is first proved (email_confirmed_at goes from
-- null to not null) the password is cleared. Nobody can sign in with a password that was
-- chosen before the address was proved. The app asks the user to choose a password straight
-- after they confirm, and never collects one before that.
--
-- Users created already confirmed are not affected. Auth writes those as an insert followed
-- by updates in one transaction (an admin creating a confirmed user, or sign-up on a
-- development stack with confirmations switched off), so "created already confirmed" means
-- "confirmed in the transaction that created the user". A real confirmation always comes
-- later, in a transaction of its own. An admin who confirms an existing unconfirmed user
-- clears its password too, unless the same request sets a new one (Auth confirms first and
-- sets the password second).
--
-- The same goes for a phone number, should phone sign-in ever be switched on: the first
-- proof of either address clears a password set before it. Adding a second address to an
-- account that already has a proven one changes nothing.
--
-- Only Auth and trusted database roles can write to auth.users, so nobody can use the
-- transaction marker below to keep a password they should lose.

-- Remembers which users were created in the current transaction. The setting is local to
-- the transaction, so it is gone the moment the transaction ends. Past 100 users in one
-- transaction (a bulk import) it stops remembering, which only means those passwords are
-- cleared if the same transaction also confirms them.
create function private.remember_new_auth_user()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  remembered text := coalesce(current_setting('tplacement.new_auth_users', true), '');
begin
  if char_length(remembered) < 3700 then
    perform set_config('tplacement.new_auth_users', remembered || new.id::text || ' ', true);
  end if;
  return null;
end;
$$;

create function private.clear_unproven_password()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.email_confirmed_at is null and old.phone_confirmed_at is null
     and (new.email_confirmed_at is not null or new.phone_confirmed_at is not null)
     and position(old.id::text in coalesce(current_setting('tplacement.new_auth_users', true), '')) = 0
  then
    new.encrypted_password := null;
  end if;
  return new;
end;
$$;

revoke all on function private.remember_new_auth_user(), private.clear_unproven_password()
  from public, anon, authenticated;

create trigger remember_new_auth_user after insert on auth.users
  for each row execute function private.remember_new_auth_user();
create trigger clear_unproven_password before update on auth.users
  for each row execute function private.clear_unproven_password();

-- ---------------------------------------------------------------------------
-- One organisation per user
-- ---------------------------------------------------------------------------
-- Everything a member can see and do hangs off "your organisation", so a user belongs to at
-- most one at a time. Someone who is removed from an organisation can join another.

create unique index memberships_user_id_key on public.memberships (user_id);

-- Same as before, plus: refuses when the caller already belongs to an organisation. The
-- caller's profile is locked first, so two calls at the same moment are taken one at a time.
create or replace function public.create_employer_organisation(
  p_name text,
  p_postcode text,
  p_region public.region,
  p_address_line1 text default null,
  p_town text default null,
  p_website text default null,
  p_sector text default null,
  p_size_band text default null,
  p_companies_house_number text default null,
  p_charity_number text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  existing_role public.user_role;
  org uuid;
begin
  select p.role into existing_role from public.profiles p where p.id = uid for update;
  if existing_role is not null and existing_role <> 'employer' then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = uid) then
    raise exception 'You already belong to an organisation.' using errcode = 'P0001';
  end if;

  update public.profiles set role = 'employer' where id = uid;

  insert into public.organisations (type, name, address_line1, town, postcode, region, website, created_by)
  values ('employer', p_name, p_address_line1, p_town, p_postcode, p_region, p_website, uid)
  returning id into org;

  insert into public.memberships (user_id, organisation_id, role) values (uid, org, 'admin');

  insert into public.employers (organisation_id, sector, size_band, companies_house_number, charity_number)
  values (org, p_sector, p_size_band, p_companies_house_number, p_charity_number);

  perform private.notify_admins('employer_signed_up', jsonb_build_object('organisation_id', org));
  return org;
end;
$$;

-- Same as before, plus: refuses when the caller already belongs to a different organisation.
-- Accepting an invitation to the organisation you are already in still works, and never
-- lowers your role there (so an admin cannot demote themselves with an old invitation and
-- leave the organisation without an admin).
create or replace function public.accept_invitation(p_token uuid)
returns public.user_role
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  inv public.invitations;
  login_email text;
  existing_role public.user_role;
begin
  select * into inv from public.invitations i where i.token = p_token for update;
  if not found or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'This invitation is invalid or has expired.' using errcode = 'P0001';
  end if;

  select lower(u.email) into login_email from auth.users u where u.id = uid;
  if login_email is distinct from lower(inv.email::text) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;

  select p.role into existing_role from public.profiles p where p.id = uid for update;
  if existing_role is not null and existing_role <> inv.user_role then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
  end if;
  if inv.user_role <> 'student' and exists (
    select 1 from public.memberships m
    where m.user_id = uid and m.organisation_id <> inv.organisation_id
  ) then
    raise exception 'You already belong to another organisation.' using errcode = 'P0001';
  end if;

  update public.profiles set role = inv.user_role where id = uid;

  if inv.user_role = 'student' then
    insert into public.students (profile_id, college_id, college_link_status, college_email)
    values (uid, inv.organisation_id, 'confirmed', login_email)
    on conflict (profile_id) do update set
      college_id = excluded.college_id,
      college_link_status = 'confirmed',
      college_email = excluded.college_email;
  else
    insert into public.memberships (user_id, organisation_id, role)
    values (uid, inv.organisation_id, inv.membership_role)
    on conflict (user_id, organisation_id) do update
      set role = greatest(public.memberships.role, excluded.role);
  end if;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  return inv.user_role;
end;
$$;
