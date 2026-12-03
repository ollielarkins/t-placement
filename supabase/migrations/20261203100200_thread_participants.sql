-- Who has written on a message thread, so the app can show who said what.
--
-- Every message carries its sender's id, but a reader cannot always read that person's
-- profile: an employer cannot see a college's staff, and nobody outside T-Placement can see
-- its admins. A message with no name beside it is no use when a student's welfare is being
-- discussed. So anyone who can read a thread is told, for each person who has written on it,
-- their name and which side they are on. A thread the caller cannot read gives no rows.
create function public.thread_participants(p_thread_id uuid)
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
    p.full_name,
    case p.role
      when 'student' then 'student'
      when 'employer' then 'employer'
      when 'college' then 'college'
      when 'admin' then 'tplacement'
      else 'other'
    end
  from public.profiles p
  where private.can_access_thread(p_thread_id)
    and p.id in (select m.sender_id from public.messages m where m.thread_id = p_thread_id)
  order by p.id
$$;

revoke all on function public.thread_participants(uuid) from public, anon;
grant execute on function public.thread_participants(uuid) to authenticated, service_role;
