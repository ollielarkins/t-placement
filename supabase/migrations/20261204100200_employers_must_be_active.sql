-- An employer takes students only while it is active: verified by T-Placement, with checked
-- insurance that has not run out. And nothing new happens on a listing that is not live.
--
-- Until now "verified" was looked at once, when a listing went live. After that an employer
-- that had been suspended or rejected, or whose insurance had run out, could still
-- shortlist, make offers, have offers accepted (and approved automatically at a college set
-- to approve verified employers), start placements, and restart a placement the college had
-- paused. Offers could be made and accepted on a listing T-Placement had paused or closed.
--
-- Now every one of those steps checks the employer at the moment it happens:
--   * a listing is visible to students, and open for applications, only while its employer
--     is active;
--   * shortlisting and offering need an active employer; an offer also needs a live listing
--     with a place still free;
--   * accepting an offer needs an active employer and a listing that is still live;
--   * a college can only approve a placement with an employer on T-Placement while that
--     employer is active;
--   * starting or restarting a placement needs an active employer, whoever asks;
--   * a placement the college paused can only be restarted by the college.
-- Rejecting an application or a placement, pausing and ending early always stay possible:
-- stepping back is never blocked.
--
-- When an employer stops being verified, the staff of each college with a student placed
-- there are told. A function for a daily job suspends employers whose insurance has run
-- out; nothing above depends on that job having run.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True when a text is missing or holds nothing a person could read: only spaces, tabs,
-- line breaks or invisible characters (a zero-width space passes a plain "is it empty?"
-- test and shows as nothing on the page).
create function private.is_blank(value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select value is null
    or value !~ '[^\s ­͏؜ᅟᅠ ឴឵᠋-᠎ -‏ -  -⁯　ㅤ﻿ﾠ]'
$$;

-- An employer is active while T-Placement has it as verified and it has a checked
-- insurance document that has not run out. The other things verification needs (a
-- safeguarding lead, a checked risk assessment) cannot lapse once given.
create function private.employer_is_active(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organisations o
    where o.id = org and o.type = 'employer' and o.status = 'verified'
  )
  and exists (
    select 1 from public.documents d
    where d.organisation_id = org and d.kind = 'insurance'
      and d.checked_at is not null and d.expires_on >= current_date
  )
$$;

-- Stops the step unless the employer is active. The share lock on the organisation makes
-- this wait for a suspension that is being made at the same moment, and then see it. Lock
-- order everywhere: application or placement first, then organisation, then listing.
-- "own" chooses the wording: for the employer's own members, or for a student or college.
create function private.require_active_employer(org uuid, own boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_status public.verification_status;
begin
  select o.status into org_status
  from public.organisations o
  where o.id = org and o.type = 'employer'
  for share;

  if org_status is distinct from 'verified' then
    if own then
      raise exception 'You cannot do that while your organisation is not verified.' using errcode = 'P0001';
    end if;
    raise exception 'This employer is not verified at the moment.' using errcode = 'P0001';
  end if;
  if not private.employer_is_active(org) then
    if own then
      raise exception 'You cannot do that until T-Placement has checked your insurance and it has not run out.'
        using errcode = 'P0001';
    end if;
    raise exception 'This employer''s insurance has run out.' using errcode = 'P0001';
  end if;
end;
$$;

-- How many of a listing's places are taken.
create function private.listing_places_taken(listing uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.applications a
  where a.listing_id = listing and a.status = 'accepted'
$$;

revoke all on function
  private.is_blank(text), private.employer_is_active(uuid),
  private.require_active_employer(uuid, boolean), private.listing_places_taken(uuid)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------

-- Same as before, except that a live listing is only shown while its employer is active.
create or replace function private.can_see_listing(listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.listings l
    where l.id = listing
      and (
        (l.status = 'live' and private.employer_is_active(l.employer_id))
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

-- Same as before, except that "verified" is now "active": a listing cannot go live, or be
-- edited while live, once the employer's insurance has run out.
create or replace function private.check_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  going_live boolean;
begin
  if new.status <> 'live' then
    return new;
  end if;
  going_live := tg_op = 'INSERT' or old.status <> 'live';

  if not exists (
    select 1 from public.organisations o where o.id = new.employer_id and o.status = 'verified'
  ) then
    if going_live then
      raise exception 'Listings can only go live once your organisation is verified.' using errcode = 'P0001';
    end if;
    raise exception 'Listings can only be live while your organisation is verified.' using errcode = 'P0001';
  end if;
  if not private.employer_is_active(new.employer_id) then
    if going_live then
      raise exception 'Listings can only go live once T-Placement has checked your insurance and it has not run out.'
        using errcode = 'P0001';
    end if;
    raise exception 'Listings can only be live while your insurance is in date.' using errcode = 'P0001';
  end if;

  if char_length(btrim(new.description, E' \t\n\r')) < 50 then
    if going_live then
      raise exception 'Add a description of at least 50 characters before publishing.' using errcode = 'P0001';
    end if;
    raise exception 'A live listing needs a description of at least 50 characters.' using errcode = 'P0001';
  end if;

  if new.route_id is null or coalesce(btrim(new.postcode), '') = '' or new.start_date is null then
    if going_live then
      raise exception 'Add a route, postcode and start date before publishing.' using errcode = 'P0001';
    end if;
    raise exception 'A live listing needs a route, postcode and start date.' using errcode = 'P0001';
  end if;

  if new.closing_date is not null and new.closing_date < current_date
     and (going_live or new.closing_date is distinct from old.closing_date) then
    raise exception 'The closing date has already passed.' using errcode = 'P0001';
  end if;

  if going_live then
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------

-- Same as before, except that the employer must be active, not just verified.
create or replace function public.apply_to_listing(p_listing_id uuid, p_cover_note text default null)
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

-- Employers move applications on: shortlist, offer or reject (with a reason the student sees).
-- Changes from before:
--   * shortlisting and offering need an active employer;
--   * an offer needs a live listing with a place still free;
--   * someone who cannot see the application is told it was not found, whether or not it
--     exists; someone who can see it but is not the employer is told only the employer can;
--   * a missing status, or a reason made of spaces or invisible characters, is refused.
create or replace function public.set_application_status(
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
  l public.listings;
begin
  perform private.require_user();
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if not private.can_see_application(p_application_id) then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  select a2.* into a from public.applications a2 where a2.id = p_application_id for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  select l2.* into l from public.listings l2 where l2.id = a.listing_id;
  if not private.is_member(l.employer_id) then
    raise exception 'Only the employer can do that.' using errcode = '42501';
  end if;

  if not (
    (p_status = 'shortlisted' and a.status = 'applied')
    or (p_status = 'offered' and a.status in ('applied', 'shortlisted'))
    or (p_status = 'rejected' and a.status in ('applied', 'shortlisted', 'offered'))
  ) then
    raise exception 'An application cannot go from % to %.', a.status, p_status using errcode = 'P0001';
  end if;
  if p_status = 'rejected' and private.is_blank(p_reason) then
    raise exception 'Give the student a reason.' using errcode = 'P0001';
  end if;

  if p_status in ('shortlisted', 'offered') then
    perform private.require_active_employer(l.employer_id, true);
  end if;
  if p_status = 'offered' then
    select l2.* into l from public.listings l2 where l2.id = a.listing_id;
    if l.status <> 'live' then
      raise exception 'You can only make an offer while the listing is live.' using errcode = 'P0001';
    end if;
    if private.listing_places_taken(l.id) >= l.places then
      raise exception 'All places on this listing have been filled.' using errcode = 'P0001';
    end if;
  end if;

  update public.applications
  set status = p_status, status_reason = nullif(trim(p_reason), ''), status_changed_at = now()
  where id = a.id;

  perform private.notify(a.student_id, 'application_' || p_status::text,
    jsonb_build_object('application_id', a.id));
end;
$$;

-- The student accepts an offer. This creates the placement, which then waits for college
-- approval. Changes from before: the employer must be active and the listing still live.
-- A placement is therefore only ever approved automatically with an active employer.
create or replace function public.accept_offer(p_application_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  a public.applications;
  l public.listings;
  employer uuid;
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

-- ---------------------------------------------------------------------------
-- Placements
-- ---------------------------------------------------------------------------

-- Which side paused a placement ('employer' or 'college'), while it is paused. A placement
-- the college paused can only be restarted by the college.
alter table public.placements
  add column paused_by_side text check (paused_by_side in ('employer', 'college'));

-- College approval. Nothing starts without it. Changes from before:
--   * a placement with an employer on T-Placement can only be approved while that employer
--     is active (it can always be rejected);
--   * someone who cannot see the placement is told it was not found, whether or not it exists;
--   * a missing decision, or a reason made of spaces or invisible characters, is refused.
create or replace function public.decide_placement(p_placement_id uuid, p_approve boolean, p_reason text default null)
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
  if p_approve is null then
    raise exception 'Choose whether to approve the placement.' using errcode = 'P0001';
  end if;
  if not private.can_see_placement(p_placement_id) then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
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
  if not p_approve and private.is_blank(p_reason) then
    raise exception 'Give the student a reason.' using errcode = 'P0001';
  end if;
  if p_approve and p.employer_id is not null then
    perform private.require_active_employer(p.employer_id, false);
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
-- Changes from before:
--   * starting or restarting needs the employer to be active (when it is on T-Placement),
--     whoever asks;
--   * a placement the college paused can only be restarted by the college;
--   * someone who cannot see the placement is told it was not found, whether or not it
--     exists, and learns nothing about its status;
--   * a missing status, or a reason made of spaces or invisible characters, is refused.
create or replace function public.set_placement_status(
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
  is_employer boolean;
  is_college boolean;
  is_staff boolean;
  allowed boolean;
begin
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if not private.can_see_placement(p_placement_id) then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  select * into p from public.placements where id = p_placement_id for update;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;

  is_student := p.student_id = uid;
  is_employer := p.employer_id is not null and private.is_member(p.employer_id);
  is_college := private.is_college_staff_for(p.student_id);
  is_staff := is_employer or is_college;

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
  if p_status in ('paused', 'ended_early') and private.is_blank(p_reason) then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  if p_status = 'in_progress' then
    if p.status = 'paused' and p.paused_by_side = 'college' and not is_college then
      raise exception 'The college paused this placement, so only the college can restart it.' using errcode = 'P0001';
    end if;
    if p.employer_id is not null then
      perform private.require_active_employer(p.employer_id, is_employer);
    end if;
  end if;

  update public.placements
  set status = p_status,
      status_reason = coalesce(nullif(trim(p_reason), ''), status_reason),
      paused_by_side = case
        when p_status = 'paused' then case when is_college then 'college' else 'employer' end
      end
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
-- Telling colleges when an employer stops being verified
-- ---------------------------------------------------------------------------

-- Whatever changes the status (a T-Placement admin, the daily insurance job, a trusted
-- database role), the staff of every college with a student in a live placement at the
-- employer are told, once per placement. Only staff who can see the placement: the
-- college has confirmed the student. The payload names the placement and the employer.
create function private.tell_colleges_employer_not_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, 'placement_employer_suspended',
         jsonb_build_object('placement_id', pl.id, 'organisation_id', new.id)
  from public.placements pl
  join public.students s on s.profile_id = pl.student_id
  join public.memberships m on m.organisation_id = s.college_id
  join public.profiles pr on pr.id = m.user_id
  where pl.employer_id = new.id
    and pl.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
    and s.college_link_status = 'confirmed'
    and pr.role = 'college'
  order by m.user_id, pl.id;
  return null;
end;
$$;

revoke all on function private.tell_colleges_employer_not_verified() from public, anon, authenticated;

create trigger tell_colleges_employer_not_verified after update of status on public.organisations
  for each row
  when (new.type = 'employer' and old.status = 'verified' and new.status in ('suspended', 'rejected'))
  execute function private.tell_colleges_employer_not_verified();

-- ---------------------------------------------------------------------------
-- Insurance that has run out
-- ---------------------------------------------------------------------------

-- For a daily job: suspends every verified employer that no longer has checked insurance
-- in date, pauses its live listings and tells its members (and, through the trigger above,
-- the colleges with students placed there). Returns how many employers it suspended.
-- T-Placement verifies the employer again once a new certificate has been checked.
create function private.suspend_employers_without_insurance()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  suspended integer := 0;
begin
  for org in
    select o.id from public.organisations o
    where o.type = 'employer' and o.status = 'verified' and not private.employer_is_active(o.id)
    order by o.id
    for no key update
  loop
    update public.organisations
    set status = 'suspended',
        status_note = 'Your insurance has run out. Upload your new certificate so that T-Placement can check it.'
    where id = org;
    update public.listings set status = 'paused' where employer_id = org and status = 'live';
    perform private.notify_org(org, 'organisation_suspended', jsonb_build_object('organisation_id', org));
    suspended := suspended + 1;
  end loop;
  return suspended;
end;
$$;

revoke all on function private.suspend_employers_without_insurance() from public, anon, authenticated;

-- Run it a little after midnight every day where the scheduler (pg_cron) is switched on.
-- Where it is not, the job has to be scheduled by hand once pg_cron is enabled:
--   select cron.schedule('suspend-employers-without-insurance', '10 0 * * *',
--                        'select private.suspend_employers_without_insurance()');
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('suspend-employers-without-insurance', '10 0 * * *',
                          'select private.suspend_employers_without_insurance()');
  end if;
end;
$$;
