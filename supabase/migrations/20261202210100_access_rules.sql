-- Who can see and change what.
-- Reads are controlled by row-level security. Most status changes are NOT direct table
-- writes: they go through the functions in the workflows migration, which check the
-- rules. Direct writes are only allowed on a few columns, listed in the grants below.

-- ---------------------------------------------------------------------------
-- Helper functions (security definer, so policies can call them without recursion)
-- ---------------------------------------------------------------------------

create function private.my_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid())
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'admin', false)
$$;

create function private.is_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid())
  )
$$;

create function private.is_org_admin(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid()) and m.role = 'admin'
  )
$$;

-- College staff at the student's college. Pending students are visible (so staff can confirm
-- the link); their applications and placements only once the link is confirmed.
create function private.is_college_staff_for(student uuid, require_confirmed boolean default true)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.my_role() = 'college' and exists (
    select 1
    from public.students s
    join public.memberships m on m.organisation_id = s.college_id
    where s.profile_id = student
      and m.user_id = (select auth.uid())
      and (not require_confirmed or s.college_link_status = 'confirmed')
  )
$$;

create function private.can_see_listing(listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.listings l
    join public.organisations o on o.id = l.employer_id
    where l.id = listing
      and (
        (l.status = 'live' and o.status = 'verified')
        or private.is_member(l.employer_id)
        or private.is_admin()
        or exists (
          select 1 from public.applications a
          where a.listing_id = l.id
            and (a.student_id = (select auth.uid()) or private.is_college_staff_for(a.student_id))
        )
      )
  )
$$;

create function private.can_see_application(app uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.applications a
    join public.listings l on l.id = a.listing_id
    where a.id = app
      and (
        a.student_id = (select auth.uid())
        or private.is_member(l.employer_id)
        or private.is_college_staff_for(a.student_id)
        or private.is_admin()
      )
  )
$$;

create function private.can_see_placement(placement uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.placements p
    where p.id = placement
      and (
        p.student_id = (select auth.uid())
        or (p.employer_id is not null and private.is_member(p.employer_id))
        or private.is_college_staff_for(p.student_id)
        or private.is_admin()
      )
  )
$$;

create function private.can_access_thread(thread uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.message_threads t
    where t.id = thread
      and (
        (t.application_id is not null and private.can_see_application(t.application_id))
        or (t.placement_id is not null and private.can_see_placement(t.placement_id))
      )
  )
$$;

-- Names are visible to people who work together on something: yourself, your organisation,
-- your college staff or students, and the people on your applications and placements.
create function private.can_see_profile(target uuid)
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
    -- students see staff at their college
    or exists (
      select 1 from public.students s
      join public.memberships m on m.organisation_id = s.college_id
      where s.profile_id = (select auth.uid()) and m.user_id = target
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
    )
$$;

revoke all on all functions in schema private from public, anon;
grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Grants: nothing for anon except the route list; read for signed-in users
-- (row-level security decides which rows); writes only on named columns.
-- The existing waitlist tables keep their own grants.
-- ---------------------------------------------------------------------------

revoke all on
  public.profiles, public.organisations, public.memberships, public.colleges,
  public.employers, public.routes, public.students, public.documents, public.invitations,
  public.listings, public.applications, public.placements, public.hours_logs,
  public.message_threads, public.messages, public.reports, public.notifications,
  public.audit_log
from anon, authenticated;

grant select on
  public.profiles, public.organisations, public.memberships, public.colleges,
  public.employers, public.routes, public.students, public.documents, public.invitations,
  public.listings, public.applications, public.placements, public.hours_logs,
  public.message_threads, public.messages, public.reports, public.notifications,
  public.audit_log
to authenticated;

grant select on public.routes to anon;

grant update (full_name, preferred_name) on public.profiles to authenticated;
grant update (name, address_line1, address_line2, town, postcode, region, latitude, longitude, website)
  on public.organisations to authenticated;
grant delete on public.memberships to authenticated;
grant update (approval_mode, email_domains) on public.colleges to authenticated;
grant update (sector, size_band, companies_house_number, charity_number,
              safeguarding_lead_name, safeguarding_lead_email, safeguarding_lead_phone)
  on public.employers to authenticated;
grant update (route_id, t_level_subject, year_of_study, phone, postcode, latitude, longitude, needs_notes)
  on public.students to authenticated;
grant insert (organisation_id, kind, storage_path, file_name, expires_on) on public.documents to authenticated;
grant delete on public.documents to authenticated;
grant insert (employer_id, title, description, route_id, subjects, address_line1, town, postcode, region,
              latitude, longitude, remote_mode, places, hours_total, start_date, end_date, pattern,
              closing_date, status)
  on public.listings to authenticated;
grant update (title, description, route_id, subjects, address_line1, town, postcode, region,
              latitude, longitude, remote_mode, places, hours_total, start_date, end_date, pattern,
              closing_date, status)
  on public.listings to authenticated;
grant delete on public.listings to authenticated;
grant insert (thread_id, body) on public.messages to authenticated;
grant insert (placement_id, listing_id, about_user_id, category, body) on public.reports to authenticated;
grant update (read_at) on public.notifications to authenticated;

