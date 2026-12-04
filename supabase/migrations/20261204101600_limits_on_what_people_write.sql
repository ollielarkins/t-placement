-- Limits on what people write, and dates that are real days.
--
-- What was wrong:
--   * Most text a person writes had no length limit: an organisation's address, town,
--     postcode and website; an employer's sector, numbers and safeguarding lead; a listing's
--     address and subjects; a student's subject, phone number, postcode and support needs; a
--     college's email domains; the reasons an employer or a college gives the other side; and
--     what a student types about an employer they found themselves. One request stored
--     megabytes (32 MB a value through the API), which other people's pages then loaded: the
--     queue of employers to check, a college's list of its students, an employer's list of
--     the students who applied. The audit log kept a second copy of each.
--   * Where a limit did exist, a function that wrote too much failed on the table, and the
--     error carried the whole row.
--   * Dates took 'infinity', '-infinity' and the year 9999: a listing's dates, a self-found
--     placement's, a date of birth, a document's expiry date.
--   * "Not empty" was tested with trim(), which removes spaces only. An organisation could be
--     called a tab; a listing could be published with a postcode of invisible characters or a
--     description of 80 zero-width spaces; a tab given as a reason, or as a cover note, was
--     kept and shown to the other side.
--
-- Now:
--   * Each of those columns has a check constraint with a limit no lower than the app's own
--     (a list: how many entries, and their total length), and each date column a range.
--   * A trigger on each table refuses first, in plain words (P0001), so a refusal never
--     carries a row, whether the text came straight from a person or through a function.
--   * An organisation's name, a listing's title, a self-found placement's role and what a
--     listing needs before it is published are tested with private.is_blank. A reason or a
--     cover note with nothing readable in it is kept as none.
--
-- The limits, with the app's own where it has one:
--   organisation and listing: first line of the address 200 (app 200), second line 200,
--     town 100 (app 100), postcode 10 (the app stores 8 at most), website 3,000 (the app
--     takes 300 characters, which can grow to about 2,700 once the address is encoded),
--     listing title 150 and description 10,000 (as before), subjects 20 of 150 (app 20 of 150)
--   employer: sector 100 (app 100), Companies House and charity numbers 20 (app 8 and 14),
--     safeguarding lead's name 200 (app 200), email address 254 (app 254), phone 30 (app 30)
--   student: subject 150, phone 30, postcode 10, support needs 3,000
--   college: 20 email domains, 5,060 characters in all
--   reasons on applications and placements 2,000, as on placement_decisions (app 1,000)
--   self-found placement: employer's name and contact 200, email address 254
--   dates: listings and placements 2000 to 2100 (app 2000 to 2100), dates of birth from 1900,
--     documents' and employers' dates 1900 to 2200 (app 1900 to 2200)

-- ---------------------------------------------------------------------------
-- The limits
-- ---------------------------------------------------------------------------

alter table public.organisations
  add constraint organisations_address_line1_length check (char_length(address_line1) <= 200),
  add constraint organisations_address_line2_length check (char_length(address_line2) <= 200),
  add constraint organisations_town_length check (char_length(town) <= 100),
  add constraint organisations_postcode_length check (char_length(postcode) <= 10),
  add constraint organisations_website_length check (char_length(website) <= 3000);

alter table public.employers
  add constraint employers_sector_length check (char_length(sector) <= 100),
  add constraint employers_companies_house_number_length check (char_length(companies_house_number) <= 20),
  add constraint employers_charity_number_length check (char_length(charity_number) <= 20),
  add constraint employers_safeguarding_lead_name_length check (char_length(safeguarding_lead_name) <= 200),
  add constraint employers_safeguarding_lead_email_length check (char_length(safeguarding_lead_email::text) <= 254),
  add constraint employers_safeguarding_lead_phone_length check (char_length(safeguarding_lead_phone) <= 30),
  add constraint employers_dates_real check (
    insurance_expires_on between date '1900-01-01' and date '2200-12-31'
    and risk_assessment_on between date '1900-01-01' and date '2200-12-31'
  );

