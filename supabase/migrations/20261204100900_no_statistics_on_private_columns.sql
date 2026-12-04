-- An estimated count says nothing about a person, a student's details or a concern.
--
-- What was wrong: the API answers the header `Prefer: count=planned` with the number of rows
-- Postgres expects a query to return (what EXPLAIN says) instead of the number it returns.
-- Postgres works that number out from statistics it keeps for each column: its most common
-- values and how often each occurs, the spread of the rest, how many are empty. They are
-- gathered over every row, and row-level security does not stop the planner using them. So
-- an employer, who can read no student, could ask for students with a given date of birth,
-- postcode or words about their needs and be told roughly how many there are. The person a
-- concern is about could tell that concerns had been raised about them, an employer that
-- concerns had been raised about its listing, and a rival employer how widely a student had
-- applied elsewhere.
--
-- Now: Postgres keeps no statistics for
--   * a student's personal details,
--   * what a concern is about and who raised it,
--   * every column that points at a person (who applied, who sent, who was told, who did it),
--     unless each person can appear in it only once,
-- and what it had already gathered for them is thrown away. For those columns the estimate
-- is the same whatever the rows hold. tests/db/planned-counts.test.mjs fails if a later
-- migration adds a column that points at a person without doing the same.
--
-- What this does not hide: an estimate still follows the size of a table, and how its rows
-- are spread over the columns that keep their statistics (college, employer, listing,
-- status, dates). None of that is about one person. Hiding it as well would mean either the
-- planner working blind on every table or taking the tables away from signed-in users and
-- reading them through functions.
--
-- Not done here, on purpose: refusing the header in a function run before each request
-- (PostgREST's db-pre-request). Such a function sees only the last `Prefer` header of a
-- request while PostgREST obeys all of them, so sending the header twice gets past it. It
-- would also run on every request made with any key.

-- ---------------------------------------------------------------------------
-- Turning statistics off for one column
-- ---------------------------------------------------------------------------

-- Stops Postgres keeping statistics for a column and throws away what it has stored.
--
-- `set statistics 0` alone only stops new ones being gathered: what is already stored stays
-- for good. The one thing that removes it, short of being a superuser, is to set the
-- column's type again (to the type it already has; no data is rewritten). Postgres refuses
-- that for a column a policy mentions, so each such policy is opened for a moment and then
-- put back exactly as it was. That happens inside this one call, with the tables locked, so
-- nobody can read through an open policy, and the call fails, undoing everything, if a
-- policy does not come back the same.
--
-- Run by the database owner, in migrations. Not security definer: it works only for a role
-- that owns the table.
create function private.keep_no_statistics(p_table regclass, p_column name)
returns void
language plpgsql
set search_path = ''
as $$
declare
  col record;
  pol record;
  held jsonb;
begin
  select a.attnum,
         pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
         (select ' collate ' || pg_catalog.quote_ident(n.nspname) || '.' || pg_catalog.quote_ident(c.collname)
          from pg_catalog.pg_collation c
          join pg_catalog.pg_namespace n on n.oid = c.collnamespace
          where c.oid = a.attcollation and a.attcollation <> t.typcollation) as collation
  into col
  from pg_catalog.pg_attribute a
  join pg_catalog.pg_type t on t.oid = a.atttypid
  where a.attrelid = p_table and a.attname = p_column and a.attnum > 0 and not a.attisdropped;
  if not found then
    raise exception 'There is no column % in %.', p_column, p_table;
  end if;

  -- The policies that mention the column, on this table or any other, as they are now.
  -- With an empty search path every name in them is written out in full.
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'oid', p.oid::bigint,
           'name', p.polname,
           'table', p.polrelid::pg_catalog.regclass::text,
           'using', pg_catalog.pg_get_expr(p.polqual, p.polrelid),
           'check', pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid))), '[]'::jsonb)
  into held
  from pg_catalog.pg_policy p
  where exists (
    select 1 from pg_catalog.pg_depend d
    where d.classid = 'pg_catalog.pg_policy'::pg_catalog.regclass and d.objid = p.oid
      and d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
      and d.refobjid = p_table and d.refobjsubid = col.attnum
  );

  for pol in select * from pg_catalog.jsonb_to_recordset(held) as h(oid bigint, name text, "table" text, "using" text, "check" text) loop
    execute pg_catalog.format('alter policy %I on %s%s%s', pol.name, pol."table",
      case when pol."using" is not null then ' using (true)' else '' end,
      case when pol."check" is not null then ' with check (true)' else '' end);
  end loop;

  execute pg_catalog.format('alter table %s alter column %I type %s%s', p_table, p_column, col.type, coalesce(col.collation, ''));
  execute pg_catalog.format('alter table %s alter column %I set statistics 0', p_table, p_column);

  for pol in select * from pg_catalog.jsonb_to_recordset(held) as h(oid bigint, name text, "table" text, "using" text, "check" text) loop
    execute pg_catalog.format('alter policy %I on %s%s%s', pol.name, pol."table",
      coalesce(' using (' || pol."using" || ')', ''),
      coalesce(' with check (' || pol."check" || ')', ''));
    if not exists (
      select 1 from pg_catalog.pg_policy p
      where p.oid = pol.oid::oid
        and pg_catalog.pg_get_expr(p.polqual, p.polrelid) is not distinct from pol."using"
        and pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) is not distinct from pol."check"
    ) then
      raise exception 'The policy "%" on % did not come back as it was.', pol.name, pol."table";
    end if;
  end loop;
