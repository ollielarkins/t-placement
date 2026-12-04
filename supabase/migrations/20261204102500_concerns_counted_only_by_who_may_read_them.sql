-- The admin a concern is about cannot count it either (re-check of #19 medium).
--
-- With `Prefer: count=planned` the API returns the number of rows Postgres expects a query to
-- give. Filtered estimates no longer follow hidden rows (20261204100900 and after), but the
-- estimate for a whole table is its size times a factor set by the policy's text, the same for
-- everyone. T-Placement admins read every concern except those about themselves, so an admin
-- who was the subject of concerns could take the size of the table, less what they can read,
-- and have the number of concerns about them. On the real stack, through PostgREST, after
-- autovacuum: two admins both got 32 for the whole table, and could read 43 and 49 rows; the
-- factor (0.653 on Postgres 17) is fixed by the policy, so the first worked out 6 concerns
-- about them. The audit log, which keeps a copy of every concern and every change to it, gave
-- the same. Gaps in the audit log's numbers (an identity column) gave it a third way: the
-- entries an admin reads are numbered, and the numbers hidden from them are theirs.
--
-- Any SELECT privilege lets a query be planned, and a plan's estimate is the table's size, so
-- no policy can close this. Instead:
--   * Nobody signed in selects from reports or audit_log any more. Their SELECT policies go
--     (row-level security stays on, so a SELECT granted again by mistake would show nothing).
--   * public.concerns() returns the concerns the caller may read: exactly the rows the old
--     policy showed (their own; and, unless the concern is about them, every concern for a
--     T-Placement admin and those on their confirmed students' placements for college staff).
--   * public.audit_entries(p_table_name, p_record_id) returns the audit log's entries for a
--     T-Placement admin, except those of a concern about them, without the log's own numbers;
--     seq numbers the entries it returns, 1, 2, 3..., in the log's order.
--   * Both are security definer functions, which the planner cannot see into: the estimate
--     for either is the fixed number of rows declared below, whoever asks and whatever is
--     stored.
--   * Concerns are still raised with an insert into reports (no rows come back, since that
--     would need SELECT). The app finds its own concern again through concerns().
--   * Through PostgREST, ordering a function's rows by a column left out of `select` fails
--     with 42703 ("column reports.created_at does not exist"), so select what you order by.

-- ---------------------------------------------------------------------------
-- Concerns
-- ---------------------------------------------------------------------------

revoke select on public.reports from public, anon, authenticated;
drop policy "Reporters, admins and the student's college see reports" on public.reports;

create function public.concerns()
returns setof public.reports
language sql
stable
security definer
set search_path = ''
rows 100
as $$
  select r.*
  from public.reports r
  where r.raised_by = (select auth.uid())
     or (r.about_user_id is distinct from (select auth.uid())
         and ((select private.is_admin())
              or exists (
                select 1 from public.placements p
                where p.id = r.placement_id and private.is_college_staff_for(p.student_id))))
$$;

comment on function public.concerns() is
  'The concerns the caller may read: their own; every concern for a T-Placement admin, and those on their confirmed students'' placements for college staff, except a concern about the caller. Filter, order and page the result as a table; through the API, select every column you order by.';

revoke all on function public.concerns() from public, anon;
grant execute on function public.concerns() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The audit log
-- ---------------------------------------------------------------------------

revoke select on public.audit_log from public, anon, authenticated;
drop policy "Admins see the audit log" on public.audit_log;

create function public.audit_entries(p_table_name text default null, p_record_id text default null)
returns table (
  seq bigint,
  actor_id uuid,
  action text,
  table_name text,
  record_id text,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
rows 100
as $$
  select row_number() over (order by a.id), a.actor_id, a.action, a.table_name, a.record_id,
         a.old_row, a.new_row, a.created_at
  from public.audit_log a
  where (select private.is_admin())
    and (p_table_name is null or a.table_name = p_table_name)
    and (p_record_id is null or a.record_id = p_record_id)
    and not coalesce(
      a.table_name = 'reports'
      and ((a.new_row ->> 'about_user_id') = (select auth.uid())::text
           or (a.old_row ->> 'about_user_id') = (select auth.uid())::text),
      false)
  order by a.id
$$;

comment on function public.audit_entries(text, text) is
  'For T-Placement admins: the audit log, optionally for one table and one record, except the entries of a concern about the caller. seq numbers the entries returned, in the log''s order. Anyone else gets no rows. Through the API, select every column you order by.';

revoke all on function public.audit_entries(text, text) from public, anon;
grant execute on function public.audit_entries(text, text) to authenticated, service_role;
