-- Invitations that can be trusted, and a way out of an organisation.
--
-- What was wrong:
--   * Anyone can create an employer organisation, and any organisation could invite any
--     address. A made-up "employer" could invite a 16-year-old's address; the student's
--     start page then offered "Join <name>", and once they had joined they could not leave,
--     could not set up as a student, and kept the employer role even after being removed.
--   * An invitation outlived its sender's right to send it. An admin could invite a second
--     address of their own as an admin, be removed or demoted, and come back through that
--     invitation (the sender could still read its token), then remove whoever dismissed them.
--   * A college could invite a student who was already confirmed at another college.
--     Accepting moved the whole student record, placements and messages included, and the
--     first college was told nothing.
--   * An invitation to be a student created the student record on the spot, with no date of
--     birth, so the age rule was skipped. An address that had not been confirmed could accept.
--
-- Now:
--   * An invitation counts only while whoever sent it could still send it: they are still
--     an admin of the organisation and the organisation is verified, or the sender is a
--     T-Placement admin, or it was put there by a trusted database role (no sender).
--     Anything else is treated exactly like an expired link by accept_invitation,
--     my_invitations and invitation_preview.
--   * Only a verified organisation sends invitations (T-Placement admins can send for any).
--   * When an admin is removed or made a plain member, the invitations they sent that nobody
--     has accepted are deleted. Only the organisation's admins and T-Placement admins read
--     invitations: having sent one no longer gives access to it.
--   * leave_organisation lets anyone but the only admin leave. When a person's membership
--     goes, their role is cleared, so they can start again as a student or an employer.
--   * An invitation to be a student never creates a student record: the person sets up
--     their student account first (which checks their age), and accepting then confirms
--     them at the inviting college. A student already confirmed at another college, or
--     with a placement under way, cannot be moved by an invitation.
--   * Accepting needs a confirmed email address.

-- ---------------------------------------------------------------------------
-- Which invitations count
-- ---------------------------------------------------------------------------

