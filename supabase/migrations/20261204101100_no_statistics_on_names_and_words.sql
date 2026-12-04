-- An estimated count does not spell out a name, a message or an invitation's token.
--
-- What was wrong: 20261204100900 stopped Postgres keeping statistics for a student's details
-- and for every column that points at a person, so that an estimated count (the API's
-- `Prefer: count=planned`) says nothing about them. It left the text columns of the other
-- tables alone. For text, Postgres keeps the values that several rows share, with how often
-- each occurs, and a list of about a hundred of the other stored values in order; and it
-- will compare text for the planner whoever is asking. So an account that can read one
-- profile, its own, could ask "how many people are called Sam Shared?" and be told, and
-- could ask "how many names come between Sa and Sb?", then "between Sam and San?", and
-- watch the answer move: a shared value is confirmed outright and found a letter at a time,
-- and the rest are narrowed down, more exactly the more rows there are. The same went for
-- what a concern says, a message, the note on a student's hours, an application's covering
-- note, the reason kept with a placement or an organisation, the name of an employer that
-- is not verified, and the token that opens an invitation.
--
-- Now: Postgres keeps no statistics for any column of text in these tables, nor for the
-- invitation token, and what it had gathered is thrown away. The only text left with
-- statistics is text that holds one of a fixed list of words, a public reference or ids:
--   audit_log.action, audit_log.table_name, colleges.approval_mode, colleges.ukprn,
--   employers.size_band, messages.sender_side, notifications.kind,
--   placements.paused_by_side, routes.slug, routes.name, documents.storage_path.
-- tests/db/planned-counts.test.mjs reads the catalogue and fails if a later migration adds
-- a column of text without doing the same (or naming it there as one of those).
--
-- Nobody searches these tables by an exact name or by the words of a message, so the
-- planner loses nothing it used. Columns of other types that hold something private were
-- dealt with in 20261204100900; email addresses are kept as citext, which Postgres does not
-- compare for the planner on behalf of someone who cannot read the rows.

do $$
begin
  -- People's names and how to reach them.
  perform private.keep_no_statistics('public.profiles', 'full_name');
  perform private.keep_no_statistics('public.profiles', 'preferred_name');
  perform private.keep_no_statistics('public.employers', 'safeguarding_lead_name');
  perform private.keep_no_statistics('public.employers', 'safeguarding_lead_phone');
  perform private.keep_no_statistics('public.placements', 'invited_employer_name');
  perform private.keep_no_statistics('public.placements', 'invited_employer_contact');

  -- What people have written to each other or about each other.
  perform private.keep_no_statistics('public.messages', 'body');
  perform private.keep_no_statistics('public.reports', 'body');
  perform private.keep_no_statistics('public.applications', 'cover_note');
  perform private.keep_no_statistics('public.applications', 'status_reason');
  perform private.keep_no_statistics('public.hours_logs', 'note');
  perform private.keep_no_statistics('public.hours_logs', 'review_note');
  perform private.keep_no_statistics('public.placements', 'status_reason');
  perform private.keep_no_statistics('public.organisations', 'status_note');
  perform private.keep_no_statistics('public.documents', 'file_name');

  -- Where and what a placement is. A student's own placement is nobody else's business,
  -- and a listing is private until its employer publishes it.
  perform private.keep_no_statistics('public.placements', 'role_title');
  perform private.keep_no_statistics('public.placements', 'description');
  perform private.keep_no_statistics('public.placements', 'address_line1');
  perform private.keep_no_statistics('public.placements', 'town');
  perform private.keep_no_statistics('public.placements', 'postcode');
  perform private.keep_no_statistics('public.listings', 'title');
  perform private.keep_no_statistics('public.listings', 'description');
  perform private.keep_no_statistics('public.listings', 'address_line1');
  perform private.keep_no_statistics('public.listings', 'town');
  perform private.keep_no_statistics('public.listings', 'postcode');

  -- An organisation's details. An employer that has not been verified, or has been
  -- suspended or turned down, is not shown to other employers or to students.
  perform private.keep_no_statistics('public.organisations', 'address_line1');
  perform private.keep_no_statistics('public.organisations', 'address_line2');
  perform private.keep_no_statistics('public.organisations', 'town');
  perform private.keep_no_statistics('public.organisations', 'postcode');
  perform private.keep_no_statistics('public.organisations', 'website');
  perform private.keep_no_statistics('public.employers', 'sector');

  -- Postgres will not set the type of a column that a trigger names, so the two triggers
  -- that watch an organisation's name and registered numbers are taken off for the moment
  -- and put back as they were. This block is one statement: nothing can change a name or a
  -- number in between.
  drop trigger uncheck_documents_on_rename on public.organisations;
  perform private.keep_no_statistics('public.organisations', 'name');
  create trigger uncheck_documents_on_rename
    after update of name on public.organisations
    for each row when (new.name is distinct from old.name)
    execute function private.uncheck_documents_after_identity_change();

  drop trigger uncheck_documents_on_new_numbers on public.employers;
  perform private.keep_no_statistics('public.employers', 'companies_house_number');
  perform private.keep_no_statistics('public.employers', 'charity_number');
  create trigger uncheck_documents_on_new_numbers
    after update of companies_house_number, charity_number on public.employers
    for each row when (
      new.companies_house_number is distinct from old.companies_house_number
      or new.charity_number is distinct from old.charity_number
    )
    execute function private.uncheck_documents_after_identity_change();

  -- Whoever holds an invitation's token can open the invitation.
  perform private.keep_no_statistics('public.invitations', 'token');
end;
$$;
