-- Listings: one way to change a listing's status, checks that hold for as long as a listing
-- is live, and a safe summary of the students an employer is dealing with.

-- ---------------------------------------------------------------------------
-- Listing status
-- ---------------------------------------------------------------------------

-- Status is no longer written directly. New listings start as drafts (the column default)
-- and every change goes through set_listing_status below, so a closed listing stays closed
-- and nobody skips a step.
revoke insert (status), update (status) on public.listings from authenticated;

-- The publishing checks used to run only at the moment a listing went live, so a live
-- listing could then be edited into something that would never have been published (an
-- empty description, no start date). They now run on every write while the listing is live.
-- The closing date is only checked when the listing goes live or the date itself is edited:
-- a listing whose closing date passes naturally can still have a typo fixed.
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

-- The only way to change a listing's status:
--   draft -> live, live -> paused, paused -> live, live -> closed, paused -> closed.
-- Closed is final. Members of the listing's organisation can make any of these moves.
-- T-Placement admins can pause or close any listing (the organisation is told) but cannot
-- publish one.
create function public.set_listing_status(p_listing_id uuid, p_status public.listing_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  employer uuid;
  member boolean;
  was public.listing_status;
  org_status public.verification_status;
begin
  perform private.require_user();

  -- A listing never moves to another employer, so this first look needs no lock. Someone
  -- who cannot see the listing at all is told it does not exist.
  select l.employer_id into employer from public.listings l where l.id = p_listing_id;
  if employer is null or not private.can_see_listing(p_listing_id) then
    raise exception 'Listing not found.' using errcode = 'P0001';
  end if;
  member := private.is_member(employer);
  if not member and not private.is_admin() then
    raise exception 'Only the employer can do that.' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if p_status = 'live' and not member then
    raise exception 'Only the employer can publish a listing.' using errcode = '42501';
  end if;

  -- Going live depends on the organisation being verified. A share lock on the organisation,
  -- taken before the listing's own lock (the order admin_set_organisation_status uses too),
  -- means a suspension at the same moment either lands first and is seen here, or lands
  -- afterwards and pauses this listing with the rest.
  if p_status = 'live' then
    select o.status into org_status from public.organisations o where o.id = employer for share;
  end if;

  select l.status into was from public.listings l where l.id = p_listing_id for no key update;
  if not found then
    raise exception 'Listing not found.' using errcode = 'P0001';
  end if;
  if was = p_status then
    raise exception 'This listing is already %.',
      case when p_status = 'draft' then 'a draft' else p_status::text end using errcode = 'P0001';
  end if;
  if not (
    (was = 'draft' and p_status = 'live')
    or (was = 'live' and p_status in ('paused', 'closed'))
    or (was = 'paused' and p_status in ('live', 'closed'))
  ) then
    raise exception 'A listing cannot go from % to %.', was, p_status using errcode = 'P0001';
  end if;
  if p_status = 'live' and org_status is distinct from 'verified' then
    raise exception 'Listings can only go live once your organisation is verified.' using errcode = 'P0001';
  end if;

  -- check_listing runs the rest of the publishing checks when the status becomes live.
  update public.listings set status = p_status where id = p_listing_id;

  if not member then
    perform private.notify_org(employer, 'listing_' || p_status::text,
      jsonb_build_object('listing_id', p_listing_id));
  end if;
end;
$$;

revoke all on function public.set_listing_status(uuid, public.listing_status) from public, anon;
grant execute on function public.set_listing_status(uuid, public.listing_status) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- What an employer may know about a student
-- ---------------------------------------------------------------------------

-- Employers cannot read the students table (it holds dates of birth, contact details and
-- support needs). This returns the little they do need, and nothing else: which college,
-- route and subject, for students who have applied to one of their listings or have a
-- placement with them (the same students whose names they can already see). The college is
-- only named once the college has confirmed the student is theirs; until then it is the
-- student's own unchecked claim, so it is left empty.
create function public.employer_student_summaries()
returns table (student_id uuid, college_name text, route_name text, t_level_subject text)
language sql
stable
security definer
set search_path = ''
as $$
  with my_employers as (
    select m.organisation_id
    from public.memberships m
    join public.employers e on e.organisation_id = m.organisation_id
    where m.user_id = (select auth.uid())
  ),
  my_students as (
    select a.student_id
    from public.applications a
    join public.listings l on l.id = a.listing_id
    where l.employer_id in (select me.organisation_id from my_employers me)
    union
    select p.student_id
    from public.placements p
    where p.employer_id in (select me.organisation_id from my_employers me)
  )
  select s.profile_id,
         case when s.college_link_status = 'confirmed' then c.name end,
         r.name,
         s.t_level_subject
  from my_students mine
  join public.students s on s.profile_id = mine.student_id
  left join public.organisations c on c.id = s.college_id
  left join public.routes r on r.id = s.route_id
$$;

revoke all on function public.employer_student_summaries() from public, anon;
grant execute on function public.employer_student_summaries() to authenticated, service_role;
