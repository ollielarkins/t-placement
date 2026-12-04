-- A college's reason for pausing or ending a placement is not read by the employer, and a
-- reason does not stay on a placement after it has moved on.
--
-- What was wrong: 20261204101200 took the college's decision on a placement, and a student's
-- cancellation, off the row the employer reads. A reason for pausing or ending a placement
-- stayed there whoever wrote it. A college pauses a placement when a student says they do
-- not feel safe, and has to give a reason: every member of the employer read it at once.
-- And the reason was kept when the placement moved on without a new one, so a placement in
-- progress again still carried the words it was paused with.
--
-- Now: the reason on the placement itself (placements.status_reason) is only ever the
-- employer's own, for the step the placement is at; any other step clears it. What the
-- college or the student says goes to placement_decisions, which the employer cannot read
-- and which now keeps one row for each step they took: approved, rejected, cancelled,
-- paused, in progress again, complete, ended early. The employer still sees that a
-- placement is paused and that the college paused it (placements.paused_by_side). If the
-- college wants the employer to know why, it can say so in the placement's conversation.

-- ---------------------------------------------------------------------------
-- One row for each step the student's side took
-- ---------------------------------------------------------------------------

alter table public.placement_decisions add column status public.placement_status;

-- The rows there are hold a decision or a cancellation.
update public.placement_decisions d
set status = case when p.status in ('rejected', 'cancelled') then p.status else 'approved' end
from public.placements p
where p.id = d.placement_id;

alter table public.placement_decisions alter column status set not null;
alter table public.placement_decisions drop constraint placement_decisions_pkey;
alter table public.placement_decisions add primary key (placement_id, status);

comment on table public.placement_decisions is
  'What the college or the student did to a placement and the reason they gave, one row for each status they moved it to. Read by the student, the student''s college and T-Placement admins, never by the employer.';

-- A reason a college gave for a pause that is still in force moves across. For a placement
-- that ended early there is no record of which side ended it, so those stay where they are.
insert into public.placement_decisions (placement_id, status, reason, decided_at)
select p.id, 'paused', left(pg_catalog.btrim(p.status_reason, E' \t\n\r'), 2000), p.updated_at
from public.placements p
where p.status = 'paused' and p.paused_by_side = 'college' and not private.is_blank(p.status_reason)
on conflict (placement_id, status) do nothing;

-- A reason left over from an earlier pause goes: the placement has moved on.
update public.placements set status_reason = null
where status_reason is not null
  and (status in ('in_progress', 'complete') or (status = 'paused' and paused_by_side = 'college'));

alter table public.placements
  add constraint placements_college_pause_reason_kept_elsewhere
  check (not (status = 'paused' and paused_by_side = 'college') or status_reason is null);

comment on column public.placements.status_reason is
  'The employer''s own reason for the status the placement is at, for both sides to read. What the college or the student said is in placement_decisions.';

-- ---------------------------------------------------------------------------
-- The two functions that write a reason
-- ---------------------------------------------------------------------------

