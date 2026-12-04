-- A closed listing stays as it was, a placement keeps the terms that were agreed, and a
-- place that is given up before the placement starts can be filled again.
--
-- What was wrong:
--   * A closed listing could still be edited. After a college had approved a placement the
--     employer could change the listing's title, address and dates, and the college then
--     saw the new values when it looked at the placement. The same was true of a listing
--     that was still live with places left.
--   * The number of places could be lowered below the number of students who had accepted
--     one, lowered to that number without the listing closing, and raised on a closed
--     listing.
--   * When a student cancelled a placement, or the college refused it, the application
--     stayed "accepted" and the listing stayed closed. The place was lost for good: nobody
--     could reopen the listing, and students holding offers could never accept them.
--
-- Now:
--   * nothing about a closed listing can be changed, by anyone, and closed is final at the
--     table itself (with one exception, below);
--   * places cannot go below the number accepted, and a listing whose places are lowered to
--     that number closes, as it would have when the last place was taken;
--   * the placement carries its own copy of where and how the work happens, taken from the
--     listing at the moment the student accepts, so later edits to the advert do not touch
--     what the student accepted and the college approved;
--   * when a placement made from an application is cancelled by the student or refused by
--     the college, the application becomes "withdrawn" (so it no longer counts as a filled
--     place) and, if the listing had closed only because it was full, the listing becomes
--     paused and the employer is told. The employer decides whether to publish it again.
--     A placement that ends early keeps its place: reopening after a placement has gone
--     wrong is a decision for the employer, with a new listing.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

-- True while a listing is closed because every place was taken (rather than closed by the
-- employer or by T-Placement). Only such a listing reopens when a place comes free.
alter table public.listings add column closed_because_full boolean not null default false;

-- What was agreed, copied from the listing when the student accepts. Empty for placements
-- students found themselves.
alter table public.placements
  add column description text,
  add column address_line1 text,
  add column town text,
  add column postcode text,
  add column remote_mode public.remote_mode,
  add column pattern public.placement_pattern;

-- ---------------------------------------------------------------------------
-- The placement keeps the terms
-- ---------------------------------------------------------------------------

create function private.copy_listing_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.listing_id is not null then
    select l.description, l.address_line1, l.town, l.postcode, l.remote_mode, l.pattern
    into new.description, new.address_line1, new.town, new.postcode, new.remote_mode, new.pattern
    from public.listings l
    where l.id = new.listing_id;
  end if;
  return new;
end;
$$;

create trigger copy_listing_terms before insert on public.placements
  for each row execute function private.copy_listing_terms();

-- Placements made before this: the listing as it is now is the best record there is.
update public.placements p
set description = l.description, address_line1 = l.address_line1, town = l.town, postcode = l.postcode,
    remote_mode = l.remote_mode, pattern = l.pattern
from public.listings l
where l.id = p.listing_id;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------

-- The checks on every write to a listing. The publishing checks are as before. New:
--   * a closed listing cannot be changed, and cannot leave "closed" except to reopen as
--     paused when it closed because it was full (free_listing_place below does that);
--   * places cannot go below the number of students who have accepted one;
--   * a listing whose places are lowered to that number closes;
--   * a listing that closes while every place is taken is marked as closed because full.
create or replace function private.check_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  going_live boolean;
  taken integer;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'closed' then
      if new.status <> 'closed'
         and not (new.status = 'paused' and old.closed_because_full and not new.closed_because_full) then
        raise exception 'A listing cannot go from closed to %.', new.status using errcode = 'P0001';
      end if;
      if (new.employer_id, new.title, new.description, new.route_id, new.subjects, new.address_line1, new.town,
          new.postcode, new.region, new.latitude, new.longitude, new.remote_mode, new.places, new.hours_total,
          new.start_date, new.end_date, new.pattern, new.closing_date)
         is distinct from
         (old.employer_id, old.title, old.description, old.route_id, old.subjects, old.address_line1, old.town,
          old.postcode, old.region, old.latitude, old.longitude, old.remote_mode, old.places, old.hours_total,
          old.start_date, old.end_date, old.pattern, old.closing_date) then
        raise exception 'A closed listing cannot be changed.' using errcode = 'P0001';
      end if;
      return new;
    end if;

    if new.places is distinct from old.places then
      taken := private.listing_places_taken(new.id);
      if new.places < taken then
        raise exception '% already accepted a place. Enter % or more.',
          case when taken = 1 then '1 student has' else taken::text || ' students have' end, taken
          using errcode = 'P0001';
      end if;
      if taken > 0 and new.places = taken and new.status in ('live', 'paused') then
        new.status := 'closed';
      end if;
    end if;

    if new.status = 'closed' then
      new.closed_because_full := private.listing_places_taken(new.id) >= new.places;
    end if;
  end if;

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

-- The only way to change a listing's status:
--   draft -> live, live -> paused, paused -> live, live -> closed, paused -> closed.
-- Closed is final. Members of the listing's organisation can make any of these moves.
-- T-Placement admins can pause or close any listing (the organisation is told) but cannot
-- publish one.
-- One change from before: a listing that closed by itself because it was full would reopen
-- (paused) if a place came free. Closing such a listing, by its employer or by T-Placement,
-- now makes it closed for good instead of answering that it is already closed.
create or replace function public.set_listing_status(p_listing_id uuid, p_status public.listing_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  employer uuid;
  member boolean;
  was public.listing_status;
  because_full boolean;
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

  select l.status, l.closed_because_full into was, because_full
  from public.listings l where l.id = p_listing_id for no key update;
  if not found then
    raise exception 'Listing not found.' using errcode = 'P0001';
  end if;
  if was = 'closed' and p_status = 'closed' and because_full then
    update public.listings set closed_because_full = false where id = p_listing_id;
    if not member then
      perform private.notify_org(employer, 'listing_' || p_status::text,
        jsonb_build_object('listing_id', p_listing_id));
    end if;
    return;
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

-- ---------------------------------------------------------------------------
-- A place given up before the placement started
-- ---------------------------------------------------------------------------

-- Runs when a placement is cancelled by the student or refused by the college, whichever
-- function made the change. The application it came from stops counting as a filled place,
-- and a listing that had closed only because it was full becomes paused. It is not put
-- back on show by itself: the employer is told, and publishes it again if the place is
-- still on offer (the publishing checks then run as usual).
create function private.free_listing_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  the_listing uuid;
  the_employer uuid;
begin
  update public.applications a
  set status = 'withdrawn', status_changed_at = now()
  where a.id = new.application_id and a.status = 'accepted'
  returning a.listing_id into the_listing;
  if the_listing is null then
    return null;
  end if;

  update public.listings l
  set status = 'paused', closed_because_full = false
  where l.id = the_listing and l.status = 'closed' and l.closed_because_full
  returning l.employer_id into the_employer;
  if the_employer is not null then
    perform private.notify_org(the_employer, 'listing_reopened', jsonb_build_object('listing_id', the_listing));
  end if;
  return null;
end;
$$;

create trigger free_listing_place after update of status on public.placements
  for each row
  when (new.application_id is not null
        and new.status in ('rejected', 'cancelled')
        and old.status is distinct from new.status)
  execute function private.free_listing_place();

revoke all on function private.copy_listing_terms(), private.free_listing_place()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rows from before
-- ---------------------------------------------------------------------------

update public.applications a
set status = 'withdrawn', status_changed_at = now()
from public.placements p
where p.application_id = a.id and p.status in ('rejected', 'cancelled') and a.status = 'accepted';

update public.listings l
set closed_because_full = true
where l.status = 'closed' and private.listing_places_taken(l.id) >= l.places;
