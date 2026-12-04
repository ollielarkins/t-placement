-- A message or a concern needs something a person can read (confirmation round, #49 low).
--
-- messages.body and reports.body only had to be at least one character long
-- (char_length(body) >= 1), and check_message and check_report never asked whether that
-- character could be read. So a message of one space, a zero-width space or three Braille
-- pattern blanks went to the student, who was told of it (message_received), and a
-- safeguarding concern with nothing in it went to T-Placement and the college. The same as #33
-- (an answer met by characters that show as nothing), on two columns that finding did not list.
--
-- Now both are refused as a blank answer is elsewhere (private.is_blank, 20261204102600: only
-- white space, or characters that show as nothing), whoever sends them, T-Placement and the
-- database's own trusted roles included:
--   * a message: P0001 "Write a message." (the words the app's message form uses);
--   * a concern: P0001 "Say what happened." (the words the app's concern form uses).
-- The check comes first, before anything about the thread, placement or listing is looked at,
-- so the answer is the same whether or not the sender can see them. Words with white space or
-- invisible characters around them are kept as they were written. Messages and concerns
-- already saved are not changed.
--
-- The other columns that must not be empty were looked at too: names, titles, postcodes, the
-- reasons for decisions and status notes already use private.is_blank. documents.file_name
-- does not, and is left: only the organisation's members and T-Placement read it, the app
-- always writes a name ending in .pdf, .jpg or .png, and it shows "document" for a name with
-- nothing to read in it (cleanFileName).

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------

-- As in 20261204101000, with a message that has nothing to read in it refused first.
create or replace function private.check_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  thread public.message_threads;
  the_student uuid;
  the_employer uuid;
  application_status public.application_status;
  placement_status public.placement_status;
  placement_source public.placement_source;
begin
  if private.is_blank(new.body) then
    raise exception 'Write a message.' using errcode = 'P0001';
  end if;
  if uid is null or private.is_admin() or not private.can_access_thread(new.thread_id) then
    return new;
  end if;
  select * into thread from public.message_threads t where t.id = new.thread_id;
  if thread.application_id is not null then
    select a.status, a.student_id, l.employer_id, p.status
      into application_status, the_student, the_employer, placement_status
    from public.applications a
    join public.listings l on l.id = a.listing_id
    left join public.placements p on p.application_id = a.id
    where a.id = thread.application_id;
  else
    select p.status, p.student_id, p.employer_id, p.source
      into placement_status, the_student, the_employer, placement_source
    from public.placements p
    where p.id = thread.placement_id;
  end if;
  if application_status in ('rejected', 'withdrawn')
     or placement_status in ('rejected', 'cancelled', 'ended_early') then
    raise exception 'This conversation is closed.' using errcode = 'P0001';
  end if;
  if uid = the_student
     and the_employer is not null
     and placement_source = 'self_found'
     and placement_status = 'awaiting_approval' then
    raise exception 'You can write here once your college has approved this placement.' using errcode = 'P0001';
  end if;
  if the_employer is not null
     and (uid = the_student or private.is_member(the_employer))
     and not exists (
       select 1 from public.students s
       where s.profile_id = the_student and s.college_link_status = 'confirmed'
     ) then
    raise exception 'This conversation is on hold until the student''s college has confirmed them.'
      using errcode = 'P0001';
  end if;
  if uid is distinct from the_student
     and the_employer is not null
     and private.is_member(the_employer)
     and not exists (
       select 1 from public.organisations o where o.id = the_employer and o.status = 'verified'
     ) then
    raise exception 'Your organisation cannot send messages while it is not verified.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.check_message() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Concerns
-- ---------------------------------------------------------------------------

-- As in 20261204101700, with a concern that has nothing to read in it refused first.
create or replace function private.check_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blank(new.body) then
    raise exception 'Say what happened.' using errcode = 'P0001';
  end if;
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

revoke all on function private.check_report() from public, anon, authenticated;