end;
$$;

revoke all on function private.keep_no_statistics(regclass, name) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The columns
-- ---------------------------------------------------------------------------

do $$
begin
  -- A student's personal details. Nobody searches students by these.
  perform private.keep_no_statistics('public.students', 'needs_notes');
  perform private.keep_no_statistics('public.students', 'date_of_birth');
  perform private.keep_no_statistics('public.students', 'phone');
  perform private.keep_no_statistics('public.students', 'postcode');
  perform private.keep_no_statistics('public.students', 'latitude');
  perform private.keep_no_statistics('public.students', 'longitude');
  perform private.keep_no_statistics('public.students', 't_level_subject');

  -- What a concern is about, who raised it and who dealt with it.
  perform private.keep_no_statistics('public.reports', 'placement_id');
  perform private.keep_no_statistics('public.reports', 'listing_id');
  perform private.keep_no_statistics('public.reports', 'about_user_id');
  perform private.keep_no_statistics('public.reports', 'raised_by');
  perform private.keep_no_statistics('public.reports', 'handled_by');

  -- Who did what: a count of rows for one person is a measure of that person.
  perform private.keep_no_statistics('public.applications', 'student_id');
  perform private.keep_no_statistics('public.placements', 'student_id');
  perform private.keep_no_statistics('public.placements', 'college_decided_by');
  perform private.keep_no_statistics('public.hours_logs', 'submitted_by');
  perform private.keep_no_statistics('public.hours_logs', 'reviewed_by');
  perform private.keep_no_statistics('public.messages', 'sender_id');
  perform private.keep_no_statistics('public.notifications', 'user_id');
  perform private.keep_no_statistics('public.documents', 'uploaded_by');
  perform private.keep_no_statistics('public.documents', 'checked_by');
  perform private.keep_no_statistics('public.invitations', 'invited_by');
  perform private.keep_no_statistics('public.invitations', 'accepted_by');
  perform private.keep_no_statistics('public.listings', 'created_by');
  perform private.keep_no_statistics('public.organisations', 'created_by');
  perform private.keep_no_statistics('public.organisations', 'verified_by');
  -- The audit log names the person who acted and the row they acted on.
  perform private.keep_no_statistics('public.audit_log', 'actor_id');
  perform private.keep_no_statistics('public.audit_log', 'record_id');
end;
$$;