create function private.invitation_stands(p_organisation_id uuid, p_invited_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_invited_by is null
    or exists (select 1 from public.profiles p where p.id = p_invited_by and p.role = 'admin')
    or (
      exists (
        select 1 from public.memberships m
        where m.organisation_id = p_organisation_id and m.user_id = p_invited_by and m.role = 'admin'
      )
      and exists (
        select 1 from public.organisations o
        where o.id = p_organisation_id and o.status = 'verified'
      )
    )
$$;

revoke all on function private.invitation_stands(uuid, uuid) from public, anon, authenticated;

-- Having sent an invitation no longer gives access to it (its address, its token, who
-- accepted it). The organisation's admins and T-Placement admins read invitations.
drop policy "Organisation admins see their invitations" on public.invitations;
create policy "Organisation admins see their invitations" on public.invitations
  for select to authenticated using (
    private.is_org_admin(organisation_id) or private.is_admin()
  );

-- The invitations a person sent go with their right to send them.
create function private.withdraw_invitations_of_former_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.invitations i
  where i.organisation_id = old.organisation_id
    and i.invited_by = old.user_id
    and i.accepted_at is null;
  return null;
end;
$$;

revoke all on function private.withdraw_invitations_of_former_admin() from public, anon, authenticated;

create trigger withdraw_invitations_on_delete after delete on public.memberships
  for each row when (old.role = 'admin')
  execute function private.withdraw_invitations_of_former_admin();
create trigger withdraw_invitations_on_update after update of role on public.memberships
  for each row when (old.role = 'admin' and new.role is distinct from 'admin')
  execute function private.withdraw_invitations_of_former_admin();

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------

-- Same as before, plus: the organisation must be verified (T-Placement admins can send for
-- any organisation). Someone who is not an admin of the organisation gets the same refusal
-- whether or not the organisation exists.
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
  org public.organisations;
  -- spaces, tabs and line breaks around the address are dropped; any inside it are refused below
  address text := lower(regexp_replace(p_email, '^\s+|\s+$', '', 'g'));
  invitation uuid;
begin
  if not (private.is_org_admin(p_organisation_id) or private.is_admin()) then
    raise exception 'Only organisation admins can send invitations.' using errcode = '42501';
  end if;
  select * into org from public.organisations o where o.id = p_organisation_id;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;
  if org.type = 'dfe' and not private.is_admin() then
    raise exception 'Only T-Placement admins can invite DfE users.' using errcode = '42501';
  end if;
  if org.status <> 'verified' and not private.is_admin() then
    raise exception 'Your organisation cannot send invitations while it is not verified.' using errcode = 'P0001';
  end if;
  if p_user_role is null then
    raise exception 'Choose a role for the person you are inviting.' using errcode = 'P0001';
  end if;
  if not (
    (org.type = 'college' and p_user_role in ('college', 'student'))
    or (org.type = 'employer' and p_user_role = 'employer')
    or (org.type = 'dfe' and p_user_role = 'dfe')
  ) then
    raise exception 'A % organisation cannot invite a %.', org.type, p_user_role using errcode = 'P0001';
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

-- Organisation admins (or T-Placement admins) withdraw an invitation nobody has accepted.
-- Same as before, except that anyone else is told the invitation was not found, whether or
-- not it exists.
create or replace function public.cancel_invitation(p_invitation_id uuid)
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
  if not found or not (private.is_org_admin(inv.organisation_id) or private.is_admin()) then
    raise exception 'Invitation not found.' using errcode = 'P0001';
  end if;
  if inv.accepted_at is not null then
    raise exception 'This invitation has already been accepted.' using errcode = 'P0001';
  end if;

  delete from public.invitations where id = inv.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Receiving
-- ---------------------------------------------------------------------------

-- Same as before, except that an invitation which no longer stands is not listed.
create or replace function public.my_invitations()
returns table (
  token uuid,
  organisation_name text,
  organisation_type public.organisation_type,
  user_role public.user_role,
  membership_role public.membership_role,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.token, o.name, o.type, i.user_role, i.membership_role, i.expires_at
  from auth.users u
  join public.invitations i on lower(i.email::text) = lower(u.email)
  join public.organisations o on o.id = i.organisation_id
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and i.accepted_at is null
    and i.expires_at >= now()
    and private.invitation_stands(i.organisation_id, i.invited_by)
  order by i.created_at desc, i.id
$$;

-- Same as before, except that an invitation which no longer stands gives no row, and the
-- address only "matches" once the caller has confirmed it.
create or replace function public.invitation_preview(p_token uuid)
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
      (
        select lower(u.email) = lower(i.email::text) and u.email_confirmed_at is not null
        from auth.users u where u.id = (select auth.uid())
      ),
      false
    ),
    i.expires_at
  from public.invitations i
  join public.organisations o on o.id = i.organisation_id
  where i.token = p_token
    and i.accepted_at is null
    and i.expires_at >= now()
    and private.invitation_stands(i.organisation_id, i.invited_by)
$$;

-- Accepting an invitation. Changes from before:
--   * an invitation that no longer stands is refused like an expired one;
--   * the caller's email address must be confirmed;
--   * an invitation to be a student confirms an existing student at the inviting college.
--     It never creates the student record, never moves a student who is confirmed at
--     another college, and never moves one who has a placement under way.
-- Joining the organisation you are already in still works and never lowers your role.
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
  address_confirmed boolean;
  existing_role public.user_role;
  student public.students;
begin
  select * into inv from public.invitations i where i.token = p_token for update;
  if not found or inv.accepted_at is not null or inv.expires_at < now()
     or not private.invitation_stands(inv.organisation_id, inv.invited_by) then
    raise exception 'This invitation is invalid or has expired.' using errcode = 'P0001';
  end if;

  select lower(u.email), u.email_confirmed_at is not null into login_email, address_confirmed
  from auth.users u where u.id = uid;
  if login_email is distinct from lower(inv.email::text) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;
  if address_confirmed is not true then
    raise exception 'Confirm your email address before you accept an invitation.' using errcode = 'P0001';
  end if;

  select p.role into existing_role from public.profiles p where p.id = uid for update;
  if existing_role is not null and existing_role <> inv.user_role then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
  end if;

  if inv.user_role = 'student' then
    select * into student from public.students s where s.profile_id = uid for update;
    if not found then
      raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
    end if;
    if student.college_id is distinct from inv.organisation_id then
      if student.college_id is not null and student.college_link_status = 'confirmed' then
        raise exception 'You are already with another college. Ask T-Placement to move you.' using errcode = 'P0001';
      end if;
      if exists (
        select 1 from public.placements p
        where p.student_id = uid and p.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
      ) then
        raise exception 'You cannot change college while you have a placement. Ask T-Placement to move you.'
          using errcode = 'P0001';
      end if;
    end if;
    update public.students
    set college_id = inv.organisation_id, college_link_status = 'confirmed', college_email = login_email
    where profile_id = uid;
  else
    if exists (
      select 1 from public.memberships m
      where m.user_id = uid and m.organisation_id <> inv.organisation_id
    ) then
      raise exception 'You already belong to another organisation.' using errcode = 'P0001';
    end if;
    update public.profiles set role = inv.user_role where id = uid;
    insert into public.memberships (user_id, organisation_id, role)
    values (uid, inv.organisation_id, inv.membership_role)
    on conflict (user_id, organisation_id) do update
      set role = greatest(public.memberships.role, excluded.role);
  end if;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  return inv.user_role;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leaving
-- ---------------------------------------------------------------------------

-- When someone's membership goes (they leave, or an admin removes them), the role that
-- came with it goes too: they are a newcomer again and can set up as a student or an
-- employer, or accept another invitation. Students and T-Placement admins have no
-- membership, so this never touches them.
create function private.clear_role_without_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles p
  set role = null
  where p.id = old.user_id
    and p.role in ('employer', 'college', 'dfe')
    and not exists (select 1 from public.memberships m where m.user_id = old.user_id);
  return null;
end;
$$;

revoke all on function private.clear_role_without_membership() from public, anon, authenticated;

create trigger clear_role_without_membership after delete on public.memberships
  for each row execute function private.clear_role_without_membership();

-- Anyone can leave their organisation, except its only admin (make a colleague an admin
-- first). Nothing else is removed: what the person did for the organisation stays.
create function public.leave_organisation(p_organisation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
begin
  delete from public.memberships m where m.organisation_id = p_organisation_id and m.user_id = uid;
  if not found then
    raise exception 'You are not in that organisation.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.leave_organisation(uuid) from public, anon;
grant execute on function public.leave_organisation(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Which side a message came from
-- ---------------------------------------------------------------------------
-- thread_participants used to work out a writer's side from their role today. Now that a
-- role is cleared when someone leaves, a message from a former member of the employer would
-- lose its "employer" label, which matters when a student's welfare is being discussed.
-- So each message records the side it was written from, and that is what is shown.

alter table public.messages
  add column sender_side text check (sender_side in ('student', 'employer', 'college', 'tplacement'));

update public.messages m
set sender_side = case p.role
  when 'student' then 'student'
  when 'employer' then 'employer'
  when 'college' then 'college'
  when 'admin' then 'tplacement'
end
from public.profiles p
where p.id = m.sender_id and m.sender_side is null;

create function private.stamp_message_side()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  the_student uuid;
  the_employer uuid;
begin
  select coalesce(a.student_id, p.student_id), coalesce(l.employer_id, p.employer_id)
    into the_student, the_employer
  from public.message_threads t
  left join public.applications a on a.id = t.application_id
  left join public.listings l on l.id = a.listing_id
  left join public.placements p on p.id = t.placement_id
  where t.id = new.thread_id;

  new.sender_side := case
    when new.sender_id = the_student then 'student'
    when exists (select 1 from public.profiles pr where pr.id = new.sender_id and pr.role = 'admin') then 'tplacement'
    when exists (
      select 1 from public.memberships m
      where m.user_id = new.sender_id and m.organisation_id = the_employer
    ) then 'employer'
    when exists (
      select 1 from public.memberships m
      join public.colleges c on c.organisation_id = m.organisation_id
      where m.user_id = new.sender_id
    ) then 'college'
  end;
  return new;
end;
$$;

revoke all on function private.stamp_message_side() from public, anon, authenticated;

create trigger stamp_message_side before insert on public.messages
  for each row execute function private.stamp_message_side();

-- Same rows and columns as before. The side is the one recorded on the person's latest
-- message in the thread; for messages from before this was recorded, their role today.
create or replace function public.thread_participants(p_thread_id uuid)
returns table (
  user_id uuid,
  full_name text,
  side text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.full_name,
    coalesce(
      (
        select m.sender_side from public.messages m
        where m.thread_id = p_thread_id and m.sender_id = p.id and m.sender_side is not null
        order by m.created_at desc, m.id desc
        limit 1
      ),
      case p.role
        when 'student' then 'student'
        when 'employer' then 'employer'
        when 'college' then 'college'
        when 'admin' then 'tplacement'
        else 'other'
      end
    )
  from public.profiles p
  where private.can_access_thread(p_thread_id)
    and p.id in (select m.sender_id from public.messages m where m.thread_id = p_thread_id)
  order by p.id
$$;