-- The college approves or refuses a placement. As 20261204101200 wrote it, with the status
-- kept on the decision.
create or replace function public.decide_placement(
  p_placement_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  next_status public.placement_status := case when p_approve then 'approved' else 'rejected' end;
begin
  if p_approve is null then
    raise exception 'Choose whether to approve the placement.' using errcode = 'P0001';
  end if;
  if not private.can_see_placement(p_placement_id) then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  select * into p from public.placements where id = p_placement_id for update;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  if not private.is_college_staff_for(p.student_id) then
    raise exception 'Only staff at the student''s college can approve placements.' using errcode = '42501';
  end if;
  if p.status <> 'awaiting_approval' then
    raise exception 'This placement is not waiting for approval.' using errcode = 'P0001';
  end if;
  if not p_approve and private.is_blank(p_reason) then
    raise exception 'Give the student a reason.' using errcode = 'P0001';
  end if;
  if p_approve and p.employer_id is not null then
    perform private.require_active_employer(p.employer_id, false);
  end if;

  update public.placements set
    status = next_status,
    college_decided_at = now()
  where id = p.id;

  insert into public.placement_decisions (placement_id, status, decided_by, reason)
  values (p.id, next_status, uid,
          case when not private.is_blank(p_reason) then pg_catalog.btrim(p_reason, E' \t\n\r') end)
  on conflict (placement_id, status) do update
    set decided_by = excluded.decided_by, reason = excluded.reason, decided_at = now();

  perform private.notify(p.student_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  if p.employer_id is not null then
    perform private.notify_org(p.employer_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  end if;
end;
$$;

-- Moves a placement on: start, pause, restart, complete, end early, or (the student, while
-- waiting for the college) cancel. As 20261204101200 wrote it, except for where the reason
-- goes: on the placement when the employer gives it, and to placement_decisions when the
-- college or the student does. A step taken without a reason leaves none behind.
create or replace function public.set_placement_status(
  p_placement_id uuid,
  p_status public.placement_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.require_user();
  p public.placements;
  is_student boolean;
  is_employer boolean;
  is_college boolean;
  is_staff boolean;
  allowed boolean;
  for_both_sides boolean;
  given_reason text := case when not private.is_blank(p_reason) then pg_catalog.btrim(p_reason, E' \t\n\r') end;
begin
  if p_status is null then
    raise exception 'Choose a status.' using errcode = 'P0001';
  end if;
  if not private.can_see_placement(p_placement_id) then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;
  select * into p from public.placements where id = p_placement_id for update;
  if not found then
    raise exception 'Placement not found.' using errcode = 'P0001';
  end if;

  is_student := p.student_id = uid;
  is_employer := p.employer_id is not null and private.is_member(p.employer_id);
  is_college := private.is_college_staff_for(p.student_id);
  is_staff := is_employer or is_college;
  -- Only the employer's own words go where the employer reads them.
  for_both_sides := is_employer and not is_college and not is_student;

  allowed := case
    when is_student and p.status = 'awaiting_approval' and p_status = 'cancelled' then true
    when is_staff and p.status = 'approved' and p_status = 'in_progress' then true
    when is_staff and p.status = 'in_progress' and p_status in ('paused', 'complete') then true
    when is_staff and p.status = 'paused' and p_status = 'in_progress' then true
    when is_staff and p.status in ('approved', 'in_progress', 'paused') and p_status = 'ended_early' then true
    else false
  end;
  if not allowed then
    raise exception 'You cannot move this placement from % to %.', p.status, p_status using errcode = 'P0001';
  end if;
  if p_status in ('paused', 'ended_early') and given_reason is null then
    raise exception 'Give a reason.' using errcode = 'P0001';
  end if;

  if p_status = 'in_progress' then
    if p.status = 'paused' and p.paused_by_side = 'college' and not is_college then
      raise exception 'The college paused this placement, so only the college can restart it.' using errcode = 'P0001';
    end if;
    if p.employer_id is not null then
      perform private.require_active_employer(p.employer_id, is_employer);
    end if;
  end if;

  update public.placements
  set status = p_status,
      status_reason = case when for_both_sides then given_reason end,
      paused_by_side = case
        when p_status = 'paused' then case when is_college then 'college' else 'employer' end
      end
  where id = p.id;

  if not for_both_sides then
    insert into public.placement_decisions (placement_id, status, decided_by, reason)
    values (p.id, p_status, uid, given_reason)
    on conflict (placement_id, status) do update
      set decided_by = excluded.decided_by, reason = excluded.reason, decided_at = now();
  end if;

  if not is_student then
    perform private.notify(p.student_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  end if;
  perform private.notify_college_of(p.student_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  if p.employer_id is not null then
    perform private.notify_org(p.employer_id, 'placement_' || p_status::text, jsonb_build_object('placement_id', p.id));
  end if;
end;
$$;
