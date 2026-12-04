-- What college and DfE staff can see and do follows their membership and their
-- organisation's standing, not a role left on their profile.
--
-- What was wrong:
--   * Several rules looked only at profiles.role. Anyone whose profile said "college" could
--     read every employer's organisation row (with T-Placement's note about it) and every
--     employer's safeguarding lead details, whether or not they were still at a college.
--     A profile that said "dfe" could run the national figures the same way.
--   * A college that T-Placement had suspended carried on as before: its staff read
--     students' records, approved placements, and its admin could switch the college to
--     approving placements automatically.
--   * A college that had said "this student is not ours" (a rejected link) kept reading the
--     student's whole record.
--
-- Now "college staff" and "DfE staff" mean: has the role, is a member of an organisation of
-- that kind, and T-Placement has that organisation as verified. A college sees a student
-- while the link is pending (so that it can answer) or confirmed, and not once it has
-- rejected it. Staff can still put a rejected link right by the student's id.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True if the caller works for a verified organisation of this kind today: they are one of
-- its members and their role matches. With org, it must be that organisation.
create function private.is_current_staff(kind public.organisation_type, org uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and (is_current_staff.org is null or m.organisation_id = is_current_staff.org)
      and o.type = is_current_staff.kind
      and o.status = 'verified'
      and p.role::text = is_current_staff.kind::text
  )
$$;

revoke all on function private.is_current_staff(public.organisation_type, uuid) from public, anon, authenticated;
-- Row-level security policies call it as the signed-in user.
grant execute on function private.is_current_staff(public.organisation_type, uuid) to authenticated;

-- College staff at the student's college, while the college is verified. With
-- require_confirmed false, students whose link is still pending count too (so staff can
-- answer the request). A student whose link the college rejected never counts.
create or replace function private.is_college_staff_for(student uuid, require_confirmed boolean default true)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.students s
    join public.memberships m on m.organisation_id = s.college_id
    join public.organisations o on o.id = s.college_id
    join public.profiles p on p.id = m.user_id
    where s.profile_id = student
      and m.user_id = (select auth.uid())
      and p.role = 'college'
      and o.type = 'college'
      and o.status = 'verified'
      and (
        s.college_link_status = 'confirmed'
        or (not require_confirmed and s.college_link_status = 'pending')
      )
  )
$$;

-- ---------------------------------------------------------------------------
-- Policies that looked only at the role
-- ---------------------------------------------------------------------------

drop policy "See colleges, verified employers and your own organisations" on public.organisations;
create policy "See colleges, verified employers and your own organisations" on public.organisations
  for select to authenticated using (
    type = 'college'
    or private.is_member(id)
    or private.is_admin()
    or (type = 'employer' and (
      status = 'verified'
      or (select private.is_current_staff('college'))
      or exists (select 1 from public.placements p where p.employer_id = organisations.id and p.student_id = (select auth.uid()))
    ))
  );

drop policy "Members, admins and college staff see employer details" on public.employers;
create policy "Members, admins and college staff see employer details" on public.employers
  for select to authenticated using (
    private.is_member(organisation_id) or private.is_admin() or (select private.is_current_staff('college'))
  );

-- A suspended college's admin cannot change its settings (for example to approve
-- placements automatically).
drop policy "College admins edit settings" on public.colleges;
create policy "College admins edit settings" on public.colleges
  for update to authenticated
  using (private.is_org_admin(organisation_id) and private.is_current_staff('college', organisation_id))
  with check (private.is_org_admin(organisation_id) and private.is_current_staff('college', organisation_id));

-- ---------------------------------------------------------------------------
-- Confirming or rejecting a student's link
-- ---------------------------------------------------------------------------

