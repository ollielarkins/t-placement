-- A person can be deleted (#47 low).
--
-- Nobody could ever be deleted. messages.sender_id and reports.raised_by were "on delete set
-- null" on columns that are not null, so the set-null always failed, and ten other keys at
-- profiles had no delete action, so anyone who had ever uploaded a document, made a listing,
-- sent an invitation, verified an employer, confirmed hours or handled a concern held their
-- own row in place. Deleting an account (T-Placement does it through Auth, which deletes the
-- auth.users row; the profile goes with it) was refused by a foreign key.
--
-- Now every key at profiles says what happens:
--   * What is only the person's goes with them, as before: their profile, memberships,
--     notifications, and a student's record with its applications, placements, hours and
--     conversations.
--   * Records other people rely on stay, with the link to the person set to null: the
--     messages they wrote (still marked with the side that wrote them), the concerns they
--     raised or handled (as before, those that name them), the organisation they set up or
--     verified, the documents they uploaded or checked (still checked: a check is its date),
--     the listings they made, the hours they submitted or confirmed (as before, the decisions
--     they made on placements).
--   * The invitations they sent go with them. A missing sender means T-Placement put the
--     invitation there (private.invitation_stands), so a sender's invitation must never be left
--     without one. The invitations they accepted go too: each holds their email address and
--     nothing else needs it once they have joined.
--
-- A new message or concern still needs the person who wrote it: only a deletion leaves one
-- without. Signed-in users never could leave it out (it is filled in from auth.uid() and the
-- insert policies check it); trusted roles now get plain words instead of the column's check.
--
-- A deletion is a trusted act with no one signed in, so the rules that stop people leaving an
-- organisation without an admin do not apply to it (private.keep_an_admin already returns for
-- that case). One rule did stand in the way: a live listing is re-checked on every change, so
-- a listing whose employer had since been suspended could not lose its creator. A change to
-- nothing but the creator is now let through.
--
-- Not changed here: audit_log keeps the copies of rows it made (actor_id is not a key). How
-- long those are kept is a retention decision for T-Placement, not a key.

-- ---------------------------------------------------------------------------
-- The person who wrote it, when they are deleted
-- ---------------------------------------------------------------------------

alter table public.messages alter column sender_id drop not null;
alter table public.reports alter column raised_by drop not null;

alter table public.organisations
  drop constraint organisations_created_by_fkey,
  add constraint organisations_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null,
  drop constraint organisations_verified_by_fkey,
  add constraint organisations_verified_by_fkey
    foreign key (verified_by) references public.profiles (id) on delete set null;

alter table public.documents
  drop constraint documents_uploaded_by_fkey,
  add constraint documents_uploaded_by_fkey
    foreign key (uploaded_by) references public.profiles (id) on delete set null,
  drop constraint documents_checked_by_fkey,
  add constraint documents_checked_by_fkey
    foreign key (checked_by) references public.profiles (id) on delete set null;

alter table public.listings
  drop constraint listings_created_by_fkey,
  add constraint listings_created_by_fkey
    foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.hours_logs
  drop constraint hours_logs_submitted_by_fkey,
  add constraint hours_logs_submitted_by_fkey
    foreign key (submitted_by) references public.profiles (id) on delete set null,
  drop constraint hours_logs_reviewed_by_fkey,
  add constraint hours_logs_reviewed_by_fkey
    foreign key (reviewed_by) references public.profiles (id) on delete set null;

alter table public.reports
  drop constraint reports_handled_by_fkey,
  add constraint reports_handled_by_fkey
    foreign key (handled_by) references public.profiles (id) on delete set null;

alter table public.invitations
  drop constraint invitations_invited_by_fkey,
  add constraint invitations_invited_by_fkey
    foreign key (invited_by) references public.profiles (id) on delete cascade,
  drop constraint invitations_accepted_by_fkey,
  add constraint invitations_accepted_by_fkey
    foreign key (accepted_by) references public.profiles (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- A new message or concern still needs the person who wrote it
-- ---------------------------------------------------------------------------

create function private.check_message_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sender_id is null then
    raise exception 'A message needs the person who wrote it.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function private.check_report_author()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.raised_by is null then
    raise exception 'A concern needs the person who raised it.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.check_message_author(), private.check_report_author()
  from public, anon, authenticated;

-- Named to run before the other checks on insert (triggers run in name order).
create trigger check_author before insert on public.messages
  for each row execute function private.check_message_author();
create trigger check_author before insert on public.reports
  for each row execute function private.check_report_author();

-- ---------------------------------------------------------------------------
-- A listing whose creator is deleted
-- ---------------------------------------------------------------------------

-- As in 20261204101600, with a change to nothing but created_by let through first.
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
    -- Only the link to the person who made it changed: they were deleted (on delete set null).
    -- Nothing about the listing changed, so there is nothing to check, whatever state the
    -- listing or its employer is in.
    if (to_jsonb(new) - 'created_by' - 'updated_at') = (to_jsonb(old) - 'created_by' - 'updated_at') then
      return new;
    end if;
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

  if private.is_blank(new.description) or char_length(btrim(new.description, E' \t\n\r')) < 50 then
    if going_live then
      raise exception 'Add a description of at least 50 characters before publishing.' using errcode = 'P0001';
    end if;
    raise exception 'A live listing needs a description of at least 50 characters.' using errcode = 'P0001';
  end if;

  if new.route_id is null or private.is_blank(new.postcode) or new.start_date is null then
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
