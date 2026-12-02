-- Workflows: onboarding, invitations, applications, placements, hours, notifications.
-- Each public function checks who is calling and whether the step is allowed, then makes
-- the change. The app calls them with supabase.rpc('function_name', { ... }).

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------

create function private.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'You need to be signed in.' using errcode = '42501';
  end if;
  return uid;
end;
$$;

create function private.notify(target uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload) values (target, kind, payload)
$$;

create function private.notify_org(org uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, kind, payload from public.memberships m where m.organisation_id = org
$$;

create function private.notify_college_of(student uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, kind, payload
  from public.students s
  join public.memberships m on m.organisation_id = s.college_id
  join public.profiles p on p.id = m.user_id and p.role = 'college'
  where s.profile_id = student
$$;

create function private.notify_admins(kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select p.id, kind, payload from public.profiles p where p.role = 'admin'
$$;

-- True if the student already has a live placement overlapping these dates.
create function private.has_overlapping_placement(student uuid, from_date date, to_date date, ignore uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.placements p
    where p.student_id = student
      and p.id is distinct from ignore
      and p.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
      and daterange(coalesce(p.start_date, '-infinity'::date), coalesce(p.end_date, 'infinity'::date), '[]')
          && daterange(coalesce(from_date, '-infinity'::date), coalesce(to_date, 'infinity'::date), '[]')
  )
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Every new auth user gets a profile. Their role is set during onboarding or by an invitation.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- A listing only goes live for a verified employer with the basics filled in.
create function private.check_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'live' and (tg_op = 'INSERT' or old.status <> 'live') then
    if not exists (
      select 1 from public.organisations o where o.id = new.employer_id and o.status = 'verified'
    ) then
      raise exception 'Listings can only go live once your organisation is verified.' using errcode = 'P0001';
    end if;
    if char_length(trim(new.description)) < 50 then
      raise exception 'Add a description of at least 50 characters before publishing.' using errcode = 'P0001';
    end if;
    if new.route_id is null or new.postcode is null or new.start_date is null then
      raise exception 'Add a route, postcode and start date before publishing.' using errcode = 'P0001';
    end if;
    if new.closing_date is not null and new.closing_date < current_date then
      raise exception 'The closing date has already passed.' using errcode = 'P0001';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end;
$$;

create trigger check_listing before insert or update on public.listings
  for each row execute function private.check_listing();

create function private.create_thread()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'applications' then
    insert into public.message_threads (application_id) values (new.id);
  else
    insert into public.message_threads (placement_id) values (new.id);
  end if;
  return new;
end;
$$;

create trigger create_thread after insert on public.applications
  for each row execute function private.create_thread();
create trigger create_thread after insert on public.placements
  for each row execute function private.create_thread();

-- A placement can only be marked complete once its confirmed hours reach the target.
create function private.check_placement_complete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  confirmed numeric;
begin
  if new.status = 'complete' and old.status <> 'complete' then
    select coalesce(sum(h.hours), 0) into confirmed
    from public.hours_logs h
    where h.placement_id = new.id and h.status = 'confirmed';
    if confirmed < new.hours_target then
      raise exception 'Only % of % hours are confirmed, so this placement cannot be marked complete yet.',
        confirmed, new.hours_target using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger check_placement_complete before update on public.placements
  for each row execute function private.check_placement_complete();

-- ---------------------------------------------------------------------------
-- Onboarding and invitations
-- ---------------------------------------------------------------------------

create function public.complete_student_onboarding(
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
begin
  select role into existing_role from public.profiles where id = uid;
  if existing_role is not null and existing_role <> 'student' then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
  end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - interval '15 years')::date then
    raise exception 'Students must be at least 15 to use T-Placement.' using errcode = 'P0001';
  end if;

  select c.email_domains into domains from public.colleges c where c.organisation_id = p_college_id;
  if not found then
    raise exception 'That college is not on T-Placement yet.' using errcode = 'P0001';
  end if;

  -- Signing in with a college email address confirms the link straight away.
  select lower(u.email) into login_email from auth.users u where u.id = uid;
  link := case
    when login_email is not null and split_part(login_email, '@', 2) = any (domains) then 'confirmed'
    else 'pending'
  end;

  update public.profiles set role = 'student', full_name = p_full_name where id = uid;

  select s.college_id into previous_college from public.students s where s.profile_id = uid;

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

create function public.create_employer_organisation(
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
  select role into existing_role from public.profiles where id = uid;
  if existing_role is not null and existing_role <> 'employer' then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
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

create function public.invite_to_organisation(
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
  if not (
    (org_type = 'college' and p_user_role in ('college', 'student'))
    or (org_type = 'employer' and p_user_role = 'employer')
    or (org_type = 'dfe' and p_user_role = 'dfe')
  ) then
    raise exception 'A % organisation cannot invite a %.', org_type, p_user_role using errcode = 'P0001';
  end if;

  insert into public.invitations (email, organisation_id, user_role, membership_role, invited_by)
  values (
    lower(trim(p_email)), p_organisation_id, p_user_role,
    case when p_user_role = 'student' then null else coalesce(p_membership_role, 'member') end,
    uid
  )
  returning id into invitation;

  return invitation;
end;
$$;

create function public.accept_invitation(p_token uuid)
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

  select role into existing_role from public.profiles where id = uid;
  if existing_role is not null and existing_role <> inv.user_role then
    raise exception 'This account is already set up as %.', existing_role using errcode = 'P0001';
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
    on conflict (user_id, organisation_id) do update set role = excluded.role;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = uid where id = inv.id;
  return inv.user_role;
end;
$$;

create function public.set_student_college_link(p_student_id uuid, p_status public.college_link_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if p_status = 'pending' then
    raise exception 'Choose confirmed or rejected.' using errcode = 'P0001';
  end if;
  if not private.is_college_staff_for(p_student_id, false) then
    raise exception 'Only staff at this student''s college can do that.' using errcode = '42501';
  end if;
  update public.students set college_link_status = p_status where profile_id = p_student_id;
  perform private.notify(p_student_id, 'college_link_' || p_status::text, '{}');
end;
$$;

create function public.admin_set_organisation_status(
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
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;
  if p_status in ('rejected', 'suspended') and coalesce(trim(p_note), '') = '' then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  update public.organisations set
    status = p_status,
    status_note = p_note,
    verified_at = case when p_status = 'verified' then now() else verified_at end,
    verified_by = case when p_status = 'verified' then uid else verified_by end
  where id = p_organisation_id;
  if not found then
    raise exception 'Organisation not found.' using errcode = 'P0001';
  end if;

  -- A suspended or rejected employer's listings stop being visible straight away.
  if p_status in ('rejected', 'suspended') then
    update public.listings set status = 'paused' where employer_id = p_organisation_id and status = 'live';
  end if;

  perform private.notify_org(p_organisation_id, 'organisation_' || p_status::text,
    jsonb_build_object('organisation_id', p_organisation_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------

create function public.apply_to_listing(p_listing_id uuid, p_cover_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  l public.listings;
  app uuid;
begin
  if private.my_role() is distinct from 'student'
     or not exists (select 1 from public.students s where s.profile_id = uid) then
    raise exception 'Finish setting up your student account before applying.' using errcode = 'P0001';
  end if;

  select l2.* into l
  from public.listings l2
  join public.organisations o on o.id = l2.employer_id
  where l2.id = p_listing_id and l2.status = 'live' and o.status = 'verified';
  if not found then
    raise exception 'This placement is not open for applications.' using errcode = 'P0001';
  end if;
  if l.closing_date is not null and l.closing_date < current_date then
    raise exception 'Applications for this placement have closed.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.applications a where a.listing_id = p_listing_id and a.student_id = uid) then
    raise exception 'You have already applied for this placement.' using errcode = 'P0001';
  end if;

  insert into public.applications (listing_id, student_id, cover_note)
  values (p_listing_id, uid, nullif(trim(p_cover_note), ''))
  returning id into app;

  perform private.notify_org(l.employer_id, 'new_application',
    jsonb_build_object('application_id', app, 'listing_id', p_listing_id));
  return app;
end;
$$;

create function public.withdraw_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  a public.applications;
  employer uuid;
begin
  select * into a from public.applications where id = p_application_id and student_id = uid for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  if a.status not in ('applied', 'shortlisted', 'offered') then
    raise exception 'This application can no longer be withdrawn.' using errcode = 'P0001';
  end if;

  update public.applications set status = 'withdrawn', status_changed_at = now() where id = a.id;

  select l.employer_id into employer from public.listings l where l.id = a.listing_id;
  perform private.notify_org(employer, 'application_withdrawn', jsonb_build_object('application_id', a.id));
end;
$$;

-- Employers move applications on: shortlist, offer or reject (with a reason the student sees).
create function public.set_application_status(
  p_application_id uuid,
  p_status public.application_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.applications;
  employer uuid;
begin
  perform private.require_user();
  select a2.* into a from public.applications a2 where a2.id = p_application_id for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  select l.employer_id into employer from public.listings l where l.id = a.listing_id;
  if not private.is_member(employer) then
    raise exception 'Only the employer can do that.' using errcode = '42501';
  end if;

  if not (
    (p_status = 'shortlisted' and a.status = 'applied')
    or (p_status = 'offered' and a.status in ('applied', 'shortlisted'))
    or (p_status = 'rejected' and a.status in ('applied', 'shortlisted', 'offered'))
  ) then
    raise exception 'An application cannot go from % to %.', a.status, p_status using errcode = 'P0001';
  end if;
  if p_status = 'rejected' and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the student a reason.' using errcode = 'P0001';
  end if;

  update public.applications
  set status = p_status, status_reason = nullif(trim(p_reason), ''), status_changed_at = now()
  where id = a.id;

  perform private.notify(a.student_id, 'application_' || p_status::text,
    jsonb_build_object('application_id', a.id));
end;
$$;

-- The student accepts an offer. This creates the placement, which then waits for college approval.
create function public.accept_offer(p_application_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  a public.applications;
  l public.listings;
  taken integer;
  placement uuid;
  auto_approve boolean;
begin
  select * into a from public.applications where id = p_application_id and student_id = uid for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  if a.status <> 'offered' then
    raise exception 'There is no offer to accept on this application.' using errcode = 'P0001';
  end if;

  select * into l from public.listings where id = a.listing_id for update;
  select count(*) into taken from public.applications where listing_id = l.id and status = 'accepted';
  if taken >= l.places then
    raise exception 'All places on this placement have been filled.' using errcode = 'P0001';
  end if;
  if private.has_overlapping_placement(uid, l.start_date, l.end_date) then
    raise exception 'You already have a placement for these dates.' using errcode = 'P0001';
  end if;

  update public.applications set status = 'accepted', status_changed_at = now() where id = a.id;

  select (c.approval_mode = 'auto_verified' and s.college_link_status = 'confirmed') into auto_approve
  from public.students s join public.colleges c on c.organisation_id = s.college_id
  where s.profile_id = uid;

  insert into public.placements (
    student_id, employer_id, listing_id, application_id, source, role_title,
    start_date, end_date, hours_target, status, college_decided_at
  ) values (
    uid, l.employer_id, l.id, a.id, 'platform', l.title,
    l.start_date, l.end_date, l.hours_total,
    case when coalesce(auto_approve, false) then 'approved'::public.placement_status
         else 'awaiting_approval'::public.placement_status end,
    case when coalesce(auto_approve, false) then now() end
  )
  returning id into placement;

  if taken + 1 >= l.places then
    update public.listings set status = 'closed' where id = l.id;
  end if;

  perform private.notify_org(l.employer_id, 'offer_accepted', jsonb_build_object('placement_id', placement));
  perform private.notify_college_of(uid,
    case when coalesce(auto_approve, false) then 'placement_auto_approved' else 'placement_awaiting_approval' end,
    jsonb_build_object('placement_id', placement));
  return placement;
end;
$$;

-- ---------------------------------------------------------------------------
-- Placements
-- ---------------------------------------------------------------------------

-- A placement the student found themselves. The employer may or may not be on T-Placement yet.
create function public.log_self_found_placement(
  p_role_title text,
  p_start_date date,
  p_end_date date,
  p_employer_id uuid default null,
  p_employer_name text default null,
  p_employer_contact text default null,
  p_employer_email text default null,
  p_hours_target integer default 315
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  placement uuid;
begin
  if private.my_role() is distinct from 'student'
     or not exists (select 1 from public.students s where s.profile_id = uid) then
    raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
  end if;
  if p_employer_id is null and (coalesce(trim(p_employer_name), '') = '' or coalesce(trim(p_employer_email), '') = '') then
    raise exception 'Give the employer''s name and email address.' using errcode = 'P0001';
  end if;
  if p_employer_id is not null and not exists (select 1 from public.employers e where e.organisation_id = p_employer_id) then
    raise exception 'Employer not found.' using errcode = 'P0001';
  end if;
  if private.has_overlapping_placement(uid, p_start_date, p_end_date) then
    raise exception 'You already have a placement for these dates.' using errcode = 'P0001';
  end if;

  insert into public.placements (
    student_id, employer_id, source, role_title, invited_employer_name, invited_employer_contact,
    invited_employer_email, start_date, end_date, hours_target
  ) values (
    uid, p_employer_id, 'self_found', p_role_title,
    case when p_employer_id is null then trim(p_employer_name) end,
    case when p_employer_id is null then nullif(trim(p_employer_contact), '') end,
    case when p_employer_id is null then lower(trim(p_employer_email)) end,
    p_start_date, p_end_date, coalesce(p_hours_target, 315)
  )
  returning id into placement;

  perform private.notify_college_of(uid, 'placement_awaiting_approval', jsonb_build_object('placement_id', placement));
  if p_employer_id is not null then
    perform private.notify_org(p_employer_id, 'self_found_placement_logged', jsonb_build_object('placement_id', placement));
  end if;
  return placement;
end;
$$;

-- College approval. Nothing starts without it.
create function public.decide_placement(p_placement_id uuid, p_approve boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  next_status public.placement_status := case when p_approve then 'approved' else 'rejected' end;
begin
  select * into p from public.placements where id = p_placement_id for update;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  if not private.is_college_staff_for(p.student_id) then
    raise exception 'Only staff at the student''s college can approve placements.' using errcode = '42501';
  end if;
  if p.status <> 'awaiting_approval' then
    raise exception 'This placement is not waiting for approval.' using errcode = 'P0001';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the student a reason.' using errcode = 'P0001';
  end if;

  update public.placements set
    status = next_status,
    status_reason = nullif(trim(p_reason), ''),
    college_decided_by = uid,
    college_decided_at = now()
  where id = p.id;

  perform private.notify(p.student_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  if p.employer_id is not null then
    perform private.notify_org(p.employer_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  end if;
end;
$$;

-- Moving a placement through its life after approval.
--   student:            awaiting_approval -> cancelled
--   employer or college: approved -> in_progress, in_progress <-> paused,
--                        approved/in_progress/paused -> ended_early, in_progress -> complete
create function public.set_placement_status(
  p_placement_id uuid,
  p_status public.placement_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  is_student boolean;
  is_staff boolean;
  allowed boolean;
begin
  select * into p from public.placements where id = p_placement_id for update;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;

  is_student := p.student_id = uid;
  is_staff := (p.employer_id is not null and private.is_member(p.employer_id))
              or private.is_college_staff_for(p.student_id);

  allowed := case
    when is_student and p.status = 'awaiting_approval' and p_status = 'cancelled' then true
    when is_staff and p.status = 'approved' and p_status = 'in_progress' then true
    when is_staff and p.status = 'in_progress' and p_status in ('paused', 'complete') then true
    when is_staff and p.status = 'paused' and p_status = 'in_progress' then true
    when is_staff and p.status in ('approved', 'in_progress', 'paused') and p_status = 'ended_early' then true
    else false
  end;
  if not allowed then
    raise exception 'You cannot move this placement from % to %.', p.status, p_status using errcode = 'P0001';
  end if;
  if p_status in ('paused', 'ended_early') and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  update public.placements
  set status = p_status, status_reason = coalesce(nullif(trim(p_reason), ''), status_reason)
  where id = p.id;

  if not is_student then
    perform private.notify(p.student_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  end if;
  perform private.notify_college_of(p.student_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  if p.employer_id is not null then
    perform private.notify_org(p.employer_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Hours
-- ---------------------------------------------------------------------------

-- The student logs a day's hours. Resubmitting the same day replaces it unless already confirmed.
create function public.log_hours(p_placement_id uuid, p_work_date date, p_hours numeric, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  existing public.hours_logs;
  log_id uuid;
begin
  select * into p from public.placements where id = p_placement_id and student_id = uid;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  if p.status <> 'in_progress' then
    raise exception 'Hours can only be logged while a placement is in progress.' using errcode = 'P0001';
  end if;
  if p_work_date > current_date then
    raise exception 'You cannot log hours for a future date.' using errcode = 'P0001';
  end if;
  if (p.start_date is not null and p_work_date < p.start_date)
     or (p.end_date is not null and p_work_date > p.end_date) then
    raise exception 'That date is outside the placement.' using errcode = 'P0001';
  end if;

  select * into existing from public.hours_logs where placement_id = p.id and work_date = p_work_date for update;
  if found then
    if existing.status = 'confirmed' then
      raise exception 'Hours for that day are already confirmed.' using errcode = 'P0001';
    end if;
    update public.hours_logs set
      hours = p_hours, note = nullif(trim(p_note), ''), status = 'submitted',
      reviewed_by = null, reviewed_at = null, review_note = null
    where id = existing.id
    returning id into log_id;
  else
    insert into public.hours_logs (placement_id, work_date, hours, note, submitted_by)
    values (p.id, p_work_date, p_hours, nullif(trim(p_note), ''), uid)
    returning id into log_id;
  end if;

  return log_id;
end;
$$;

-- The employer confirms or queries hours. If the employer is not on T-Placement, the college does.
create function public.review_hours(p_hours_log_id uuid, p_confirm boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  h public.hours_logs;
  p public.placements;
begin
  select * into h from public.hours_logs where id = p_hours_log_id for update;
  if not found then
    raise exception 'Hours not found.' using errcode = 'P0001';
  end if;
  select * into p from public.placements where id = h.placement_id;

  if not (
    (p.employer_id is not null and private.is_member(p.employer_id))
    or (p.employer_id is null and private.is_college_staff_for(p.student_id))
  ) then
    raise exception 'Only the employer can confirm these hours.' using errcode = '42501';
  end if;
  if h.status = 'confirmed' then
    raise exception 'These hours are already confirmed.' using errcode = 'P0001';
  end if;
  if not p_confirm and coalesce(trim(p_note), '') = '' then
    raise exception 'Say what needs checking.' using errcode = 'P0001';
  end if;

  update public.hours_logs set
    status = case when p_confirm then 'confirmed'::public.hours_status else 'queried'::public.hours_status end,
    reviewed_by = uid, reviewed_at = now(), review_note = nullif(trim(p_note), '')
  where id = h.id;

  perform private.notify(p.student_id, case when p_confirm then 'hours_confirmed' else 'hours_queried' end,
    jsonb_build_object('placement_id', p.id, 'hours_log_id', h.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Function permissions: signed-in users only
-- ---------------------------------------------------------------------------

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'complete_student_onboarding', 'create_employer_organisation', 'invite_to_organisation',
    'accept_invitation', 'set_student_college_link', 'admin_set_organisation_status',
    'apply_to_listing', 'withdraw_application', 'set_application_status', 'accept_offer',
    'log_self_found_placement', 'decide_placement', 'set_placement_status', 'log_hours', 'review_hours'
  ]
  loop
    execute format(
      'revoke all on function public.%1$I from public, anon; grant execute on function public.%1$I to authenticated, service_role;',
      fn
    );
  end loop;
end;
$$;

-- Internal helpers are only for the functions above, never callable by users directly.
revoke all on all functions in schema private from public, anon, authenticated;
-- Row-level security policies call these as the signed-in user, so they need execute.
grant execute on function
  private.my_role(), private.is_admin(), private.is_member(uuid), private.is_org_admin(uuid),
  private.is_college_staff_for(uuid, boolean), private.can_see_listing(uuid),
  private.can_see_application(uuid), private.can_see_placement(uuid),
  private.can_access_thread(uuid), private.can_see_profile(uuid), private.touch_updated_at()
to authenticated;
