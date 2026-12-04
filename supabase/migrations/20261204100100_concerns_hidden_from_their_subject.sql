-- The person a concern is about cannot read it, whatever their role.
--
-- reports holds safeguarding concerns. Until now a report could be read by every
-- T-Placement admin and by the staff of the student's college, including when one of them
-- was the person the report was about (about_user_id): a tutor reported by a student could
-- read the student's words, and so could an admin reported by an employer. The audit log
-- gave an admin the same text a second way, because it keeps a copy of every report.
--
-- Now:
--   * the person who raised a report still reads their own report;
--   * admins and the college's staff read a report unless it is about them;
--   * the audit log hides the copies of a report from the admin it is about.
-- The person it is about was already left out of the "report_raised" notification.

drop policy "Reporters, admins and the student's college see reports" on public.reports;
create policy "Reporters, admins and the student's college see reports" on public.reports
  for select to authenticated using (
    raised_by = (select auth.uid())
    or (
      about_user_id is distinct from (select auth.uid())
      and (
        private.is_admin()
        or exists (
          select 1 from public.placements p
          where p.id = reports.placement_id and private.is_college_staff_for(p.student_id)
        )
      )
    )
  );

drop policy "Admins see the audit log" on public.audit_log;
create policy "Admins see the audit log" on public.audit_log
  for select to authenticated using (
    private.is_admin()
    and not (
      table_name = 'reports'
      and coalesce(new_row ->> 'about_user_id', old_row ->> 'about_user_id') = (select auth.uid())::text
    )
  );
