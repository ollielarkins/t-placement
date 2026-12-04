-- Limits on what one account can make other people pay for.
--
-- What was wrong: nothing in the database limited how often one account could do things
-- that land on other people, and anyone can call the API directly, so the app's own
-- courtesy limits did not count. One request raised 300 concerns (300 notifications for
-- every T-Placement admin, and a queue in which real concerns were buried); a student
-- logged and cancelled a placement of their own 300 times (600 notifications for each
-- member of the employer and of the college's staff, and 300 placements on the employer's
-- list); a new account switched between two colleges 300 times; an employer paused and
-- restarted a placement 150 times; one request wrote 3,000 messages (14 MB) on a child's
-- thread; one address was invited 300 times.
--
-- Now:
--   * A person never has two unread notifications of the same kind about the same thing.
--     A repeat brings the unread one back to the top (its time becomes now) instead of
--     adding another. "message_received" already worked this way, per thread.
--   * Counted limits, in fixed windows of time, for signed-in users. T-Placement admins and
--     trusted roles (no auth.uid(): Auth, Storage, the service key, migrations) are not
--     limited.
--       messages:               10 a minute and 500 a day for each sender
--       reports (concerns):     20 in ten minutes and 50 a day for each person raising them
--       self-found placements:   3 a day for each student
--       choosing a college:      3 a day for each student (the first choice counts)
--       invitations:             5 a day to one address from one organisation,
--                              200 a day from one organisation
--     The app's own limits for messages (10 in the last minute) and reports (20 in the last
--     ten minutes) are the same numbers over a sliding window, so the app always refuses
--     first and its own words are the ones people see. A refused request is not counted,
--     and a request that asks for more than is left gets nothing and uses nothing up.
--   * Querying one day's hours again and again was closed in 20261204101400.

-- ---------------------------------------------------------------------------
-- Counting
-- ---------------------------------------------------------------------------

-- How many times something has been done in one window of time. Not reachable through the
-- API: only the functions below read or write it.
create table private.rate_counts (
  key text not null,
  started timestamptz not null,
  hits integer not null,
  primary key (key, started)
);

alter table private.rate_counts enable row level security;
revoke all on private.rate_counts from public, anon, authenticated, service_role;

-- Counts one more for `p_key` in the current window (windows start at fixed times: every
-- minute, every ten minutes, every midnight UTC) and refuses with `p_message` once the count
-- passes `p_limit`. The count is a row that each caller locks in turn, so requests made at
-- the same moment are counted exactly. A refusal undoes the count with everything else.
-- Earlier windows of the same key are thrown away as it goes.
create function private.count_against_limit(p_key text, p_limit integer, p_window interval, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  this_window timestamptz := pg_catalog.date_bin(p_window, pg_catalog.now(), timestamptz '2020-01-01 00:00:00+00');
  used integer;
begin
  delete from private.rate_counts c where c.key = p_key and c.started < this_window;
  insert into private.rate_counts as c (key, started, hits)
  values (p_key, this_window, 1)
  on conflict (key, started) do update set hits = c.hits + 1
  returning c.hits into used;
  if used > p_limit then
    raise exception '%', p_message using errcode = 'P0001';
  end if;
end;
$$;

-- Whether the person making the current request is held to the limits: signed in, and not
-- a T-Placement admin.
create function private.is_limited()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and not private.is_admin()
$$;

-- ---------------------------------------------------------------------------
-- The limits
-- ---------------------------------------------------------------------------

create function private.limit_messages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if private.is_limited() then
    perform private.count_against_limit('messages a minute:' || uid, 10, interval '1 minute',
      'You are sending messages too quickly. Wait a minute, then try again.');
    perform private.count_against_limit('messages a day:' || uid, 500, interval '1 day',
      'You have sent a lot of messages today. Try again tomorrow.');
  end if;
  return new;
end;
$$;

create trigger limit_messages before insert on public.messages
  for each row execute function private.limit_messages();

-- Every report goes to every T-Placement admin. The limit is far above what anyone writing
-- by hand would send, and the refusal says what to do if someone is in danger.
create function private.limit_reports()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if private.is_limited() then
    perform private.count_against_limit('reports in ten minutes:' || uid, 20, interval '10 minutes',
      'You have sent a lot of reports in the last few minutes. Wait a few minutes, then send this one. If someone is in immediate danger, call 999.');
    perform private.count_against_limit('reports a day:' || uid, 50, interval '1 day',
      'You have sent a lot of reports today. Try again tomorrow, or contact T-Placement. If someone is in immediate danger, call 999.');
  end if;
  return new;
end;
$$;

create trigger limit_reports before insert on public.reports
  for each row execute function private.limit_reports();

-- A placement the student found tells the employer's members (when the employer is on
-- T-Placement) and the college's staff, and stays on the employer's list.
create function private.limit_self_found_placements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_limited() then
    perform private.count_against_limit('self-found placements a day:' || new.student_id, 3, interval '1 day',
      'You have logged 3 placements today. Try again tomorrow, or ask your college.');
  end if;
  return new;
