-- Invitations waiting for the signed-in person.
--
-- Someone who is invited before they have an account signs up and then lands on "set up
-- your organisation". Without this they would need the invitation link to hand, and might
-- set up a second organisation by mistake. This lists the invitations sent to the address
-- they sign in with, so the app can offer "Join <organisation>" straight away.
--
-- It returns the token because that is what accept_invitation takes. That is safe: only
-- someone who has proved they own the invited address gets it, and accept_invitation checks
-- the address again. An invitation that has been accepted, cancelled or has expired is not
-- listed.
create function public.my_invitations()
returns table (
  token uuid,
  organisation_name text,
  organisation_type public.organisation_type,
  user_role public.user_role,
  membership_role public.membership_role,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.token, o.name, o.type, i.user_role, i.membership_role, i.expires_at
  from auth.users u
  join public.invitations i on lower(i.email::text) = lower(u.email)
  join public.organisations o on o.id = i.organisation_id
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and i.accepted_at is null
    and i.expires_at >= now()
  order by i.created_at desc, i.id
$$;

revoke all on function public.my_invitations() from public, anon;
grant execute on function public.my_invitations() to authenticated, service_role;

-- The lookup above is by address alone; the existing index on open invitations starts with
-- the organisation.
create index invitations_open_by_address
  on public.invitations (lower(email::text))
  where accepted_at is null;
