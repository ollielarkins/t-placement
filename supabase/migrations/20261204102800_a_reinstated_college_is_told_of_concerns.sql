-- A college is told of the concerns raised while it was suspended (re-check new problem new-02,
-- low).
--
-- A concern about a placement raised while the student's college is suspended goes to
-- T-Placement only, since a suspended college cannot read concerns (20261204101700). When
-- T-Placement verified the college again, its staff could read the concern but were never told
-- of it: a college was told when a concern was raised, or when it confirmed a student
-- (private.tell_college_of_earlier_concerns), and not when it became verified again. The same
-- gap #35 closed for a student confirmed later.
--
-- Now:
--   * When a college becomes verified again, each member of its staff is told of the concerns on
--     its confirmed students' placements that they have not been told of (report_raised, as
--     before; once per person per concern; never the person a concern names or the one who
--     raised it). Concerns they were told of before the suspension are not sent again.
--   * private.notify_report_raised (otherwise as in 20261204101700) share-locks the college's
--     row while it looks at whether the college is verified, so a concern raised at the moment
--     the college is verified again reaches its staff once, whichever comes first.

-- ---------------------------------------------------------------------------
-- When a concern is raised
-- ---------------------------------------------------------------------------

-- As in 20261204101700, with the college's row share-locked before its status is read.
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
  college_status public.verification_status;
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
  -- The college's row is share-locked too: T-Placement verifying the college again at the
  -- same moment either comes first, and the college is told here, or waits for this concern
  -- and tells the college itself (tell_reinstated_college_of_concerns).
  select o.status into college_status from public.organisations o where o.id = college for share;
  if college_status is distinct from 'verified' then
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

-- ---------------------------------------------------------------------------
-- When a college is verified again
-- ---------------------------------------------------------------------------

create function private.tell_reinstated_college_of_concerns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, 'report_raised', pg_catalog.jsonb_build_object('report_id', r.id, 'category', r.category)
  from public.students s
  join public.placements pl on pl.student_id = s.profile_id
  join public.reports r on r.placement_id = pl.id
  join public.memberships m on m.organisation_id = new.id
  join public.profiles p on p.id = m.user_id and p.role = 'college'
  where s.college_id = new.id
    and s.college_link_status = 'confirmed'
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

revoke all on function private.tell_reinstated_college_of_concerns() from public, anon, authenticated;

create trigger tell_reinstated_college_of_concerns after update of status on public.organisations
  for each row when (new.type = 'college' and new.status = 'verified' and old.status is distinct from 'verified')
  execute function private.tell_reinstated_college_of_concerns();
