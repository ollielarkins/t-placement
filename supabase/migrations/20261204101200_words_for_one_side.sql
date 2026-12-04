-- Words written for one side are read by that side only.
--
-- What was wrong:
--   * The reason T-Placement gives when it suspends or turns down an organisation was kept
--     on the organisation's own row (organisations.status_note). That row is read by every
--     college, by any student placed with the employer and, once the organisation is
--     verified, by everyone signed in. So they all read the reason, which can name people
--     and what they are said to have done. The same row gave out the id of the admin who
--     verified the organisation and of the person who set it up.
--   * A college's reason for refusing a placement is written for the student, and a
--     student's reason for cancelling is the student's own. Both were kept in
--     placements.status_reason, which every member of the employer reads, next to the id of
--     the member of staff who decided.
--   * Everyone signed in could read how each college approves placements (by hand or
--     automatically) and which email domains it trusts.
--
-- Now:
--   * The note is kept in organisation_status_notes, which only the organisation's members
--     and T-Placement admins can read. organisations.status_note stays as a column, always
--     empty, so that a query naming it still runs. verified_by and created_by can no longer
--     be selected through the API.
--   * The college's decision (who decided and the reason or note given) and a student's
--     cancellation are kept in placement_decisions, which the student, the student's college
--     and T-Placement admins can read. placements.status_reason holds only what both sides
--     may read: why a placement was paused or ended. placements.college_decided_by is gone.
--   * Of a college's own row, signed-in users can select organisation_id and nothing else.
--     The college's staff and T-Placement admins read the rest with college_settings().
--
-- Statistics are kept for none of the new columns of words or the one that points at a
-- person (see 20261204100900 and 20261204101100).

-- ---------------------------------------------------------------------------
-- The note on an organisation's status
-- ---------------------------------------------------------------------------

-- What T-Placement wrote the last time it set the organisation's status, if it wrote
-- anything. One row per organisation at most; no row means no note.
create table public.organisation_status_notes (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  note text not null check (char_length(note) between 1 and 2000),
  written_at timestamptz not null default now()
);

alter table public.organisation_status_notes enable row level security;
revoke all on public.organisation_status_notes from anon, authenticated;
grant select on public.organisation_status_notes to authenticated;

create policy "Members and T-Placement admins read the note"
  on public.organisation_status_notes for select to authenticated
  using (private.is_member(organisation_id) or private.is_admin());

create trigger audit after insert or update or delete on public.organisation_status_notes
  for each row execute function private.audit();

