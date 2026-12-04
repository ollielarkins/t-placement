-- What a student account opens, and when.
--
-- What was wrong:
--   * A student could log a placement "arranged by themselves" naming any employer on
--     T-Placement by its id. That alone showed them the names of everyone who works there,
--     let them write to all of them on the placement's thread, and kept the employer's
--     record readable after T-Placement suspended it.
--   * A student no college had confirmed, or one a college had turned away, could apply and
--     exchange messages with an employer. Nobody at a college could read any of it.
--   * Two requests sent together (two offers accepted, two placements logged, or one of
--     each) both passed the "one placement for these dates" check.
--   * A student could name another college while a placement was running. The college that
--     approved the placement lost sight of it, and the new college read a placement it had
--     never approved.
--   * A student read the names of the staff at any college they named, before the college
--     had answered and after it had said no.
--   * Finishing student sign-up and creating an organisation at the same moment left one
--     account as both a student and an employer's admin.
--
-- Now:
--   * Applying, accepting an offer and logging a placement need a college that has confirmed
--     the student. So does writing between a student and an employer: while the student is
--     not confirmed, the conversation is on hold for both of them.
--   * A placement can name an employer by id only if it is verified and insured, with one
--     answer for every other case. Until the college approves it the student does not see
--     the employer's people and cannot write on the thread. The college and the employer can.
--   * The three calls that make or move a student's placements take the student's row first,
--     so they run one at a time for each student.
--   * A student with a placement that is waiting, approved, in progress or paused cannot
--     change college by signing up again (accepting a college's invitation already refused).
--   * A student sees their college's staff once that college has confirmed them.
--   * Student sign-up waits for anything else that is setting the account up, and refuses an
--     account that belongs to an organisation.
--
-- Locks are taken in this order: profile, student, application, organisation, listing.

-- ---------------------------------------------------------------------------
-- Whose names a person can read
-- ---------------------------------------------------------------------------

-- Changes from before: a student sees their college's staff only once the college has
-- confirmed them, and a placement the student logged themselves shows them the employer's
-- people only once the college has approved it.
create or replace function private.can_see_profile(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    target = (select auth.uid())
    or private.is_admin()
    -- same organisation
    or exists (
      select 1 from public.memberships mine
      join public.memberships theirs on theirs.organisation_id = mine.organisation_id
      where mine.user_id = (select auth.uid()) and theirs.user_id = target
    )
    -- college staff see their students (pending or confirmed)
    or private.is_college_staff_for(target, false)
    -- students see staff at their college, once it has confirmed them
    or exists (
      select 1 from public.students s
      join public.memberships m on m.organisation_id = s.college_id
      where s.profile_id = (select auth.uid()) and s.college_link_status = 'confirmed' and m.user_id = target
    )
    -- employers see students who applied to them or are placed with them
    or exists (
      select 1 from public.applications a
      join public.listings l on l.id = a.listing_id
      where a.student_id = target and private.is_member(l.employer_id)
    )
    or exists (
      select 1 from public.placements p
      where p.student_id = target and p.employer_id is not null and private.is_member(p.employer_id)
    )
    -- students see staff at employers they applied to or are placed with
    or exists (
      select 1 from public.applications a
      join public.listings l on l.id = a.listing_id
      join public.memberships m on m.organisation_id = l.employer_id
      where a.student_id = (select auth.uid()) and m.user_id = target
    )
    or exists (
      select 1 from public.placements p
      join public.memberships m on m.organisation_id = p.employer_id
      where p.student_id = (select auth.uid()) and m.user_id = target
        and (p.source <> 'self_found' or p.status not in ('awaiting_approval', 'rejected', 'cancelled'))
    )
$$;

-- An employer that is not verified is hidden from students, except from one placed there.
-- A placement the student logged themselves counts only once the college has approved it.
drop policy "See colleges, verified employers and your own organisations" on public.organisations;
create policy "See colleges, verified employers and your own organisations" on public.organisations
  for select to authenticated using (
    type = 'college'
    or private.is_member(id)
    or private.is_admin()
    or (type = 'employer' and (
      status = 'verified'
      or (select private.is_current_staff('college'))
      or exists (
        select 1 from public.placements p
        where p.employer_id = organisations.id and p.student_id = (select auth.uid())
          and (p.source <> 'self_found' or p.status not in ('awaiting_approval', 'rejected', 'cancelled'))
      )
    ))
  );

-- ---------------------------------------------------------------------------
-- Who can write on a thread, and when
-- ---------------------------------------------------------------------------

-- Runs before a message is saved. Row-level security has already decided who may use the
-- thread at all; this adds when. Changes from before:
--   * on the thread of a placement the student logged themselves, the student waits for the
--     college's approval before writing to the employer's people;
--   * a student and an employer do not write to each other while no college has confirmed
--     the student, because nobody at a college could read it.
-- T-Placement admins can always write.
create or replace function private.check_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  thread public.message_threads;
  the_student uuid;
  the_employer uuid;
  application_status public.application_status;
  placement_status public.placement_status;
  placement_source public.placement_source;
begin
  if uid is null or private.is_admin() or not private.can_access_thread(new.thread_id) then
    return new;
  end if;
  select * into thread from public.message_threads t where t.id = new.thread_id;
  if thread.application_id is not null then
    select a.status, a.student_id, l.employer_id, p.status
      into application_status, the_student, the_employer, placement_status
    from public.applications a
    join public.listings l on l.id = a.listing_id
    left join public.placements p on p.application_id = a.id
    where a.id = thread.application_id;
  else
    select p.status, p.student_id, p.employer_id, p.source
      into placement_status, the_student, the_employer, placement_source
    from public.placements p
    where p.id = thread.placement_id;
  end if;
  if application_status in ('rejected', 'withdrawn')
     or placement_status in ('rejected', 'cancelled', 'ended_early') then
    raise exception 'This conversation is closed.' using errcode = 'P0001';
  end if;
  if uid = the_student
     and the_employer is not null
     and placement_source = 'self_found'
     and placement_status = 'awaiting_approval' then
    raise exception 'You can write here once your college has approved this placement.' using errcode = 'P0001';
  end if;
  if the_employer is not null
     and (uid = the_student or private.is_member(the_employer))
     and not exists (
       select 1 from public.students s
       where s.profile_id = the_student and s.college_link_status = 'confirmed'
     ) then
    raise exception 'This conversation is on hold until the student''s college has confirmed them.'
      using errcode = 'P0001';
  end if;
  if uid is distinct from the_student
     and the_employer is not null
     and private.is_member(the_employer)
     and not exists (
       select 1 from public.organisations o where o.id = the_employer and o.status = 'verified'
     ) then
    raise exception 'Your organisation cannot send messages while it is not verified.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Student sign-up
-- ---------------------------------------------------------------------------

-- Finishes (or corrects) a student's sign-up. Changes from before:
--   * it takes the account's profile first, as creating an organisation and accepting an
--     invitation do, so two of them cannot both set the account up, and it refuses an
--     account that belongs to an organisation;
--   * it takes the student's row before looking at their placements, and refuses a change
--     of college while one is waiting, approved, in progress or paused.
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

  update public.profiles set role = 'student', full_name = p_full_name where id = uid;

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

-- ---------------------------------------------------------------------------
-- Applying, accepting an offer, logging a placement
-- ---------------------------------------------------------------------------

-- Change from before: the student's college must have confirmed them.
create or replace function public.apply_to_listing(p_listing_id uuid, p_cover_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  link public.college_link_status;
  l public.listings;
  app uuid;
begin
  if private.my_role() is distinct from 'student' then
    raise exception 'Finish setting up your student account before applying.' using errcode = 'P0001';
  end if;
  select s.college_link_status into link from public.students s where s.profile_id = uid;
  if not found then
    raise exception 'Finish setting up your student account before applying.' using errcode = 'P0001';
  end if;
  if link <> 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
  end if;

  select l2.* into l from public.listings l2 where l2.id = p_listing_id and l2.status = 'live';
  if not found or not private.employer_is_active(l.employer_id) then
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

-- Changes from before: it takes the student's row first, so that two offers accepted at the
-- same moment, or an offer accepted while a placement is logged or the student moves college,
-- run one after the other; and the student's college must have confirmed them.
create or replace function public.accept_offer(p_application_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  link public.college_link_status;
  a public.applications;
  l public.listings;
  employer uuid;
  taken integer;
  placement uuid;
  auto_approve boolean;
begin
  -- Someone who is not a student has no row here and gets the usual answer just below.
  select s.college_link_status into link from public.students s where s.profile_id = uid for no key update;

  select * into a from public.applications where id = p_application_id and student_id = uid for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  if a.status <> 'offered' then
    raise exception 'There is no offer to accept on this application.' using errcode = 'P0001';
  end if;
  if link is distinct from 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
  end if;

  select l2.employer_id into employer from public.listings l2 where l2.id = a.listing_id;
  perform private.require_active_employer(employer, false);

  select * into l from public.listings where id = a.listing_id for update;
  if l.status <> 'live' then
    raise exception 'This placement is no longer open, so the offer cannot be accepted.' using errcode = 'P0001';
  end if;
  taken := private.listing_places_taken(l.id);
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

-- A placement the student arranged themselves: with an employer on T-Placement (by id) or
-- with one that is not (by name and email address). Changes from before:
--   * it takes the student's row first (see accept_offer), and the student's college must
--     have confirmed them;
--   * an employer can be named by id only if it is verified and insured. Every other case,
--     an id that is not an employer's included, gets the same answer;
--   * a name or address made only of spaces or invisible characters counts as missing, and
--     the address has to look like one.
create or replace function public.log_self_found_placement(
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
  link public.college_link_status;
  address text := lower(trim(p_employer_email));
  placement uuid;
begin
  if private.my_role() is distinct from 'student' then
    raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
  end if;
  select s.college_link_status into link from public.students s where s.profile_id = uid for no key update;
  if not found then
    raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
  end if;
  if link <> 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
  end if;
  if p_employer_id is null then
    if private.is_blank(p_employer_name) or private.is_blank(p_employer_email) then
      raise exception 'Give the employer''s name and email address.' using errcode = 'P0001';
    end if;
    if not private.is_valid_email(address) then
      raise exception 'Enter a valid email address.' using errcode = 'P0001';
    end if;
  elsif not private.employer_is_active(p_employer_id) then
    raise exception 'This employer cannot take a placement at the moment.' using errcode = 'P0001';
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
    case when p_employer_id is null and not private.is_blank(p_employer_contact) then trim(p_employer_contact) end,
    case when p_employer_id is null then address end,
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
