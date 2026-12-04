-- A person's name is their own (#44 low, #45 low).
--
-- #44: anyone could sign up first with someone else's email address and a name of their
-- choosing. The password chosen then is thrown away when the real owner proves the address
-- (20261203090100), but the name stayed: private.handle_new_user() copied it into the
-- profile when the account was made, and Auth leaves an unconfirmed account as it is when the
-- real owner signs up. So the owner's account went on carrying the other person's choice of
-- name, and organisation_members(), conversations and the admin pages showed it.
-- Now, at the same moment the password is thrown away (an account's address is proved for
-- the first time, in a later transaction than the one that made it), the profile's name is
-- cleared too. Nothing chosen before the address was proved survives the proof. The person
-- gives their own name once they are in: the welcome page asks for it, and so does student
-- onboarding.
--
-- #45: a name at sign-up longer than 200 characters failed the profiles check inside the
-- trigger, so Auth answered 500 with the whole row in the error. Now the name is trimmed and
-- cut to 200 characters, and a blank one (spaces or invisible characters) is no name, so any
-- sign-up makes an account.
--
-- The same mistake elsewhere: complete_student_onboarding wrote the name it was given as it
-- was, so a name left out wiped the student's name and too long a name failed the check with
-- the row in the detail. It now refuses a name left out or blank, and trims it. And, as for
-- the other tables in 20261204101600, a check on profiles answers in plain words when a name
-- is blank or too long, or a preferred name too long, however it is written.

-- ---------------------------------------------------------------------------
-- The name given at sign-up
-- ---------------------------------------------------------------------------

-- Every new auth user gets a profile. Their role is set during onboarding or by an invitation.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  given text := left(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name', E' \t\n\r'), 200);
begin
  insert into public.profiles (id, full_name)
  values (new.id, case when not private.is_blank(given) then given end);
  return new;
end;
$$;

-- Clears the name given at sign-up when the address is proved: the same moment, and the same
-- test, as private.clear_unproven_password() (an account created already confirmed, in one
-- transaction, keeps its name). Security definer because Auth's own role, which makes the
-- update, cannot write to profiles.
create function private.forget_unproven_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.email_confirmed_at is null and old.phone_confirmed_at is null
     and (new.email_confirmed_at is not null or new.phone_confirmed_at is not null)
     and position(old.id::text in coalesce(current_setting('tplacement.new_auth_users', true), '')) = 0
  then
    update public.profiles set full_name = null where id = new.id and full_name is not null;
  end if;
  return null;
end;
$$;

revoke all on function private.forget_unproven_name() from public, anon, authenticated;

create trigger forget_unproven_name after update on auth.users
  for each row execute function private.forget_unproven_name();

-- ---------------------------------------------------------------------------
-- A name written later
-- ---------------------------------------------------------------------------

-- Plain words before the table's own checks, as in 20261204101600. A blank name is refused
-- only when it is written, so a profile that already has one can still be changed otherwise.
-- No column list on the trigger, which would stop private.keep_no_statistics() changing
-- a column's type.
create function private.check_profile_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name is not null
     and (tg_op = 'INSERT' or new.full_name is distinct from old.full_name)
     and private.is_blank(new.full_name) then
    raise exception 'Enter your full name.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.full_name, 200, 'Enter a shorter name, 200 characters or fewer.');
  perform private.refuse_if_longer(new.preferred_name, 100, 'Enter a shorter preferred name, 100 characters or fewer.');
  return new;
end;
$$;

revoke all on function private.check_profile_input() from public, anon, authenticated;

create trigger check_input
  before insert or update on public.profiles
  for each row execute function private.check_profile_input();

-- ---------------------------------------------------------------------------
-- Student onboarding
-- ---------------------------------------------------------------------------

-- As in 20261204101000, but the name is refused when it is left out or blank, and trimmed.
create or replace function public.complete_student_onboarding(
  p_full_name text,
  p_date_of_birth date,
  p_college_id uuid,
  p_route_id smallint,
  p_t_level_subject text,
  p_year_of_study smallint,
  p_postcode text
)
returns public.college_link_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  existing_role public.user_role;
  login_email text;
  domains text[];
  link public.college_link_status;
  previous_college uuid;
  already_a_student boolean;
begin
  -- "No key update" is enough to make the calls that set an account up take turns, and
  -- does not hold up a notification being written for this person.
  select p.role into existing_role from public.profiles p where p.id = uid for no key update;
  if existing_role is not null and existing_role <> 'student' then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = uid) then
    raise exception 'You already belong to an organisation.' using errcode = 'P0001';
  end if;
  -- The name is the student's own, given here once the address is proved (a name given at
  -- sign-up is not kept). Too long a name is refused in plain words by the check on profiles.
  if private.is_blank(p_full_name) then
    raise exception 'Enter your full name.' using errcode = 'P0001';
  end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - interval '15 years')::date then
    raise exception 'Students must be at least 15 to use T-Placement.' using errcode = 'P0001';
  end if;

  select c.email_domains into domains from public.colleges c where c.organisation_id = p_college_id;
  if not found then
    raise exception 'That college is not on T-Placement yet.' using errcode = 'P0001';
  end if;

  select s.college_id into previous_college from public.students s where s.profile_id = uid for no key update;
  already_a_student := found;
  if already_a_student and previous_college is distinct from p_college_id and exists (
    select 1 from public.placements p
    where p.student_id = uid and p.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
  ) then
    raise exception 'You cannot change college while you have a placement. Ask T-Placement to move you.'
      using errcode = 'P0001';
  end if;

  -- Signing in with a college email address confirms the link straight away.
  select lower(u.email) into login_email from auth.users u where u.id = uid;
  link := case
    when login_email is not null and split_part(login_email, '@', 2) = any (domains) then 'confirmed'
    else 'pending'
  end;

  update public.profiles set role = 'student', full_name = pg_catalog.btrim(p_full_name, E' \t\n\r')
  where id = uid;

  insert into public.students (
    profile_id, college_id, college_link_status, college_email, route_id, t_level_subject,
    year_of_study, date_of_birth, postcode
  ) values (
    uid, p_college_id, link, case when link = 'confirmed' then login_email end, p_route_id,
    p_t_level_subject, p_year_of_study, p_date_of_birth, p_postcode
  )
  on conflict (profile_id) do update set
    college_id = excluded.college_id,
    -- keep a confirmed link unless the student moves college
    college_link_status = case
      when public.students.college_id = excluded.college_id and public.students.college_link_status = 'confirmed'
        then 'confirmed'::public.college_link_status
      else excluded.college_link_status
    end,
    college_email = coalesce(excluded.college_email, public.students.college_email),
    route_id = excluded.route_id,
    t_level_subject = excluded.t_level_subject,
    year_of_study = excluded.year_of_study,
    date_of_birth = excluded.date_of_birth,
    postcode = excluded.postcode
  returning college_link_status into link;

  if link = 'pending' and previous_college is distinct from p_college_id then
    perform private.notify_org(p_college_id, 'student_link_requested', jsonb_build_object('student_id', uid));
  end if;

  return link;
end;
$$;

-- create or replace keeps the grants; restated so this file reads on its own.
revoke all on function public.complete_student_onboarding(text, date, uuid, smallint, text, smallint, text) from public, anon;
grant execute on function public.complete_student_onboarding(text, date, uuid, smallint, text, smallint, text) to authenticated, service_role;
