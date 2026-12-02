-- Audit log on every important table, and the national figures DfE sees.

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

create function private.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token' end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token' end;
  r jsonb := coalesce(new_row, old_row);
begin
  if tg_op = 'UPDATE' and old_row = new_row then
    return null;
  end if;

  insert into public.audit_log (actor_id, action, table_name, record_id, old_row, new_row)
  values (
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(r ->> 'id', r ->> 'profile_id', r ->> 'organisation_id', (r ->> 'user_id') || '/' || (r ->> 'organisation_id')),
    old_row,
    new_row
  );
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'organisations', 'memberships', 'colleges', 'employers', 'students', 'documents',
    'invitations', 'listings', 'applications', 'placements', 'hours_logs', 'reports'
  ]
  loop
    execute format(
      'create trigger audit after insert or update or delete on public.%I for each row execute function private.audit();',
      t
    );
  end loop;
end;
$$;

revoke all on function private.audit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- National figures for DfE
-- ---------------------------------------------------------------------------

-- Supply and demand by region and route. No individual records, and any figure from 1 to 4
-- is hidden (returned as null) so no student can be identified.
create function public.national_placement_stats()
returns table (
  region public.region,
  route_id smallint,
  route_name text,
  live_listings bigint,
  places_available bigint,
  applications bigint,
  students_seeking bigint,
  placements_running bigint,
  placements_complete bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.my_role() is distinct from 'dfe' and not private.is_admin() then
    raise exception 'Only DfE users can see national figures.' using errcode = '42501';
  end if;

  return query
  with supply as (
    select l.region, l.route_id, count(*) as live_listings, sum(l.places) as places_available
    from public.listings l
    join public.organisations o on o.id = l.employer_id and o.status = 'verified'
    where l.status = 'live'
    group by 1, 2
  ),
  demand as (
    select l.region, l.route_id, count(*) as applications
    from public.applications a
    join public.listings l on l.id = a.listing_id
    group by 1, 2
  ),
  seeking as (
    select o.region, s.route_id, count(*) as students_seeking
    from public.students s
    join public.organisations o on o.id = s.college_id
    where s.college_link_status = 'confirmed'
      and not exists (
        select 1 from public.placements p
        where p.student_id = s.profile_id and p.status in ('approved', 'in_progress', 'paused', 'complete')
      )
    group by 1, 2
  ),
  placed as (
    select coalesce(l.region, eo.region) as region,
           coalesce(l.route_id, s.route_id) as route_id,
           count(*) filter (where p.status in ('approved', 'in_progress', 'paused')) as placements_running,
           count(*) filter (where p.status = 'complete') as placements_complete
    from public.placements p
    join public.students s on s.profile_id = p.student_id
    left join public.listings l on l.id = p.listing_id
    left join public.organisations eo on eo.id = p.employer_id
    group by 1, 2
  ),
  keys as (
    select k.region, k.route_id from supply k
    union select k.region, k.route_id from demand k
    union select k.region, k.route_id from seeking k
    union select k.region, k.route_id from placed k
  )
  select
    k.region,
    k.route_id,
    r.name,
    private.suppress_small(coalesce(su.live_listings, 0)),
    private.suppress_small(coalesce(su.places_available, 0)),
    private.suppress_small(coalesce(d.applications, 0)),
    private.suppress_small(coalesce(se.students_seeking, 0)),
    private.suppress_small(coalesce(pl.placements_running, 0)),
    private.suppress_small(coalesce(pl.placements_complete, 0))
  from keys k
  left join public.routes r on r.id = k.route_id
  left join supply su on su.region is not distinct from k.region and su.route_id is not distinct from k.route_id
  left join demand d on d.region is not distinct from k.region and d.route_id is not distinct from k.route_id
  left join seeking se on se.region is not distinct from k.region and se.route_id is not distinct from k.route_id
  left join placed pl on pl.region is not distinct from k.region and pl.route_id is not distinct from k.route_id
  order by k.region nulls last, r.name nulls last;
end;
$$;

create function private.suppress_small(n bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when n between 1 and 4 then null else n end
$$;

revoke all on function private.suppress_small(bigint) from public, anon, authenticated;
revoke all on function public.national_placement_stats() from public, anon;
grant execute on function public.national_placement_stats() to authenticated, service_role;
