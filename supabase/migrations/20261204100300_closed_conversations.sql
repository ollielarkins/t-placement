-- A conversation that is over takes no more messages, and an employer that is not verified
-- cannot write to students.
--
-- Until now a message was accepted on any thread its sender could read, for ever. An
-- employer could go on writing to a 16-year-old it had turned down, or whose placement had
-- been refused, cancelled or ended early, and the student could go on writing back. An
-- employer that T-Placement had suspended could still write to every student it had ever
-- dealt with. Each message also made a fresh notification for the other side.
--
-- Now a thread is closed, to everyone except T-Placement admins, once
--   * its application is rejected or withdrawn, or
--   * its placement is rejected, cancelled or ended early (and with it the thread of the
--     application the placement came from).
-- A completed placement's thread stays open. Reading is unchanged: everyone who could read
-- a thread still can.
--
-- And a member of an employer organisation can only write while that organisation is
-- verified. The student, the college and T-Placement can still write on those threads.
--
-- Someone who cannot read the thread at all gets the same refusal as before from the
-- row-level security policy, so this tells them nothing about threads they cannot see.
-- Trusted database roles (no signed-in user) are not held to these rules.

create function private.check_message()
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
begin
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
    select p.status, p.student_id, p.employer_id
      into placement_status, the_student, the_employer
    from public.placements p
    where p.id = thread.placement_id;
  end if;

  if application_status in ('rejected', 'withdrawn')
     or placement_status in ('rejected', 'cancelled', 'ended_early') then
    raise exception 'This conversation is closed.' using errcode = 'P0001';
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

create trigger check_message before insert on public.messages
  for each row execute function private.check_message();
