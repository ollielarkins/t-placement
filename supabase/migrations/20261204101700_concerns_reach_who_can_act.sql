-- Concerns reach the people who can act on them, name only people involved, and can be
-- dealt with.
--
-- What was wrong:
--   * A concern could name anyone as the person it is about (reports.about_user_id): someone
--     with nothing to do with the placement, or a T-Placement admin. Because the person a
--     concern names is never told of it (and cannot read it, 20261204100100), naming an admin
--     on a placement's concern kept that admin from hearing about it; with one admin, nobody at
--     T-Placement would have. The foreign key also told anyone whether an id belonged to a
--     person.
--   * The student's college was told of a concern only if it had confirmed the student at the
--     moment the concern was raised. A concern raised while the student was waiting for the
--     college was never sent to it, even after it confirmed the student and could read it.
--     A college that T-Placement had suspended was told, though it could not read the concern.
--   * Nothing could change a concern's status (open, investigating, closed): there was no
--     function for it and nobody may update the table, so every concern stayed open for good.
--
-- Now:
--   * A concern on a placement can name the student, someone at the employer or someone at the
--     student's college; one on a listing, someone at the employer or a student who applied, if
--     the reporter can see that application; one with neither, a T-Placement admin (a concern
--     about T-Placement itself) or someone the reporter deals with. Anyone else, or an id that is
--     nobody's, is refused in the same words before the foreign key is reached. Someone who
--     cannot see the placement or listing is left to the insert policy, as before.
--   * So on a placement or a listing, every T-Placement admin is always told. The one admin who
--     is not told is the admin a concern is about, which can only be a concern with no
--     placement or listing; the other admins are.
--   * The college is told when it may read the concern: at once if it has confirmed the student
--     and is verified, otherwise when it confirms the student (each member of staff once per
--     concern). The student's row is share-locked while the concern is routed, so a
--     confirmation at the same moment cannot fall between the two.
--   * admin_set_report_status(report, status): T-Placement admins mark a concern as being looked
--     at, closed or open again. The admin a concern is about cannot, and is told it is not there.

-- ---------------------------------------------------------------------------
-- Who a concern can name
-- ---------------------------------------------------------------------------

