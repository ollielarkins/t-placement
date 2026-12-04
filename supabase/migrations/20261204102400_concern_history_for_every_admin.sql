-- Every T-Placement admin reads the history of a concern that names nobody (new problem from
-- the re-check, a regression from the fix for #23 in 20261204100100).
--
-- The audit log's policy hid a concern's copies from the admin the concern is about with
--   not (table_name = 'reports' and coalesce(new about_user_id, old about_user_id) = my id)
-- Most concerns name nobody. Then the comparison is null, "not (true and null)" is null, and
-- the row was hidden from every admin, including the one who handled it: nobody at T-Placement
-- could see who had moved such a concern on, or when.
--
-- The comparison is now made so that "names nobody" counts as "not about me". The admin a
-- concern is about (named in the row as it was or as it became) still reads none of its copies.

drop policy "Admins see the audit log" on public.audit_log;

create policy "Admins see the audit log"
  on public.audit_log for select to authenticated
  using (
    private.is_admin()
    and not coalesce(
      table_name = 'reports'
      and ((new_row ->> 'about_user_id') = (select auth.uid())::text
           or (old_row ->> 'about_user_id') = (select auth.uid())::text),
      false)
  );