alter table public.listings
  add constraint listings_address_line1_length check (char_length(address_line1) <= 200),
  add constraint listings_town_length check (char_length(town) <= 100),
  add constraint listings_postcode_length check (char_length(postcode) <= 10),
  add constraint listings_subjects_size check (
    cardinality(subjects) <= 20 and char_length(array_to_string(subjects, '')) <= 3000
  ),
  add constraint listings_dates_real check (
    start_date between date '2000-01-01' and date '2100-12-31'
    and end_date between date '2000-01-01' and date '2100-12-31'
    and closing_date between date '2000-01-01' and date '2100-12-31'
  );

alter table public.students
  add constraint students_t_level_subject_length check (char_length(t_level_subject) <= 150),
  add constraint students_phone_length check (char_length(phone) <= 30),
  add constraint students_postcode_length check (char_length(postcode) <= 10),
  add constraint students_needs_notes_length check (char_length(needs_notes) <= 3000),
  add constraint students_date_of_birth_real check (date_of_birth between date '1900-01-01' and date '2100-12-31');

alter table public.colleges
  add constraint colleges_email_domains_size check (
    cardinality(email_domains) <= 20 and char_length(array_to_string(email_domains, '')) <= 5060
  );

alter table public.applications
  add constraint applications_status_reason_length check (char_length(status_reason) <= 2000);

alter table public.placements
  add constraint placements_invited_employer_name_length check (char_length(invited_employer_name) <= 200),
  add constraint placements_invited_employer_contact_length check (char_length(invited_employer_contact) <= 200),
  add constraint placements_invited_employer_email_length check (char_length(invited_employer_email::text) <= 254),
  add constraint placements_status_reason_length check (char_length(status_reason) <= 2000),
  -- Copied from the listing.
  add constraint placements_description_length check (char_length(description) <= 10000),
  add constraint placements_address_line1_length check (char_length(address_line1) <= 200),
  add constraint placements_town_length check (char_length(town) <= 100),
  add constraint placements_postcode_length check (char_length(postcode) <= 10),
  add constraint placements_dates_real check (
    start_date between date '2000-01-01' and date '2100-12-31'
    and end_date between date '2000-01-01' and date '2100-12-31'
  );

alter table public.documents
  add constraint documents_expires_on_real check (expires_on between date '1900-01-01' and date '2200-12-31');

-- ---------------------------------------------------------------------------
-- Refusals in plain words
-- ---------------------------------------------------------------------------
-- One trigger function for each table that people write to, run before the row is written
-- (and so before the constraints above). Each says what to do, in the app's own words where
-- the app asks the same question. A rule that a row from before could break (a blank name)
-- is checked only when that value is written, so an unrelated change, such as a status,
-- never trips over it. The triggers do not name their columns (update of ...), because a
-- column named by a trigger cannot have its statistics thrown away (keep_no_statistics).

-- Refuses a text longer than `max` characters with `message`.
create function private.refuse_if_longer(value text, max integer, message text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if char_length(value) > max then
    raise exception '%', message using errcode = 'P0001';
  end if;
end;
$$;

create function private.check_organisation_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.name is distinct from old.name) and private.is_blank(new.name) then
    raise exception 'Enter your organisation''s name.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.name, 200, 'Enter a shorter name, 200 characters or fewer.');
  perform private.refuse_if_longer(new.address_line1, 200, 'Enter a shorter first line, 200 characters or fewer.');
  perform private.refuse_if_longer(new.address_line2, 200, 'Enter a shorter second line, 200 characters or fewer.');
  perform private.refuse_if_longer(new.town, 100, 'Enter a shorter town or city name, 100 characters or fewer.');
  perform private.refuse_if_longer(new.postcode, 10, 'Enter a full UK postcode, like SG18 8RH.');
  perform private.refuse_if_longer(new.website, 3000, 'Enter a shorter web address.');
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.organisations
  for each row execute function private.check_organisation_input();

create function private.check_employer_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refuse_if_longer(new.sector, 100, 'Describe what your organisation does in 100 characters or fewer.');
  -- The sizes employers_size_band_check allows.
  if new.size_band not in ('1-9', '10-49', '50-249', '250+') then
    raise exception 'Choose a size from the list.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.companies_house_number, 20, 'Enter a Companies House number, like 01234567 or SC123456.');
  perform private.refuse_if_longer(new.charity_number, 20, 'Enter a registered charity number, like 1234567.');
  perform private.refuse_if_longer(new.safeguarding_lead_name, 200, 'Enter a shorter name, 200 characters or fewer.');
  perform private.refuse_if_longer(new.safeguarding_lead_email::text, 254, 'Enter a shorter email address.');
  perform private.refuse_if_longer(new.safeguarding_lead_phone, 30, 'Enter a shorter phone number, 30 characters or fewer.');
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.employers
  for each row execute function private.check_employer_input();

