-- Notifications for new messages and for concerns, so that neither sits unseen.

-- ---------------------------------------------------------------------------
-- New messages
-- ---------------------------------------------------------------------------

-- At most one unread "new message" notification per person per thread. The index is what
-- makes this hold when two messages arrive at the same moment.
create unique index notifications_one_unread_per_thread
  on public.notifications (user_id, (payload ->> 'thread_id'))
  where kind = 'message_received' and read_at is null;

-- Tell the other people on the thread, never the sender. Who is "on the thread":
--   * the student, and the members of the employer organisation (when the employer is on
--     T-Placement);
--   * for a placement thread, the staff of the student's college, as with every other
--     placement notification;
--   * college staff on an application thread, and T-Placement admins on any thread, only
--     once they have written on it themselves. They can read every thread they have access
--     to, and telling them about every message between every student and employer would bury
--     the notifications that need them.
-- College staff are only ever included while the college has confirmed the student, which
-- is also the condition for them to read the thread. The payload names the thread and its
-- application or placement, not the message.
create function private.notify_message_received()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  thread public.message_threads;
  the_student uuid;
  the_employer uuid;
  details jsonb;
begin
  select * into thread from public.message_threads t where t.id = new.thread_id;
  if thread.application_id is not null then
    select a.student_id, l.employer_id into the_student, the_employer
    from public.applications a
    join public.listings l on l.id = a.listing_id
    where a.id = thread.application_id;
    details := jsonb_build_object('thread_id', thread.id, 'application_id', thread.application_id);
  else
    select p.student_id, p.employer_id into the_student, the_employer
    from public.placements p
    where p.id = thread.placement_id;
    details := jsonb_build_object('thread_id', thread.id, 'placement_id', thread.placement_id);
  end if;

  -- In a fixed order, so two messages on one thread at the same moment cannot deadlock on
  -- the index above. A person who already has an unread notification for this thread is
  -- skipped.
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'message_received', details
  from (
    select the_student as user_id
    union
    select m.user_id
    from public.memberships m
    where m.organisation_id = the_employer
    union
    select m.user_id
    from public.students s
    join public.memberships m on m.organisation_id = s.college_id
    join public.profiles p on p.id = m.user_id and p.role = 'college'
    where s.profile_id = the_student
      and s.college_link_status = 'confirmed'
      and (
        thread.placement_id is not null
        or exists (
          select 1 from public.messages earlier
          where earlier.thread_id = thread.id and earlier.sender_id = m.user_id
        )
      )
    union
    select p.id
    from public.profiles p
    where p.role = 'admin'
      and exists (
        select 1 from public.messages earlier
        where earlier.thread_id = thread.id and earlier.sender_id = p.id
      )
  ) r
  where r.user_id is not null
    and r.user_id is distinct from new.sender_id
  order by r.user_id
  on conflict do nothing;

  return new;
end;
$$;

create trigger notify_message_received after insert on public.messages
  for each row execute function private.notify_message_received();

-- ---------------------------------------------------------------------------
-- Concerns
-- ---------------------------------------------------------------------------

-- A concern goes to every T-Placement admin and, when it is about a placement, to the staff
-- of the student's college (once the college has confirmed the student, which is also when
-- they can read the report). The person who raised it is not told about their own report,
-- and neither is the person it is about. The payload is the report's id and category only:
-- the text stays in the report, behind its own access rules.
create function private.notify_report_raised()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'report_raised', jsonb_build_object('report_id', new.id, 'category', new.category)
  from (
    select p.id as user_id
    from public.profiles p
    where p.role = 'admin'
    union
    select m.user_id
    from public.placements pl
    join public.students s on s.profile_id = pl.student_id
    join public.memberships m on m.organisation_id = s.college_id
    join public.profiles p on p.id = m.user_id and p.role = 'college'
    where pl.id = new.placement_id
      and s.college_link_status = 'confirmed'
  ) r
  where r.user_id is distinct from new.raised_by
    and r.user_id is distinct from new.about_user_id
  order by r.user_id;

  return new;
end;
$$;

create trigger notify_report_raised after insert on public.reports
  for each row execute function private.notify_report_raised();

revoke all on function private.notify_message_received(), private.notify_report_raised()
  from public, anon, authenticated;