alter table public.documents alter column uploaded_by set default auth.uid();
alter table public.listings alter column created_by set default auth.uid();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;
alter table public.colleges enable row level security;
alter table public.employers enable row level security;
alter table public.routes enable row level security;
alter table public.students enable row level security;
alter table public.documents enable row level security;
alter table public.invitations enable row level security;
alter table public.listings enable row level security;
alter table public.applications enable row level security;
alter table public.placements enable row level security;
alter table public.hours_logs enable row level security;
alter table public.message_threads enable row level security;
alter table public.messages enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;

-- profiles
create policy "See people you work with" on public.profiles
  for select to authenticated using (private.can_see_profile(id));
create policy "Edit your own name" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- organisations
create policy "See colleges, verified employers and your own organisations" on public.organisations
  for select to authenticated using (
    type = 'college'
    or private.is_member(id)
    or private.is_admin()
    or (type = 'employer' and (
      status = 'verified'
      or private.my_role() = 'college'
      or exists (select 1 from public.placements p where p.employer_id = organisations.id and p.student_id = (select auth.uid()))
    ))
  );
create policy "Organisation admins edit details" on public.organisations
  for update to authenticated using (private.is_org_admin(id)) with check (private.is_org_admin(id));

-- memberships
create policy "See your own organisations' members" on public.memberships
  for select to authenticated using (
    user_id = (select auth.uid()) or private.is_member(organisation_id) or private.is_admin()
  );
create policy "Organisation admins remove other members" on public.memberships
  for delete to authenticated using (private.is_org_admin(organisation_id) and user_id <> (select auth.uid()));

-- colleges
create policy "Anyone signed in sees colleges" on public.colleges
  for select to authenticated using (true);
create policy "College admins edit settings" on public.colleges
  for update to authenticated using (private.is_org_admin(organisation_id))
  with check (private.is_org_admin(organisation_id));

-- employers
create policy "Members, admins and college staff see employer details" on public.employers
  for select to authenticated using (
    private.is_member(organisation_id) or private.is_admin() or private.my_role() = 'college'
  );
create policy "Employer admins edit details" on public.employers
  for update to authenticated using (private.is_org_admin(organisation_id))
  with check (private.is_org_admin(organisation_id));

-- routes
create policy "Anyone sees routes" on public.routes
  for select to anon, authenticated using (true);

-- students
create policy "Students see themselves, colleges see their students" on public.students
  for select to authenticated using (
    profile_id = (select auth.uid())
    or private.is_college_staff_for(profile_id, false)
    or private.is_admin()
  );
create policy "Students edit their own details" on public.students
  for update to authenticated using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- documents
create policy "Members see their documents" on public.documents
  for select to authenticated using (private.is_member(organisation_id) or private.is_admin());
create policy "Members upload documents" on public.documents
  for insert to authenticated with check (private.is_member(organisation_id));
create policy "Members delete unchecked documents" on public.documents
  for delete to authenticated using (private.is_member(organisation_id) and checked_at is null);

-- invitations
create policy "Organisation admins see their invitations" on public.invitations
  for select to authenticated using (
    private.is_org_admin(organisation_id) or invited_by = (select auth.uid()) or private.is_admin()
  );

-- listings
-- The member check is on the row itself so an employer can read back a listing in the same
-- statement that creates it (can_see_listing looks the row up, and a new row isn't visible yet).
create policy "See live listings and your own" on public.listings
  for select to authenticated using (
    private.is_member(employer_id) or private.is_admin() or private.can_see_listing(id)
  );
create policy "Employer members create listings" on public.listings
  for insert to authenticated with check (private.is_member(employer_id));
create policy "Employer members edit listings" on public.listings
  for update to authenticated using (private.is_member(employer_id))
  with check (private.is_member(employer_id));
create policy "Employer members delete drafts" on public.listings
  for delete to authenticated using (private.is_member(employer_id) and status = 'draft');

-- applications, placements, hours: read-only here; changes go through workflow functions
create policy "Student, employer, college and admin see applications" on public.applications
  for select to authenticated using (private.can_see_application(id));
create policy "Student, employer, college and admin see placements" on public.placements
  for select to authenticated using (private.can_see_placement(id));
create policy "Everyone on the placement sees its hours" on public.hours_logs
  for select to authenticated using (private.can_see_placement(placement_id));

-- messages
create policy "Participants see threads" on public.message_threads
  for select to authenticated using (private.can_access_thread(id));
create policy "Participants see messages" on public.messages
  for select to authenticated using (private.can_access_thread(thread_id));
create policy "Participants send messages as themselves" on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid()) and private.can_access_thread(thread_id)
  );

-- reports
create policy "Reporters, admins and the student's college see reports" on public.reports
  for select to authenticated using (
    raised_by = (select auth.uid())
    or private.is_admin()
    or exists (
      select 1 from public.placements p
      where p.id = reports.placement_id and private.is_college_staff_for(p.student_id)
    )
  );
create policy "Anyone signed in reports a concern about something they can see" on public.reports
  for insert to authenticated with check (
    raised_by = (select auth.uid())
    and (placement_id is null or private.can_see_placement(placement_id))
    and (listing_id is null or private.can_see_listing(listing_id))
  );

-- notifications
create policy "See your own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Mark your own notifications read" on public.notifications
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- audit log
create policy "Admins see the audit log" on public.audit_log
  for select to authenticated using (private.is_admin());