create function private.check_listing_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.title is distinct from old.title) and private.is_blank(new.title) then
    raise exception 'Enter a title for the listing.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.title, 150, 'Enter a shorter title, 150 characters or fewer.');
  perform private.refuse_if_longer(new.description, 10000, 'Write a shorter description, 10,000 characters or fewer.');
  if cardinality(new.subjects) > 20 then
    raise exception 'List 20 subjects or fewer.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.subjects) as s (subject) where char_length(s.subject) > 150) then
    raise exception 'Keep each subject to 150 characters or fewer.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.address_line1, 200, 'Enter a shorter first line, 200 characters or fewer.');
  perform private.refuse_if_longer(new.town, 100, 'Enter a shorter town or city name, 100 characters or fewer.');
  perform private.refuse_if_longer(new.postcode, 10, 'Enter a full UK postcode, like SG18 8RH.');
  if new.start_date not between date '2000-01-01' and date '2100-12-31'
     or new.end_date not between date '2000-01-01' and date '2100-12-31'
     or new.closing_date not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'Enter dates between 2000 and 2100.' using errcode = 'P0001';
  end if;
  if new.end_date < new.start_date then
    raise exception 'The end date must be on or after the start date.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.listings
  for each row execute function private.check_listing_input();

create function private.check_student_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refuse_if_longer(new.t_level_subject, 150, 'Enter a shorter subject, 150 characters or fewer.');
  perform private.refuse_if_longer(new.phone, 30, 'Enter a shorter phone number, 30 characters or fewer.');
  perform private.refuse_if_longer(new.postcode, 10, 'Enter a full UK postcode, like SG18 8RH.');
  perform private.refuse_if_longer(new.needs_notes, 3000,
    'Write a shorter note about your support needs, 3,000 characters or fewer.');
  if new.date_of_birth not between date '1900-01-01' and date '2100-12-31' then
    raise exception 'Enter a real date of birth.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.students
  for each row execute function private.check_student_input();

create function private.check_application_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refuse_if_longer(new.cover_note, 3000, 'Write a shorter cover note, 3,000 characters or fewer.');
  perform private.refuse_if_longer(new.status_reason, 2000, 'Give a shorter reason, 2,000 characters or fewer.');
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.applications
  for each row execute function private.check_application_input();

create function private.check_placement_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A placement from a listing takes the listing's title, which is checked there.
  if new.source = 'self_found' and (tg_op = 'INSERT' or new.role_title is distinct from old.role_title)
     and private.is_blank(new.role_title) then
    raise exception 'Enter a role title.' using errcode = 'P0001';
  end if;
  perform private.refuse_if_longer(new.role_title, 150, 'Enter a shorter role title, 150 characters or fewer.');
  perform private.refuse_if_longer(new.invited_employer_name, 200, 'Enter a shorter employer name, 200 characters or fewer.');
  perform private.refuse_if_longer(new.invited_employer_contact, 200, 'Enter a shorter contact name, 200 characters or fewer.');
  perform private.refuse_if_longer(new.invited_employer_email::text, 254, 'Enter a shorter email address.');
  perform private.refuse_if_longer(new.status_reason, 2000, 'Give a shorter reason, 2,000 characters or fewer.');
  if new.start_date not between date '2000-01-01' and date '2100-12-31'
     or new.end_date not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'Enter dates between 2000 and 2100.' using errcode = 'P0001';
  end if;
  if new.end_date < new.start_date then
    raise exception 'The end date must be on or after the start date.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.placements
  for each row execute function private.check_placement_input();

-- The reasons the college and the student give, kept apart from the employer's
-- (20261204101300). The table's own limit was already 2,000 characters.
create function private.check_decision_input()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refuse_if_longer(new.reason, 2000, 'Give a shorter reason, 2,000 characters or fewer.');
  return new;
end;
$$;

create trigger check_input
  before insert or update on public.placement_decisions
  for each row execute function private.check_decision_input();

revoke all on function private.refuse_if_longer(text, integer, text), private.check_organisation_input(),
  private.check_employer_input(), private.check_listing_input(), private.check_student_input(),
  private.check_application_input(), private.check_placement_input(), private.check_decision_input()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- "Not empty" means something a person can read
