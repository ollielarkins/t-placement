-- Only T-Placement makes live again a listing it paused (re-check of #10 high).
--
-- Pausing is how T-Placement stops a listing taking students on, including for safeguarding.
-- Offers and acceptances on a paused listing were already refused (20261204100300), but the
-- employer could lift T-Placement's pause in one call: set_listing_status let any member move
-- a paused listing back to live, whoever had paused it. Nothing recorded who had, and nobody
-- was told. Placements already have this rule (placements.paused_by_side: only the side that
-- paused a placement restarts it); listings now have it too.
--
--   * listing_pauses holds the listings T-Placement has paused. Only the employer's members and
--     T-Placement admins read it: what T-Placement does about an employer is not for the
--     students who applied, who see only that the listing is paused. Only set_listing_status
--     writes it.
--   * set_listing_status: a T-Placement admin who pauses a live listing, or a listing the
--     employer had paused, leaves it paused by T-Placement (the employer is told,
--     listing_paused). The employer then cannot make it live again. A T-Placement admin can,
--     which lifts the pause (the employer is told, listing_pause_lifted); the listing must
--     still pass every check a live listing passes. T-Placement still cannot publish a draft or
--     a listing the employer paused.
--   * The employer can still step back: close the listing (or fill it), and edit it while its
--     organisation is verified. The pause goes when the listing stops being paused.
--   * A suspension pauses the employer's live listings as before. Those come back to the
--     employer when it is verified again; a listing T-Placement paused on its own stays paused
--     by T-Placement.

create table public.listing_pauses (
  listing_id uuid primary key references public.listings (id) on delete cascade,
  -- A listing never moves to another employer, so this is always the listing's employer.
  employer_id uuid not null references public.organisations (id) on delete cascade,
  paused_at timestamptz not null default now()
);

comment on table public.listing_pauses is
  'Listings T-Placement has paused. While a listing is here, only T-Placement can make it live again. Written by set_listing_status; read by the employer''s members and T-Placement admins.';

create index listing_pauses_employer_id_idx on public.listing_pauses (employer_id);

alter table public.listing_pauses enable row level security;
revoke all on public.listing_pauses from anon, authenticated;
grant select on public.listing_pauses to authenticated;

create policy "The employer and T-Placement admins see T-Placement's pauses"
  on public.listing_pauses for select to authenticated
  using (private.is_member(employer_id) or private.is_admin());

create trigger audit after insert or update or delete on public.listing_pauses
  for each row execute function private.audit();

-- The audit log finds a row by its id; a pause is found by its listing's.
create or replace function private.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token' end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token' end;
  r jsonb := coalesce(new_row, old_row);
begin
  if tg_op = 'UPDATE' and old_row = new_row then
    return null;
  end if;

  insert into public.audit_log (actor_id, action, table_name, record_id, old_row, new_row)
  values (
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(r ->> 'id', r ->> 'profile_id', r ->> 'organisation_id',
             (r ->> 'user_id') || '/' || (r ->> 'organisation_id'), r ->> 'placement_id', r ->> 'listing_id'),
    old_row,
    new_row
  );
  return null;
end;
$$;

-- The pause belongs to the listing being paused: when the listing is made live again, closed
-- (by the employer, by T-Placement, or because its places were filled), the pause goes.
create function private.end_listing_pause()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'paused' and new.status is distinct from 'paused' then
    delete from public.listing_pauses where listing_id = new.id;
  end if;
  return null;
end;
$$;

revoke all on function private.end_listing_pause() from public, anon, authenticated;

-- No column list (see private.keep_no_statistics): the function looks at the status itself.
create trigger end_listing_pause after update on public.listings
  for each row execute function private.end_listing_pause();

create or replace function public.set_listing_status(p_listing_id uuid, p_status public.listing_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  employer uuid;
  member boolean;
  admin boolean;
  was public.listing_status;
  because_full boolean;
  org_status public.verification_status;
  paused_by_tplacement boolean;
begin
  perform private.require_user();

  -- A listing never moves to another employer, so this first look needs no lock. Someone
  -- who cannot see the listing at all is told it does not exist.
  select l.employer_id into employer from public.listings l where l.id = p_listing_id;
  if employer is null or not private.can_see_listing(p_listing_id) then
    raise exception 'Listing not found.' using errcode = 'P0001';
  end if;
  member := private.is_member(employer);
  admin := private.is_admin();
  if not member and not admin then
    raise exception 'Only the employer can do that.' using errcode = '42501';
  end if;
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;

  -- Going live depends on the organisation being verified. A share lock on the organisation,
  -- taken before the listing's own lock (the order admin_set_organisation_status uses too),
  -- means a suspension at the same moment either lands first and is seen here, or lands
  -- afterwards and pauses this listing with the rest.
  if p_status = 'live' then
    select o.status into org_status from public.organisations o where o.id = employer for share;
  end if;

  -- The listing's lock also orders this call with T-Placement pausing it at the same moment:
  -- whichever comes second sees what the first did.
  select l.status, l.closed_because_full into was, because_full
  from public.listings l where l.id = p_listing_id for no key update;
  if not found then
    raise exception 'Listing not found.' using errcode = 'P0001';
  end if;
  paused_by_tplacement := exists (select 1 from public.listing_pauses lp where lp.listing_id = p_listing_id);

  -- Only the employer publishes a listing, except one T-Placement paused: only T-Placement
  -- makes that live again.
  if p_status = 'live' then
    if paused_by_tplacement and not admin then
      raise exception 'T-Placement has paused this listing. Contact T-Placement to make it live again.'
        using errcode = 'P0001';
    end if;
    if not paused_by_tplacement and not member then
      raise exception 'Only the employer can publish a listing.' using errcode = '42501';
    end if;
  end if;

  if was = 'closed' and p_status = 'closed' and because_full then
    update public.listings set closed_because_full = false where id = p_listing_id;
    if not member then
      perform private.notify_org(employer, 'listing_' || p_status::text,
        jsonb_build_object('listing_id', p_listing_id));
    end if;
    return;
  end if;

  -- T-Placement pausing a listing the employer had paused: the pause is now T-Placement's.
  if was = 'paused' and p_status = 'paused' and admin and not paused_by_tplacement then
    insert into public.listing_pauses (listing_id, employer_id) values (p_listing_id, employer);
    if not member then
      perform private.notify_org(employer, 'listing_paused', jsonb_build_object('listing_id', p_listing_id));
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
    if not member then
      raise exception 'This employer is not verified, so its listing cannot go live.' using errcode = 'P0001';
    end if;
    raise exception 'Listings can only go live once your organisation is verified.' using errcode = 'P0001';
  end if;

  -- check_listing runs the rest of the publishing checks when the status becomes live, and
  -- end_listing_pause removes T-Placement's pause when the listing stops being paused.
  update public.listings set status = p_status where id = p_listing_id;

  if p_status = 'paused' and admin then
    insert into public.listing_pauses (listing_id, employer_id) values (p_listing_id, employer)
    on conflict (listing_id) do nothing;
  end if;

  if not member then
    perform private.notify_org(employer,
      case when p_status = 'live' then 'listing_pause_lifted' else 'listing_' || p_status::text end,
      jsonb_build_object('listing_id', p_listing_id));
  end if;
end;
$$;

-- create or replace keeps the function's owner and grants: callable by authenticated (and
-- service_role), never by anon or PUBLIC.
revoke all on function public.set_listing_status(uuid, public.listing_status) from public, anon;
grant execute on function public.set_listing_status(uuid, public.listing_status) to authenticated, service_role;