-- Staff at the college the student named say whether the student is theirs. Changes from
-- before:
--   * the staff member must still be at that college, and the college must be verified;
--   * a link the college rejected can be put right here, although the college no longer
--     sees that student's record;
--   * a student with a placement that is waiting, approved or under way cannot be rejected:
--     the placement would be left with no college watching it, so it has to be refused or
--     ended first (the student's row is locked, so an offer accepted at the same moment
--     either lands first and is seen here, or waits and then meets the rejected link);
--   * saying again what the link already says changes nothing and tells nobody;
--   * a missing status is refused, and a student who does not exist gets the same answer
--     as someone else's student.
create or replace function public.set_student_college_link(p_student_id uuid, p_status public.college_link_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  student public.students;
begin
  perform private.require_user();
  if p_status is null or p_status = 'pending' then
    raise exception 'Choose confirmed or rejected.' using errcode = 'P0001';
  end if;
  if not private.is_current_staff('college') then
    raise exception 'Only staff at this student''s college can do that.' using errcode = '42501';
  end if;
  select * into student from public.students s where s.profile_id = p_student_id for update;
  if not found or student.college_id is null
     or not private.is_current_staff('college', student.college_id) then
    raise exception 'Only staff at this student''s college can do that.' using errcode = '42501';
  end if;
  if student.college_link_status = p_status then
    return;
  end if;
  if p_status = 'rejected' and exists (
    select 1 from public.placements p
    where p.student_id = p_student_id and p.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
  ) then
    raise exception 'This student has a placement. Refuse it or end it before you remove them.'
      using errcode = 'P0001';
  end if;

  update public.students set college_link_status = p_status where profile_id = p_student_id;
  perform private.notify(p_student_id, 'college_link_' || p_status::text, '{}');
end;
$$;

-- ---------------------------------------------------------------------------
-- National figures
-- ---------------------------------------------------------------------------

-- Same figures as before. Changes: the caller must be current DfE staff (or a T-Placement
-- admin), not just carry the role; and "live listings" counts what students can see, which
-- means listings of employers that are active (verified, with insurance in date).
create or replace function public.national_placement_stats()
returns table (
  region public.region,
  route_id smallint,
  route_name text,
  live_listings bigint,
  places_available bigint,
  applications bigint,
  students_seeking bigint,
  placements_running bigint,
  placements_complete bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.is_current_staff('dfe') or private.is_admin()) then
    raise exception 'Only DfE users can see national figures.' using errcode = '42501';
  end if;

  return query
  with supply as (
    select l.region, l.route_id, count(*) as live_listings, sum(l.places) as places_available
    from public.listings l
    where l.status = 'live' and private.employer_is_active(l.employer_id)
    group by 1, 2
  ),
  demand as (
    select l.region, l.route_id, count(*) as applications
    from public.applications a
    join public.listings l on l.id = a.listing_id
    group by 1, 2
  ),
  seeking as (
    select o.region, s.route_id, count(*) as students_seeking
    from public.students s
    join public.organisations o on o.id = s.college_id
    where s.college_link_status = 'confirmed'
      and not exists (
        select 1 from public.placements p
        where p.student_id = s.profile_id and p.status in ('approved', 'in_progress', 'paused', 'complete')
      )
    group by 1, 2
  ),
  placed as (
    select coalesce(l.region, eo.region) as region,
           coalesce(l.route_id, s.route_id) as route_id,
           count(*) filter (where p.status in ('approved', 'in_progress', 'paused')) as placements_running,
           count(*) filter (where p.status = 'complete') as placements_complete
    from public.placements p
    join public.students s on s.profile_id = p.student_id
    left join public.listings l on l.id = p.listing_id
    left join public.organisations eo on eo.id = p.employer_id
    group by 1, 2
  ),
  keys as (
    select k.region, k.route_id from supply k
    union select k.region, k.route_id from demand k
    union select k.region, k.route_id from seeking k
    union select k.region, k.route_id from placed k
  )
  select
    k.region,
    k.route_id,
    r.name,
    private.suppress_small(coalesce(su.live_listings, 0)),
    private.suppress_small(coalesce(su.places_available, 0)),
    private.suppress_small(coalesce(d.applications, 0)),
    private.suppress_small(coalesce(se.students_seeking, 0)),
    private.suppress_small(coalesce(pl.placements_running, 0)),
    private.suppress_small(coalesce(pl.placements_complete, 0))
  from keys k
  left join public.routes r on r.id = k.route_id
  left join supply su on su.region is not distinct from k.region and su.route_id is not distinct from k.route_id
  left join demand d on d.region is not distinct from k.region and d.route_id is not distinct from k.route_id
  left join seeking se on se.region is not distinct from k.region and se.route_id is not distinct from k.route_id
  left join placed pl on pl.region is not distinct from k.region and pl.route_id is not distinct from k.route_id
  order by k.region nulls last, r.name nulls last;
end;
$$;