end;
$$;

create trigger limit_self_found_placements before insert on public.placements
  for each row when (new.source = 'self_found')
  execute function private.limit_self_found_placements();

-- Each new choice of college tells that college's staff. Counted after the row is written,
-- so that an insert that turns into an update is counted once.
create function private.limit_college_choices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_limited() and (tg_op = 'INSERT' or new.college_id is distinct from old.college_id) then
    perform private.count_against_limit('college choices a day:' || new.profile_id, 3, interval '1 day',
      'You have changed college 3 times today. Try again tomorrow, or ask your college.');
  end if;
  return null;
end;
$$;

create trigger limit_college_choices after insert or update of college_id on public.students
  for each row execute function private.limit_college_choices();

-- Invitations: the address is counted by a hash, so that no address is kept here.
create function private.limit_invitations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_limited() then
    perform private.count_against_limit(
      'invitations to one address a day:' || new.organisation_id || ':' || pg_catalog.md5(pg_catalog.lower(new.email::text)),
      5, interval '1 day', 'You have invited this address 5 times today. Try again tomorrow.');
    perform private.count_against_limit('invitations a day:' || new.organisation_id, 200, interval '1 day',
      'Your organisation has sent 200 invitations today. Try again tomorrow.');
  end if;
  return new;
end;
$$;

create trigger limit_invitations before insert on public.invitations
  for each row execute function private.limit_invitations();

revoke all on function
  private.count_against_limit(text, integer, interval, text), private.is_limited(),
  private.limit_messages(), private.limit_reports(), private.limit_self_found_placements(),
  private.limit_college_choices(), private.limit_invitations()
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- One unread notification of a kind about one thing
-- ---------------------------------------------------------------------------

-- Duplicates already waiting: the newest stays unread, the older ones are marked read.
update public.notifications n
set read_at = now()
where n.read_at is null
  and n.kind <> 'message_received'
  and exists (
    select 1 from public.notifications newer
    where newer.user_id = n.user_id and newer.kind = n.kind and newer.payload = n.payload
      and newer.read_at is null
      and (newer.created_at, newer.id) > (n.created_at, n.id)
  );

create unique index notifications_one_unread_alike
  on public.notifications (user_id, kind, payload)
  where read_at is null and kind <> 'message_received';

-- The four helpers every workflow uses, as 20261202210200 wrote them, with the repeat
-- brought back to the top instead of added. Rows go in in a fixed order (by person), so
-- that two notices about the same thing at the same moment cannot deadlock on the index.
create or replace function private.notify(target uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload) values (target, kind, payload)
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received'
  do update set created_at = excluded.created_at
$$;

create or replace function private.notify_org(org uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select distinct m.user_id, kind, payload from public.memberships m where m.organisation_id = org
  order by m.user_id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received'
  do update set created_at = excluded.created_at
$$;

create or replace function private.notify_college_of(student uuid, kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select distinct m.user_id, kind, payload
  from public.students s
  join public.memberships m on m.organisation_id = s.college_id
  join public.profiles p on p.id = m.user_id and p.role = 'college'
  where s.profile_id = student
  order by m.user_id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received'
  do update set created_at = excluded.created_at
$$;

create or replace function private.notify_admins(kind text, payload jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select p.id, kind, payload from public.profiles p where p.role = 'admin'
  order by p.id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received'
  do update set created_at = excluded.created_at
$$;

-- As 20261204100200 wrote it. An employer suspended again before the colleges have read the
-- first notice no longer fails on the index above: the notice comes back to the top.
create or replace function private.tell_colleges_employer_not_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, 'placement_employer_suspended',
         jsonb_build_object('placement_id', pl.id, 'organisation_id', new.id)
  from public.placements pl
  join public.students s on s.profile_id = pl.student_id
  join public.memberships m on m.organisation_id = s.college_id
  join public.profiles pr on pr.id = m.user_id
  where pl.employer_id = new.id
    and pl.status in ('awaiting_approval', 'approved', 'in_progress', 'paused')
    and s.college_link_status = 'confirmed'
    and pr.role = 'college'
  order by m.user_id, pl.id
  on conflict (user_id, kind, payload) where read_at is null and kind <> 'message_received'
  do update set created_at = excluded.created_at;
  return null;
end;
$$;
