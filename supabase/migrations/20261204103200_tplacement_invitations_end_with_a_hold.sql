-- An invitation T-Placement sent does not outlast a hold (confirmation round 1, new problem,
-- low).
--
-- An invitation counts while its organisation is verified and its sender is still one of its
-- admins (20261204100400). One sent by a T-Placement admin, or by nobody, counts whatever the
-- organisation's status, so that T-Placement can bring people into an organisation that has
-- nobody to invite them. So one T-Placement sent before it put an organisation on hold still
-- worked afterwards: the person it was sent to joined a suspended employer as an admin and read
-- its students' profiles, its placements and its messages.
--
-- Now, when an organisation goes on hold (private.on_hold: suspended; an employer T-Placement
-- had verified sent back to pending or rejected; a college or DfE organisation that stops
-- being verified), the invitations that would still count during the hold are withdrawn: those
-- not yet accepted that were sent by a T-Placement admin or by nobody. T-Placement can invite
-- someone again, on purpose, once the organisation is on hold. Invitations from the
-- organisation's own admins already stop counting during a hold and count again once it ends;
-- that is unchanged. The trigger is on the table, so the daily insurance job and every other
-- route that puts an organisation on hold are covered.

create function private.withdraw_standing_invitations_on_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.on_hold(new.status, new.type, new.verified_at)
     and not private.on_hold(old.status, old.type, old.verified_at) then
    delete from public.invitations i
    where i.organisation_id = new.id
      and i.accepted_at is null
      and (
        i.invited_by is null
        or exists (select 1 from public.profiles p where p.id = i.invited_by and p.role = 'admin')
      );
  end if;
  return null;
end;
$$;

revoke all on function private.withdraw_standing_invitations_on_hold() from public, anon, authenticated;

-- No column list (see private.keep_no_statistics): the function compares the rows itself.
create trigger withdraw_standing_invitations_on_hold after update on public.organisations
  for each row execute function private.withdraw_standing_invitations_on_hold();
