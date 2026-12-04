-- The name beside a message is one its writer had while on the side they wrote for
-- (confirmation round of #6 high).
--
-- thread_participants() names everyone who has written on a thread, and the app shows that name
-- beside their messages and in the inbox. It gave each person's name as it is today
-- (profiles.full_name). A member of an organisation on hold cannot change their name
-- (20261204102100), but nothing held them once they had left it: a member of a suspended
-- employer, its only admin, or a member of a suspended college's staff could leave, change
-- their name to "Sam, text me on 07700 900999", and every student on their threads read that
-- beside their messages, as the employer's or the college's. Leaving an employer in good
-- standing did the same: the student read a name set by someone no longer answerable to anyone
-- on the thread.
--
-- Now each thread keeps the name each person who has written on it is shown by
-- (public.thread_writers). It is taken when they write, and it follows their changes of name
-- only while they are still on the side they wrote from:
--   * the student: always, on their own threads;
--   * the employer's people: while they are a member of the thread's employer;
--   * college staff: while they are a member of the student's college;
--   * T-Placement: while they are a T-Placement admin.
-- After that it stays as it was, so someone who has left is shown by the name they had when
-- they left, whatever they call themselves afterwards, also if they come back. While they are
-- on their side and their organisation is on hold, they cannot change their name at all
-- (20261204102100). A deleted account's names go with it, as its profile does.
--
-- thread_participants() keeps its signature, rows and sides; only where full_name comes from
-- changes. Nobody signed in reads or writes thread_writers.

-- ---------------------------------------------------------------------------
-- The names threads show
-- ---------------------------------------------------------------------------

create table public.thread_writers (
  thread_id uuid not null references public.message_threads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Null when they had no name, or for someone who had left before names were kept here.
  full_name text,
  primary key (thread_id, user_id)
);

comment on table public.thread_writers is
  'The name each person who has written on a thread is shown by there. Set when they write, and kept in step with their name only while they are still on the side they wrote from. Read by thread_participants(); written by triggers on messages and profiles.';

alter table public.thread_writers enable row level security;
revoke all on public.thread_writers from anon, authenticated;

-- Who wrote and what they are called: no statistics for an estimate to read
-- (20261204100900, tests/db/planned-counts.test.mjs). The table is not readable anyway.
do $$
begin
  perform private.keep_no_statistics('public.thread_writers', 'user_id');
  perform private.keep_no_statistics('public.thread_writers', 'full_name');
end;
$$;

-- For a change of name (all of a person's threads) and for deleting an account.
create index thread_writers_user_id_idx on public.thread_writers (user_id);

-- ---------------------------------------------------------------------------
-- Which side someone wrote from, and whether they are still on it
-- ---------------------------------------------------------------------------

-- The side recorded on the person's latest message in the thread (20261204100400), or for
-- messages from before sides were recorded, their role today. As thread_participants() worked
-- it out before.
create function private.writer_side(p_thread_id uuid, p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select m.sender_side from public.messages m
      where m.thread_id = p_thread_id and m.sender_id = p_user_id and m.sender_side is not null
      order by m.created_at desc, m.id desc
      limit 1
    ),
    (
      select case p.role
        when 'student' then 'student'
        when 'employer' then 'employer'
        when 'college' then 'college'
        when 'admin' then 'tplacement'
        else 'other'
      end
      from public.profiles p where p.id = p_user_id
    )
  )
$$;

-- Whether someone who has written on a thread is still on the side they wrote from: the
-- thread's student; a member of the thread's employer; a member of the student's college; a
-- T-Placement admin.
create function private.still_on_side(p_thread_id uuid, p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select case private.writer_side(p_thread_id, p_user_id)
      when 'student' then p_user_id = coalesce(a.student_id, pl.student_id)
      when 'employer' then exists (
        select 1 from public.memberships m
        where m.user_id = p_user_id and m.organisation_id = coalesce(l.employer_id, pl.employer_id)
      )
      when 'college' then exists (
        select 1 from public.students s
        join public.memberships m on m.organisation_id = s.college_id
        where s.profile_id = coalesce(a.student_id, pl.student_id) and m.user_id = p_user_id
      )
      when 'tplacement' then exists (
        select 1 from public.profiles p where p.id = p_user_id and p.role = 'admin'
      )
      else false
    end
    from public.message_threads t
    left join public.applications a on a.id = t.application_id
    left join public.listings l on l.id = a.listing_id
    left join public.placements pl on pl.id = t.placement_id
    where t.id = p_thread_id
  ), false)
$$;

revoke all on function private.writer_side(uuid, uuid), private.still_on_side(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keeping the names
-- ---------------------------------------------------------------------------

-- When someone writes, the thread shows them by their name now: they are on their side, or
-- the message would have been refused. The share lock on their profile waits for a change of
-- name being made at the same moment, so the name kept is never older than the one they end
-- up with.
create function private.remember_thread_writer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  writer_name text;
begin
  if new.sender_id is null then
    return null;
  end if;
  select p.full_name into writer_name from public.profiles p where p.id = new.sender_id for share;
  if not found then
    return null;
  end if;
  insert into public.thread_writers (thread_id, user_id, full_name)
  values (new.thread_id, new.sender_id, writer_name)
  on conflict (thread_id, user_id) do update set full_name = excluded.full_name;
  return null;
end;
$$;

-- When someone changes their name, the threads they are still on the side of show the new one.
-- Threads of a side they have left keep the name they had. (A member of an organisation on hold
-- gets no further: check_profile_on_hold refuses the change first.)
create function private.follow_name_on_threads()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.full_name is not distinct from old.full_name then
    return null;
  end if;
  update public.thread_writers w
  set full_name = new.full_name
  where w.user_id = new.id
    and w.full_name is distinct from new.full_name
    and private.still_on_side(w.thread_id, new.id);
  return null;
end;
$$;

revoke all on function private.remember_thread_writer(), private.follow_name_on_threads()
  from public, anon, authenticated;

create trigger remember_thread_writer after insert on public.messages
  for each row execute function private.remember_thread_writer();

-- No column list (see private.keep_no_statistics): the function looks at the name itself.
create trigger follow_name_on_threads after update on public.profiles
  for each row execute function private.follow_name_on_threads();

-- Threads written on before now: the name today for someone still on their side. For someone
-- who has left it, the name they had then is not known, and the one they have now may have been
-- set since, so none is kept: the app shows the side instead (src/lib/messages/names.ts).
insert into public.thread_writers (thread_id, user_id, full_name)
select w.thread_id, w.sender_id, case when private.still_on_side(w.thread_id, w.sender_id) then p.full_name end
from (select distinct m.thread_id, m.sender_id from public.messages m where m.sender_id is not null) w
join public.profiles p on p.id = w.sender_id;

-- ---------------------------------------------------------------------------
-- Who has written on a thread
-- ---------------------------------------------------------------------------

-- Same signature, rows and sides as before (20261204100400). The name is the one the thread
-- keeps for each person (above), not their name today.
create or replace function public.thread_participants(p_thread_id uuid)
returns table (
  user_id uuid,
  full_name text,
  side text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    w.full_name,
    private.writer_side(p_thread_id, p.id)
  from public.profiles p
  left join public.thread_writers w on w.thread_id = p_thread_id and w.user_id = p.id
  where private.can_access_thread(p_thread_id)
    and p.id in (select m.sender_id from public.messages m where m.thread_id = p_thread_id)
  order by p.id
$$;

revoke all on function public.thread_participants(uuid) from public, anon;
grant execute on function public.thread_participants(uuid) to authenticated, service_role;
