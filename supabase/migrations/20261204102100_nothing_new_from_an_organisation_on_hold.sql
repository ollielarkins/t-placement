-- An organisation that T-Placement has stopped writes nothing its students read (re-check
-- of #6 high).
--
-- Suspending an employer is how T-Placement stops it reaching students. Its messages were
-- already refused (20261204100300), but an employer on hold could still put its own words in
-- front of the students it had dealings with, three other ways:
--   * by editing a listing they had applied to or been placed from (a student who applied
--     goes on reading the listing whatever its status, also after being turned down);
--   * by editing its own row in organisations (a placed student and college staff read it);
--   * by its members changing their own names (shown to the students they work with).
-- The staff of a suspended college could do the same with the college's row (which everyone
-- signed in reads) and with their names (which the college's students read).
--
-- "On hold" means T-Placement has stopped an organisation it had let in: it is suspended; or
-- it is rejected or pending again after it had been verified. An employer that has never been
-- verified has no students (they apply only to the listings of active employers), and goes on
-- editing its details until they are checked. Colleges and DfE are set up verified by
-- T-Placement, so for them any other status means they were stopped.
--
-- While an organisation is on hold its members cannot change:
--   * its row in organisations (a new name keeps the answer it already had once checked:
--     check_organisation_identity runs first);
--   * the content of its listings that have been published (a draft is seen by nobody outside
--     the organisation, so drafts can still be made and changed);
--   * their own names.
-- They can still step back, as before: pause or close a listing, turn an applicant down with a
-- reason, pause or end a placement with a reason, leave. They can still look after what
-- T-Placement needs to see again: the employer's safeguarding lead and other details on the
-- employers row (which students do not read) and its documents. T-Placement admins and
-- trusted roles (no auth.uid()) are not held.
--
-- Not changed: what an organisation on hold reads (its threads, applications and placements),
-- as decided when its messages were closed.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The rule for one organisation row's values, so that a trigger on organisations can apply it
-- to the row as it was.
create function private.on_hold(
  p_status public.verification_status,
  p_type public.organisation_type,
  p_verified_at timestamptz
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status is distinct from 'verified'
    and (p_status = 'suspended' or p_type is distinct from 'employer' or p_verified_at is not null)
$$;

create function private.organisation_on_hold(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organisations o
    where o.id = org and private.on_hold(o.status, o.type, o.verified_at)
  )
$$;

revoke all on function
  private.on_hold(public.verification_status, public.organisation_type, timestamptz),
  private.organisation_on_hold(uuid)
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The organisation's own row
-- ---------------------------------------------------------------------------

-- Everything a member can write is compared, not a list of columns, so a column granted to
-- members later is held too. The columns left out are written only by T-Placement and the
-- database (status and verification, the note, the creator, the times).
create function private.check_organisation_on_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept constant text[] := array['id', 'type', 'status', 'status_note', 'verified_at', 'verified_by',
                                'created_by', 'created_at', 'updated_at'];
begin
  if (select auth.uid()) is null or private.is_admin()
     or not private.on_hold(old.status, old.type, old.verified_at) then
    return new;
  end if;
  if (to_jsonb(new) - kept) is distinct from (to_jsonb(old) - kept) then
    raise exception 'Your organisation''s details cannot be changed while it is not verified. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- No column list: a column named by a trigger cannot have its statistics thrown away again
-- (private.keep_no_statistics). The name sorts after check_organisation_identity, so a new
-- name for an organisation that has been checked keeps that trigger's answer.
create trigger check_organisation_on_hold before update on public.organisations
  for each row execute function private.check_organisation_on_hold();

-- ---------------------------------------------------------------------------
-- Listings that have been published
-- ---------------------------------------------------------------------------

-- Status changes (pausing, closing, a place coming free, a suspension pausing the listing)
-- are not content and stay possible: they are left out of the comparison with the columns
-- only the database writes.
create function private.check_listing_on_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  kept constant text[] := array['status', 'closed_because_full', 'published_at', 'created_by', 'updated_at'];
begin
  if old.status = 'draft' or (select auth.uid()) is null or private.is_admin()
     or not private.organisation_on_hold(old.employer_id) then
    return new;
  end if;
  if (to_jsonb(new) - kept) is distinct from (to_jsonb(old) - kept) then
    raise exception 'Your listings cannot be changed while your organisation is not verified. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Runs after check_listing (names sort that way), so it sees the row as that trigger left it.
create trigger check_listing_on_hold before update on public.listings
  for each row execute function private.check_listing_on_hold();

-- ---------------------------------------------------------------------------
-- Members' names
-- ---------------------------------------------------------------------------

create function private.check_profile_on_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.full_name, new.preferred_name) is not distinct from (old.full_name, old.preferred_name)
     or (select auth.uid()) is null or private.is_admin() then
    return new;
  end if;
  if exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.user_id = new.id and private.on_hold(o.status, o.type, o.verified_at)
  ) then
    raise exception 'You cannot change your name while your organisation is not verified. Contact T-Placement.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Runs after check_input, so a blank or too long name keeps its own answer.
create trigger check_profile_on_hold before update on public.profiles
  for each row execute function private.check_profile_on_hold();

revoke all on function
  private.check_organisation_on_hold(), private.check_listing_on_hold(), private.check_profile_on_hold()
from public, anon, authenticated;