-- Whether a concern on this placement and/or listing (both may be null) can name this person.
-- Evaluated for the person raising the concern (auth.uid()); trusted roles skip the parts that
-- depend on what the reporter can see.
create function private.may_be_named_in_concern(person uuid, placement uuid, listing uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when placement is null and listing is null then
      exists (select 1 from public.profiles p where p.id = person and p.role = 'admin')
      or case
           when (select auth.uid()) is null then exists (select 1 from public.profiles p where p.id = person)
           else private.can_see_profile(person)
         end
    else
      exists (
        select 1 from public.placements p
        where p.id = placement
          and (
            p.student_id = person
            or exists (
              select 1 from public.memberships m
              where m.organisation_id = p.employer_id and m.user_id = person
            )
            or exists (
              select 1 from public.students s
              join public.memberships m on m.organisation_id = s.college_id
              join public.profiles pr on pr.id = m.user_id and pr.role = 'college'
              where s.profile_id = p.student_id and m.user_id = person
            )
          )
      )
      or exists (
        select 1 from public.listings l
        where l.id = listing
          and (
            exists (
              select 1 from public.memberships m
              where m.organisation_id = l.employer_id and m.user_id = person
            )
            or exists (
              select 1 from public.applications a
              where a.listing_id = l.id and a.student_id = person
                and ((select auth.uid()) is null or private.can_see_application(a.id))
            )
          )
      )
  end
$$;

create function private.check_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.about_user_id is null then
    return new;
  end if;
  -- Someone who cannot see the placement or listing is refused by the insert policy. Answering
  -- them here first would tell them who is involved in it.
  if (select auth.uid()) is not null and (
    (new.placement_id is not null and not private.can_see_placement(new.placement_id))
    or (new.listing_id is not null and not private.can_see_listing(new.listing_id))
  ) then
    return new;
  end if;
  if not private.may_be_named_in_concern(new.about_user_id, new.placement_id, new.listing_id) then
    raise exception 'Name someone involved in what you are reporting, or leave the name out.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Before the row is written, so before the foreign key on about_user_id is checked.
create trigger check_report before insert on public.reports
  for each row execute function private.check_report();

-- ---------------------------------------------------------------------------
-- Who is told
-- ---------------------------------------------------------------------------

-- As 20261203090500 wrote it, except that the college is told only when it may read the
-- concern (confirmed student, verified college), the student's row is share-locked first, and
-- a notification never stops a concern being raised.
create or replace function private.notify_report_raised()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  student uuid;
  college uuid;
  link public.college_link_status;
begin
  -- Every T-Placement admin but the one who raised it. The admin a concern is about cannot
  -- read it and is not told; that can only be a concern with no placement or listing
  -- (private.check_report), and the other admins are told.
  insert into public.notifications (user_id, kind, payload)
  select p.id, 'report_raised', jsonb_build_object('report_id', new.id, 'category', new.category)
  from public.profiles p
  where p.role = 'admin'
    and p.id is distinct from new.raised_by
    and p.id is distinct from new.about_user_id
  order by p.id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received' do nothing;

  select pl.student_id into student from public.placements pl where pl.id = new.placement_id;
  if student is null then
    return new;
  end if;
  -- A confirmation made at the same moment either comes first, and the college is told here,
  -- or waits for this concern and tells the college itself (tell_college_of_earlier_concerns).
  select s.college_id, s.college_link_status into college, link
  from public.students s where s.profile_id = student
  for share;
  if link is distinct from 'confirmed' then
    return new;
  end if;

  insert into public.notifications (user_id, kind, payload)
  select m.user_id, 'report_raised', jsonb_build_object('report_id', new.id, 'category', new.category)
  from public.memberships m
  join public.profiles p on p.id = m.user_id and p.role = 'college'
  join public.organisations o on o.id = m.organisation_id and o.status = 'verified'
  where m.organisation_id = college
    and m.user_id is distinct from new.raised_by
    and m.user_id is distinct from new.about_user_id
  order by m.user_id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received' do nothing;

  return new;
end;
$$;

-- When a college confirms a student (or a student is confirmed at a new college), its staff
-- are told of the concerns on the student's placements that they have not been told of: the
-- ones raised while the student was waiting for it. Each member of staff once per concern,
-- never the person a concern names or the one who raised it.
create function private.tell_college_of_earlier_concerns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.college_link_status is distinct from 'confirmed'
     or (old.college_link_status = 'confirmed' and old.college_id is not distinct from new.college_id) then
    return null;
  end if;

  insert into public.notifications (user_id, kind, payload)
  select m.user_id, 'report_raised', jsonb_build_object('report_id', r.id, 'category', r.category)
  from public.reports r
  join public.placements pl on pl.id = r.placement_id
  join public.organisations o on o.id = new.college_id and o.status = 'verified'
  join public.memberships m on m.organisation_id = o.id
  join public.profiles p on p.id = m.user_id and p.role = 'college'
  where pl.student_id = new.profile_id
    and m.user_id is distinct from r.raised_by
    and m.user_id is distinct from r.about_user_id
    and not exists (
      select 1 from public.notifications n
      where n.user_id = m.user_id and n.kind = 'report_raised' and n.payload ->> 'report_id' = r.id::text
    )
  order by m.user_id, r.created_at
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received' do nothing;
  return null;
end;
$$;

-- No column list or condition: a column named by a trigger cannot have its statistics thrown
-- away again (private.keep_no_statistics).
create trigger tell_college_of_earlier_concerns after update on public.students
  for each row execute function private.tell_college_of_earlier_concerns();

revoke all on function private.may_be_named_in_concern(uuid, uuid, uuid), private.check_report(),
  private.tell_college_of_earlier_concerns()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Dealing with a concern
-- ---------------------------------------------------------------------------

-- A T-Placement admin marks a concern as being looked at, closed, or open again. handled_by
-- and handled_at say who last took it on or closed it, and when; reopening clears them.
-- Asking for the status it already has changes nothing.
create function public.admin_set_report_status(p_report_id uuid, p_status public.report_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  r public.reports;
begin
  if not private.is_admin() then
    raise exception 'Only T-Placement admins can do that.' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  select * into r from public.reports where id = p_report_id for update;
  -- The admin a concern is about never deals with it, and cannot read it.
  if not found or r.about_user_id = uid then
    raise exception 'Concern not found.' using errcode = 'P0001';
  end if;
  if r.status = p_status then
    return;
  end if;

  update public.reports
  set status = p_status,
      handled_by = case when p_status = 'open' then null else uid end,
      handled_at = case when p_status = 'open' then null else now() end
  where id = r.id;
end;
$$;

revoke all on function public.admin_set_report_status(uuid, public.report_status) from public, anon;
grant execute on function public.admin_set_report_status(uuid, public.report_status) to authenticated, service_role;
