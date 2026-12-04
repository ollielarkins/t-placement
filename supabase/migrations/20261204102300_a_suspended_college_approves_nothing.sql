-- A college that T-Placement has suspended approves nothing (re-check of #17 high).
--
-- A suspended college can no longer read its students or decide on placements (20261204100400),
-- but accept_offer still approved a placement straight away for a college set to approve
-- automatically, whatever that college's status. The placement was approved in the suspended
-- college's name, with no decision on record, and could start and take hours while nobody at
-- the college could see it.
--
-- Now a placement is approved automatically only while the college is verified. Otherwise it
-- waits for the college's approval, as it does at a college that approves each placement
-- itself; the college's staff are told it is waiting (as before), and decide once T-Placement
-- has verified the college again.
--
-- Not changed: a student of a suspended college can still apply and accept an offer (the
-- placement waits), and a student who signs up with the college's email address is still
-- confirmed, because the address proves where they study whatever the college's standing.

create or replace function public.accept_offer(p_application_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  link public.college_link_status;
  a public.applications;
  l public.listings;
  employer uuid;
  taken integer;
  placement uuid;
  auto_approve boolean;
begin
  -- Someone who is not a student has no row here and gets the usual answer just below.
  select s.college_link_status into link from public.students s where s.profile_id = uid for no key update;

  select * into a from public.applications where id = p_application_id and student_id = uid for update;
  if not found then
    raise exception 'Application not found.' using errcode = 'P0001';
  end if;
  if a.status <> 'offered' then
    raise exception 'There is no offer to accept on this application.' using errcode = 'P0001';
  end if;
  if link is distinct from 'confirmed' then
    raise exception 'Your college needs to confirm you first.' using errcode = 'P0001';
  end if;

  select l2.employer_id into employer from public.listings l2 where l2.id = a.listing_id;
  perform private.require_active_employer(employer, false);

  select * into l from public.listings where id = a.listing_id for update;
  if l.status <> 'live' then
    raise exception 'This placement is no longer open, so the offer cannot be accepted.' using errcode = 'P0001';
  end if;
  taken := private.listing_places_taken(l.id);
  if taken >= l.places then
    raise exception 'All places on this placement have been filled.' using errcode = 'P0001';
  end if;
  if private.has_overlapping_placement(uid, l.start_date, l.end_date) then
    raise exception 'You already have a placement for these dates.' using errcode = 'P0001';
  end if;

  update public.applications set status = 'accepted', status_changed_at = now() where id = a.id;

  -- A placement is approved in the college's name only while T-Placement lets the college
  -- act. The share lock waits for a suspension being made at the same moment, and holds one
  -- off until this placement is in.
  select (c.approval_mode = 'auto_verified' and s.college_link_status = 'confirmed' and o.status = 'verified')
  into auto_approve
  from public.students s
  join public.colleges c on c.organisation_id = s.college_id
  join public.organisations o on o.id = s.college_id
  where s.profile_id = uid
  for share of o;

  insert into public.placements (
    student_id, employer_id, listing_id, application_id, source, role_title,
    start_date, end_date, hours_target, status, college_decided_at
  ) values (
    uid, l.employer_id, l.id, a.id, 'platform', l.title,
    l.start_date, l.end_date, l.hours_total,
    case when coalesce(auto_approve, false) then 'approved'::public.placement_status
         else 'awaiting_approval'::public.placement_status end,
    case when coalesce(auto_approve, false) then now() end
  )
  returning id into placement;

  if taken + 1 >= l.places then
    update public.listings set status = 'closed' where id = l.id;
  end if;

  perform private.notify_org(l.employer_id, 'offer_accepted', jsonb_build_object('placement_id', placement));
  perform private.notify_college_of(uid,
    case when coalesce(auto_approve, false) then 'placement_auto_approved' else 'placement_awaiting_approval' end,
    jsonb_build_object('placement_id', placement));
  return placement;
end;
$$;

revoke all on function public.accept_offer(uuid) from public, anon;
grant execute on function public.accept_offer(uuid) to authenticated, service_role;
