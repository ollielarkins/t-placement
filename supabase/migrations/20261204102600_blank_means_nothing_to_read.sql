-- "Not empty" means something a person can read (re-check of #33 medium).
--
-- private.is_blank (20261204100200) listed spaces and some invisible characters, and missed
-- others that show as nothing on the page: U+2800 (Braille pattern blank), U+FE0F (a variation
-- selector), U+E0020 (a tag space), U+0085 (next line; Postgres's \s does not match it in a C
-- locale) and more. A safeguarding lead "named" with three Braille blanks passed the
-- verification gate; a reason made of one reached the student, and a college's refusal and an
-- organisation's suspension took one too; organisation names, listing titles and postcodes,
-- and students' names could be made of them; a listing went live with sixty of them as its
-- description. The 50 characters a description needs also counted characters nobody can see.
--
-- What counts as nothing to read is now a rule, written out with escapes so that it can be
-- checked against Unicode's own lists:
--   * white space: Unicode's White_Space characters (spaces, tabs, line breaks, no-break and
--     other spaces). Nothing to read on its own; between words it is a space;
--   * invisible characters: everything Unicode marks Default_Ignorable_Code_Point (zero-width
--     characters, joiners, direction marks, variation selectors, tags, fillers, and the
--     code points kept for more of them), control characters other than white space,
--     noncharacters, and the format characters and blanks that show as nothing (U+2800 Braille
--     pattern blank, U+FFF9..U+FFFB, U+13430..U+1343F, U+16FE4, U+1D159).
-- Everything else is read: letters, digits, punctuation and symbols in any script, accents,
-- emoji (an emoji's variation selector and tags are not counted, the emoji is).
--
--   * private.readable_length(text): the characters of a text a person can read, with the
--     spaces between words; invisible characters and white space at either end not counted.
--   * private.is_blank(text) (same signature, replaced): missing, or nothing to read. Every
--     check that uses it follows at once: names, titles, postcodes, reasons, notes, the
--     safeguarding lead and the verification gate.
--   * A live listing's description needs 50 characters by readable_length (private.check_listing,
--     otherwise as in 20261204102000). Spaces between words count, as before.
-- Values already stored are not checked again; each is checked the next time it is changed.

-- ---------------------------------------------------------------------------
-- What a person can read
-- ---------------------------------------------------------------------------

create function private.readable_length(value text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select pg_catalog.char_length(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(value, '[\u0001-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufdd0-\ufdef\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\ufffe\uffff\U00013430-\U0001343f\U00016fe4\U0001bca0-\U0001bca3\U0001d159\U0001d173-\U0001d17a\U0001fffe-\U0001ffff\U0002fffe-\U0002ffff\U0003fffe-\U0003ffff\U0004fffe-\U0004ffff\U0005fffe-\U0005ffff\U0006fffe-\U0006ffff\U0007fffe-\U0007ffff\U0008fffe-\U0008ffff\U0009fffe-\U0009ffff\U000afffe-\U000affff\U000bfffe-\U000bffff\U000cfffe-\U000cffff\U000dfffe-\U000dffff\U000e0000-\U000e0fff\U000efffe-\U000effff\U000ffffe-\U000fffff\U0010fffe-\U0010ffff]+', '', 'g'),
      '^[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$', '', 'g'))
$$;

comment on function private.readable_length(text) is
  'How many characters of a text a person can read, with the spaces between words: invisible characters (Default_Ignorable_Code_Point, control characters, noncharacters, blanks that show as nothing) and white space at either end are not counted. Null for null.';

revoke all on function private.readable_length(text) from public, anon, authenticated;

create or replace function private.is_blank(value text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select value is null or private.readable_length(value) = 0
$$;

comment on function private.is_blank(text) is
  'True when a text is missing or has nothing a person can read (see private.readable_length).';

revoke all on function private.is_blank(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- A live listing's description: 50 characters a person can read
-- ---------------------------------------------------------------------------

-- As in 20261204102000, with the description measured by private.readable_length.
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

  if private.is_blank(new.description) or private.readable_length(new.description) < 50 then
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
