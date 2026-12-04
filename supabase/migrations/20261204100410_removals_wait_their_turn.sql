-- A removal only counts if whoever makes it is still an admin when its turn comes.
--
-- Removing a member is a plain delete, allowed by a policy that looks at who the caller is
-- when the statement starts. With three admins, B could start removing A while A was making
-- B a plain member: A's change went first, and B's removal of A still went through although
-- B was by then no longer an admin.
--
-- The check that keeps an organisation from losing its last admin already makes such
-- changes take turns (it locks the organisation's row). It now also looks again, once it
-- has the lock, at whether the person making the change is still an admin. Removing
-- yourself (leave_organisation) is the one change that does not need you to be an admin.
-- The same now applies when the member being removed is not an admin.
create or replace function private.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    return null;
  end if;
  perform 1 from public.organisations o where o.id = old.organisation_id for no key update;
  if not found then
    return null; -- the organisation itself is being deleted
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.organisation_id = old.organisation_id and m.role = 'admin'
  ) then
    raise exception 'An organisation needs at least one admin.' using errcode = 'P0001';
  end if;
  if not (tg_op = 'DELETE' and old.user_id = uid)
     and not exists (
       select 1 from public.memberships m
       where m.organisation_id = old.organisation_id and m.user_id = uid and m.role = 'admin'
     ) then
    if tg_op = 'DELETE' then
      raise exception 'Only organisation admins can remove members.' using errcode = '42501';
    end if;
    raise exception 'Only organisation admins can change roles.' using errcode = '42501';
  end if;
  return null;
end;
$$;

-- The existing triggers cover changes to admins. This one covers removing a plain member.
create trigger removal_waits_its_turn after delete on public.memberships
  for each row when (old.role is distinct from 'admin')
  execute function private.keep_an_admin();