-- Keeps the note given with a change of status, or removes the old one when none is given.
-- Called by the functions that change an organisation's status, which have already checked
-- who is asking.
create function private.keep_status_note(org uuid, new_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blank(new_note) then
    delete from public.organisation_status_notes where organisation_id = org;
  else
    insert into public.organisation_status_notes (organisation_id, note)
    values (org, pg_catalog.btrim(new_note, E' \t\n\r'))
    on conflict (organisation_id) do update set note = excluded.note, written_at = now();
  end if;
end;
$$;

revoke all on function private.keep_status_note(uuid, text) from public, anon, authenticated;

-- The notes there are now move across, and the old column is emptied and kept empty.
insert into public.organisation_status_notes (organisation_id, note)
select o.id, left(pg_catalog.btrim(o.status_note, E' \t\n\r'), 2000)
from public.organisations o
where not private.is_blank(o.status_note);

update public.organisations set status_note = null where status_note is not null;

alter table public.organisations
  add constraint organisations_status_note_kept_elsewhere check (status_note is null);

comment on column public.organisations.status_note is
  'Always empty. The note is in organisation_status_notes, which only the organisation and T-Placement can read.';

-- Who verified an organisation and who set it up stay in the database (and in the audit
-- log, for admins) but are not given out with the row. Column by column, because a grant on
-- the whole table would include them: a column added to this table later has to be granted
-- here to be read.
revoke select on public.organisations from authenticated;
grant select (
  id, type, name, address_line1, address_line2, town, postcode, region, latitude, longitude, website,
  status, status_note, verified_at, created_at, updated_at
) on public.organisations to authenticated;

-- Sets an organisation's status, with the note for its members, and tells them. As
-- 20261204100700 wrote it, except that the note goes where only they and T-Placement can
-- read it.
create or replace function private.set_organisation_status(
  org uuid,
  new_status public.verification_status,
  note text,
  decided_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organisations set
    status = new_status,
    verified_at = case when new_status = 'verified' then now() else verified_at end,
    verified_by = case when new_status = 'verified' then decided_by else verified_by end
  where id = org;
  perform private.keep_status_note(org, note);

  -- A suspended or rejected employer's listings stop being visible straight away.
  if new_status in ('rejected', 'suspended') then
    update public.listings set status = 'paused' where employer_id = org and status = 'live';
  end if;

  perform private.notify_org(org, 'organisation_' || new_status::text,
    jsonb_build_object('organisation_id', org));
end;
$$;

-- Suspends every verified employer whose insurance has run out, and says why. As
-- 20261204100200 wrote it, with the note kept in the same place as any other.
create or replace function private.suspend_employers_without_insurance()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
  suspended integer := 0;
begin
  for org in
    select o.id from public.organisations o
    where o.type = 'employer' and o.status = 'verified' and not private.employer_is_active(o.id)
    order by o.id
    for no key update
  loop
    update public.organisations set status = 'suspended' where id = org;
    perform private.keep_status_note(org,
      'Your insurance has run out. Upload your new certificate so that T-Placement can check it.');
    update public.listings set status = 'paused' where employer_id = org and status = 'live';
    perform private.notify_org(org, 'organisation_suspended', jsonb_build_object('organisation_id', org));
    suspended := suspended + 1;
  end loop;
  return suspended;
end;
$$;

-- ---------------------------------------------------------------------------
-- The college's decision on a placement, and a student's cancellation
-- ---------------------------------------------------------------------------

-- How the wait for the college ended, as the student and the college see it: who decided
-- (a member of the college's staff, or the student who cancelled) and the reason or note
-- they gave. One row per placement at most. A placement that a college approves
-- automatically has no row.
create table public.placement_decisions (
  placement_id uuid primary key references public.placements (id) on delete cascade,
  decided_by uuid references public.profiles (id) on delete set null,
  reason text check (char_length(reason) between 1 and 2000),
  decided_at timestamptz not null default now()
);

alter table public.placement_decisions enable row level security;
revoke all on public.placement_decisions from anon, authenticated;
grant select on public.placement_decisions to authenticated;

-- The student, staff at the student's college and T-Placement admins. Not the employer.
create function private.can_see_placement_decision(placement uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.placements p
    where p.id = placement
      and (
        p.student_id = (select auth.uid())
        or private.is_college_staff_for(p.student_id)
        or private.is_admin()
      )
  )
$$;

revoke all on function private.can_see_placement_decision(uuid) from public, anon, authenticated;
-- Row-level security policies call it as the signed-in user.
grant execute on function private.can_see_placement_decision(uuid) to authenticated;

create policy "Student, college and T-Placement admins read the decision"
  on public.placement_decisions for select to authenticated
  using (private.can_see_placement_decision(placement_id));

create trigger audit after insert or update or delete on public.placement_decisions
  for each row execute function private.audit();

-- The audit log names the row that changed. As 20261202210300 wrote it, with the placement
-- as the name of a row that has no id of its own.
create or replace function private.audit()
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
    coalesce(r ->> 'id', r ->> 'profile_id', r ->> 'organisation_id',
             (r ->> 'user_id') || '/' || (r ->> 'organisation_id'), r ->> 'placement_id'),
    old_row,
    new_row
  );
  return null;
end;
$$;

-- What is there now moves across: who decided, and the words kept with a placement that was
-- refused, cancelled or approved and has not yet started (nothing else writes a reason
-- before a placement starts).
insert into public.placement_decisions (placement_id, decided_by, reason, decided_at)
select p.id,
       case when p.status = 'cancelled' then p.student_id else p.college_decided_by end,
       case when p.status in ('approved', 'rejected', 'cancelled')
            then left(nullif(pg_catalog.btrim(p.status_reason, E' \t\n\r'), ''), 2000) end,
       coalesce(p.college_decided_at, p.updated_at)
from public.placements p
where p.college_decided_by is not null
   or (p.status in ('approved', 'rejected', 'cancelled') and not private.is_blank(p.status_reason));

update public.placements set status_reason = null
where status in ('awaiting_approval', 'approved', 'rejected', 'cancelled') and status_reason is not null;

alter table public.placements drop column college_decided_by;

-- The reason kept on the placement itself is read by the employer, so it is only ever a
-- reason for pausing or ending a placement that has started or been approved to start.
alter table public.placements
  add constraint placements_reason_is_for_both_sides
  check (status not in ('awaiting_approval', 'approved', 'rejected', 'cancelled') or status_reason is null);

comment on column public.placements.status_reason is
  'Why the placement was paused or ended, for both sides to read. A college''s decision and a student''s cancellation are in placement_decisions.';

-- The college approves or refuses a placement. As 20261204100200 wrote it, except that who
-- decided and the reason go to placement_decisions.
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

  insert into public.placement_decisions (placement_id, decided_by, reason)
  values (p.id, uid, case when not private.is_blank(p_reason) then pg_catalog.btrim(p_reason, E' \t\n\r') end)
  on conflict (placement_id) do update
    set decided_by = excluded.decided_by, reason = excluded.reason, decided_at = now();

  perform private.notify(p.student_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  if p.employer_id is not null then
    perform private.notify_org(p.employer_id, 'placement_' || next_status::text, jsonb_build_object('placement_id', p.id));
  end if;
end;
$$;

-- Moves a placement on: start, pause, restart, complete, end early, or (the student, while
-- waiting for the college) cancel. As 20261204100200 wrote it, except that a student's
-- reason for cancelling goes to placement_decisions.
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
  if p_status in ('paused', 'ended_early') and private.is_blank(p_reason) then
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
      status_reason = case
        when p_status = 'cancelled' then null
        else coalesce(nullif(trim(p_reason), ''), status_reason)
      end,
      paused_by_side = case
        when p_status = 'paused' then case when is_college then 'college' else 'employer' end
      end
  where id = p.id;

  -- Only the student cancels, and only before the college has decided.
  if p_status = 'cancelled' then
    insert into public.placement_decisions (placement_id, decided_by, reason)
    values (p.id, uid, case when not private.is_blank(p_reason) then pg_catalog.btrim(p_reason, E' \t\n\r') end)
    on conflict (placement_id) do update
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

-- ---------------------------------------------------------------------------
-- A college's settings
-- ---------------------------------------------------------------------------

-- Everyone signed in can see which organisations are colleges, and no more than that.
revoke select on public.colleges from authenticated;
grant select (organisation_id) on public.colleges to authenticated;

-- A college's settings, for its own staff and for T-Placement admins. Anyone else gets no
-- row, the same as for an id that is not a college, so the answer says nothing about
-- whether a college exists. To change the settings a college's admin updates
-- colleges.approval_mode and colleges.email_domains as before.
create function public.college_settings(p_college_id uuid)
returns table (organisation_id uuid, ukprn text, approval_mode text, email_domains text[])
language sql
stable
security definer
set search_path = ''
as $$
  select c.organisation_id, c.ukprn, c.approval_mode, c.email_domains
  from public.colleges c
  where c.organisation_id = p_college_id
    and (select auth.uid()) is not null
    and (private.is_member(c.organisation_id) or private.is_admin())
$$;

revoke all on function public.college_settings(uuid) from public, anon;
grant execute on function public.college_settings(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- No statistics for the new columns of words, or for the one that points at a person
-- ---------------------------------------------------------------------------

do $$
begin
  perform private.keep_no_statistics('public.organisation_status_notes', 'note');
  perform private.keep_no_statistics('public.placement_decisions', 'reason');
  perform private.keep_no_statistics('public.placement_decisions', 'decided_by');
end;
$$;
