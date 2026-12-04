-- Hours that can be trusted.
--
-- What was wrong:
--   * review_hours confirmed whatever was stored when it ran. A student could send a day
--     again with more hours after the employer had opened the page (the row keeps its id),
--     and the employer's "Confirm" then confirmed a number it had never seen. Confirmed
--     hours cannot be changed.
--   * Hours could be queried after a placement had ended, when the student can no longer
--     send them again, and a confirmation could carry a note: a way of writing to the
--     student after the conversation about the placement was closed.
--   * An employer that was suspended, rejected or still pending, or whose insurance had
--     run out, could still confirm hours (the hours part of an employer acting while it is
--     not active).
--   * A day could be logged for any date back to the placement's start date, which is the
--     listing's and may be long past, or for any date at all when the placement has no
--     dates: a placement approved today took 27 back-dated days and was marked complete
--     within the minute, and one with no dates took 1 January 1900 and '-infinity'.
--   * A missing date or number of hours, or p_confirm left out, got past the checks: the
--     first two failed on the table with the whole row in the error, the last recorded a
--     query with no note. A day could be queried again and again, each time telling the
--     student.
--   * review_hours answered "Hours not found." for a made-up id and "Only the employer can
--     confirm these hours." for a real one, to anyone.
--
-- Now:
--   * To confirm, the reviewer says how many hours they are confirming
--     (p_expected_hours). If the stored hours differ, nothing is confirmed. A query may say
--     the same, and is refused the same way. A confirmation keeps no note.
--   * Hours are queried only while the placement is in progress or paused, and a day only
--     once until the student sends it again. Hours can still be confirmed after the
--     placement ends, so that a student does not lose the last days they logged.
--   * An employer's members confirm or query hours only while the employer is active
--     (verified, with checked insurance in date). The hours wait until it is.
--   * A day is logged only from the day the college approved the placement (and within the
--     placement's dates, as before), and the table takes no date that is not a real day.
--   * Missing values and notes over 1,000 characters are refused in plain words before
--     anything is written.
--   * Someone who cannot see the placement is told "Hours not found." either way.
--
-- Lock order: placement, then organisation, then the day's hours.

alter table public.hours_logs
  add constraint hours_logs_work_date_check
  check (work_date >= date '2020-01-01' and work_date <= date '2100-01-01');
alter table public.hours_logs
  add constraint hours_logs_review_note_check check (char_length(review_note) <= 1000);

-- The student logs a day's hours, or sends a day again before it is confirmed. As
-- 20261202210200 wrote it, with the checks above. The placement is locked against being
-- ended at the same moment; the lock is shared, so it does not hold up anyone else's reads
-- or another day's hours.
create or replace function public.log_hours(
  p_placement_id uuid,
  p_work_date date,
  p_hours numeric,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  existing public.hours_logs;
  log_id uuid;
  day_hours numeric := round(p_hours, 2);
  day_note text := case when not private.is_blank(p_note) then pg_catalog.btrim(p_note, E' \t\n\r') end;
begin
  if p_work_date is null or p_hours is null then
    raise exception 'Give the date and the number of hours.' using errcode = 'P0001';
  end if;
  select * into p from public.placements where id = p_placement_id and student_id = uid for share;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  if p.status <> 'in_progress' then
    raise exception 'Hours can only be logged while a placement is in progress.' using errcode = 'P0001';
  end if;
  if not (day_hours > 0 and day_hours <= 12) then
    raise exception 'Hours for one day must be more than 0 and no more than 12.' using errcode = 'P0001';
  end if;
  if char_length(day_note) > 1000 then
    raise exception 'Write a shorter note, 1,000 characters or fewer.' using errcode = 'P0001';
  end if;
  if p_work_date > current_date then
    raise exception 'You cannot log hours for a future date.' using errcode = 'P0001';
  end if;
  -- Nothing counts before the college said yes. (A placement always has that date by the
  -- time it is in progress; the day it was created stands in if it somehow does not.)
  if p_work_date < coalesce(p.college_decided_at, p.created_at)::date then
    raise exception 'You cannot log hours for a day before your college approved the placement.' using errcode = 'P0001';
  end if;
  if (p.start_date is not null and p_work_date < p.start_date)
     or (p.end_date is not null and p_work_date > p.end_date) then
    raise exception 'That date is outside the placement.' using errcode = 'P0001';
  end if;

  select * into existing from public.hours_logs where placement_id = p.id and work_date = p_work_date for update;
  if found then
    if existing.status = 'confirmed' then
      raise exception 'Hours for that day are already confirmed.' using errcode = 'P0001';
    end if;
    update public.hours_logs set
      hours = day_hours, note = day_note, status = 'submitted',
      reviewed_by = null, reviewed_at = null, review_note = null
    where id = existing.id
    returning id into log_id;
  else
    insert into public.hours_logs (placement_id, work_date, hours, note, submitted_by)
    values (p.id, p_work_date, day_hours, day_note, uid)
    returning id into log_id;
  end if;

  return log_id;
end;
$$;

-- The employer (or, for a placement with an employer that is not on T-Placement, the
-- student's college) confirms a day's hours or asks the student to check them. Replaces the
-- three-argument function of 20261202210200: p_expected_hours is new. A call without it
-- still reaches this function and is told what is missing. p_note is what the student is
-- asked; a confirmation keeps none.
drop function public.review_hours(uuid, boolean, text);

create function public.review_hours(
  p_hours_log_id uuid,
  p_confirm boolean,
  p_note text default null,
  p_expected_hours numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  on_placement uuid;
  h public.hours_logs;
  p public.placements;
  note_given text := case when not private.is_blank(p_note) then pg_catalog.btrim(p_note, E' \t\n\r') end;
begin
  -- One answer for hours that do not exist and hours on a placement the caller cannot see.
  select hl.placement_id into on_placement from public.hours_logs hl where hl.id = p_hours_log_id;
  if on_placement is null or not private.can_see_placement(on_placement) then
    raise exception 'Hours not found.' using errcode = 'P0001';
  end if;
  -- The placement first, so that it cannot end while its hours are being queried.
  select * into p from public.placements where id = on_placement for share;
  if not found then
    raise exception 'Hours not found.' using errcode = 'P0001';
  end if;

  if not (
    (p.employer_id is not null and private.is_member(p.employer_id))
    or (p.employer_id is null and private.is_college_staff_for(p.student_id))
  ) then
    raise exception 'Only the employer can confirm these hours.' using errcode = '42501';
  end if;
  if p_confirm is null then
    raise exception 'Choose whether to confirm the hours or ask the student to check them.' using errcode = 'P0001';
  end if;
  if not p_confirm and char_length(note_given) > 1000 then
    raise exception 'Write a shorter note, 1,000 characters or fewer.' using errcode = 'P0001';
  end if;
  -- Then the employer: what it says about hours counts only while it is active. This waits
  -- for a suspension being made at the same moment.
  if p.employer_id is not null then
    perform private.require_active_employer(p.employer_id, true);
  end if;
  -- Then the day itself, so that the student cannot change it in between.
  select * into h from public.hours_logs where id = p_hours_log_id for update;
  if not found then
    raise exception 'Hours not found.' using errcode = 'P0001';
  end if;

  if h.status = 'confirmed' then
    raise exception 'These hours are already confirmed.' using errcode = 'P0001';
  end if;
  if p_confirm and p_expected_hours is null then
    raise exception 'Say how many hours you are confirming.' using errcode = 'P0001';
  end if;
  if p_expected_hours is not null and round(p_expected_hours, 2) is distinct from h.hours then
    raise exception 'These hours have changed since you opened the page. Check them and try again.' using errcode = 'P0001';
  end if;
  if not p_confirm then
    -- The student can only send hours again while the placement is running.
    if p.status not in ('in_progress', 'paused') then
      raise exception 'Hours can only be queried while a placement is in progress or paused.' using errcode = 'P0001';
    end if;
    if h.status = 'queried' then
      raise exception 'These hours have already been queried.' using errcode = 'P0001';
    end if;
    if note_given is null then
      raise exception 'Say what needs checking.' using errcode = 'P0001';
    end if;
  end if;

  update public.hours_logs set
    status = case when p_confirm then 'confirmed'::public.hours_status else 'queried'::public.hours_status end,
    reviewed_by = uid, reviewed_at = now(),
    review_note = case when p_confirm then null else note_given end
  where id = h.id;

  perform private.notify(p.student_id, case when p_confirm then 'hours_confirmed' else 'hours_queried' end,
    jsonb_build_object('placement_id', p.id, 'hours_log_id', h.id));
end;
$$;

revoke all on function public.review_hours(uuid, boolean, text, numeric) from public, anon;
grant execute on function public.review_hours(uuid, boolean, text, numeric) to authenticated, service_role;
