-- The people in an organisation, with the address each one signs in with.
--
-- Names come from profiles, but two colleagues can share a name and a new colleague may not
-- have given one yet. An organisation admin choosing who to remove or make an admin has to
-- be able to tell people apart, and T-Placement needs to know who is behind an employer it
-- is checking. Addresses live in auth.users, which the API cannot read, so this returns them
-- for one organisation: to its own members (who were invited by address in the first place)
-- and to T-Placement admins. Anyone else gets no rows.
create function public.organisation_members(p_organisation_id uuid)
returns table (
  user_id uuid,
  full_name text,
  email text,
  role public.membership_role,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, p.full_name, u.email::text, m.role, m.created_at
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
  where m.organisation_id = p_organisation_id
    and (private.is_member(p_organisation_id) or private.is_admin())
  order by m.created_at, m.user_id
$$;

revoke all on function public.organisation_members(uuid) from public, anon;
grant execute on function public.organisation_members(uuid) to authenticated, service_role;