-- ---------------------------------------------------------------------------

-- What a listing needs before it is published. As 20261204100600 wrote it, except that a
-- description or a postcode of spaces, tabs or invisible characters counts as none.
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

-- The employer moves an application on. As 20261204100200 wrote it, except that a reason with
-- nothing readable in it is kept as none (a tab was kept, and shown to the student).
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
  set status = p_status,
      status_reason = case when not private.is_blank(p_reason) then pg_catalog.btrim(p_reason, E' \t\n\r') end,
      status_changed_at = now()
  where id = a.id;

  perform private.notify(a.student_id, 'application_' || p_status::text,
    jsonb_build_object('application_id', a.id));
end;
$$;

-- The student applies. As 20261204101000 wrote it, except that a cover note with nothing
-- readable in it is kept as none.
create or replace function public.apply_to_listing(p_listing_id uuid, p_cover_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  link public.college_link_status;
  l public.listings;
  app uuid;
begin
  if private.my_role() is distinct from 'student' then
    raise exception 'Finish setting up your student account before applying.' using errcode = 'P0001';
  end if;
  select s.college_link_status into link from public.students s where s.profile_id = uid;
  if not found then
    raise exception 'Finish setting up your student account before applying.' using errcode = 'P0001';
  end if;
  if link <> 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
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
  values (p_listing_id, uid,
          case when not private.is_blank(p_cover_note) then pg_catalog.btrim(p_cover_note, E' \t\n\r') end)
  returning id into app;

  perform private.notify_org(l.employer_id, 'new_application',
    jsonb_build_object('application_id', app, 'listing_id', p_listing_id));
  return app;
end;
$$;

-- The student logs a placement they found themselves. As 20261204101000 wrote it, except
-- that dates the wrong way round are refused in plain words before they are compared with
-- the student's other placements (which failed with a database error).
create or replace function public.log_self_found_placement(
  p_role_title text,
  p_start_date date,
  p_end_date date,
  p_employer_id uuid default null,
  p_employer_name text default null,
  p_employer_contact text default null,
  p_employer_email text default null,
  p_hours_target integer default 315
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  link public.college_link_status;
  address text := lower(trim(p_employer_email));
  placement uuid;
begin
  if private.my_role() is distinct from 'student' then
    raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
  end if;
  select s.college_link_status into link from public.students s where s.profile_id = uid for no key update;
  if not found then
    raise exception 'Finish setting up your student account first.' using errcode = 'P0001';
  end if;
  if link <> 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
  end if;
  if p_employer_id is null then
    if private.is_blank(p_employer_name) or private.is_blank(p_employer_email) then
      raise exception 'Give the employer''s name and email address.' using errcode = 'P0001';
    end if;
    if not private.is_valid_email(address) then
      raise exception 'Enter a valid email address.' using errcode = 'P0001';
    end if;
  elsif not private.employer_is_active(p_employer_id) then
    raise exception 'This employer cannot take a placement at the moment.' using errcode = 'P0001';
  end if;
  -- Before the dates are compared with other placements, which needs them the right way round.
  -- (The table refuses dates outside 2000 to 2100 itself.)
  if p_end_date < p_start_date then
    raise exception 'The end date must be on or after the start date.' using errcode = 'P0001';
  end if;
  if private.has_overlapping_placement(uid, p_start_date, p_end_date) then
    raise exception 'You already have a placement for these dates.' using errcode = 'P0001';
  end if;

  insert into public.placements (
    student_id, employer_id, source, role_title, invited_employer_name, invited_employer_contact,
    invited_employer_email, start_date, end_date, hours_target
  ) values (
    uid, p_employer_id, 'self_found', p_role_title,
    case when p_employer_id is null then trim(p_employer_name) end,
    case when p_employer_id is null and not private.is_blank(p_employer_contact) then trim(p_employer_contact) end,
    case when p_employer_id is null then address end,
    p_start_date, p_end_date, coalesce(p_hours_target, 315)
  )
  returning id into placement;

  perform private.notify_college_of(uid, 'placement_awaiting_approval', jsonb_build_object('placement_id', placement));
  if p_employer_id is not null then
    perform private.notify_org(p_employer_id, 'self_found_placement_logged', jsonb_build_object('placement_id', placement));
  end if;
  return placement;
end;
$$;
