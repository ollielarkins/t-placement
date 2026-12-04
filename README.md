# T-Placement

The national T Level placement platform: students find and apply for industry placements, employers list them, colleges approve them, and DfE sees the national picture.

Build spec: [T-Placement platform build spec](https://claude.ai/artifact/EUeFoGmZD4sg6VB7XayMFY)

Most of the people who will use it are 16 to 18, so who can see and do what comes before everything else. The rules for working in this repository are in [CLAUDE.md](CLAUDE.md).

## What's here so far

| Phase | What | Where |
| --- | --- | --- |
| 1 | The database: tables, access rules, the steps of the process, audit log, DfE's figures | `supabase/migrations/` |
| 2 | The web app: sign-in, the employer's side, and the pages T-Placement's own staff use to check employers | `src/` |

Not built yet: the student, college and DfE screens, emails for notifications and invitations, the public pages, and putting it live.

### What an employer can do

- Create an account (email first, then a password), set up their organisation, and invite colleagues as admins or members. Invitations are links the admin passes on; they are not emailed yet.
- Give T-Placement what it needs to check them: a safeguarding lead, employer's liability insurance and a risk assessment. Nothing they list can be seen by students until T-Placement has verified them.
- Write listings, then publish, pause and close them.
- See who has applied, shortlist, make offers and turn applications down with a reason.
- Confirm that a placement has started, pause it, end it early or mark it complete, and confirm or query the hours a student logs.
- Message a student about an application or a placement. The student's college can read those messages.
- Report a concern about a placement. It goes to T-Placement and to the student's college.
- See what is waiting for them on a dashboard, and read their notifications.
- Leave their organisation. Its only admin makes a colleague an admin first, unless nobody else is left in it.

### What T-Placement's own staff can do

- See the employers waiting to be checked, download their documents, mark documents as checked, and verify, reject or suspend an employer.
- Read the concerns that have been raised, mark each one as being looked into, and close it once it has been dealt with.
- Pause one of an employer's listings. Only T-Placement can make it live again.
- Make one of an organisation's people its admin, when it has none.

T-Placement staff are made by hand, in the database: `update public.profiles set role = 'admin' where id = '<user id>';`

Accounts are deleted by hand too, in the Supabase dashboard (Authentication, Users, Delete user), never from the app. Their profile, memberships and notifications go with them, and for a student their record, applications, placements, hours and the conversations about those. Messages they wrote on other people's conversations and concerns they raised stay, shown as written by a deleted account. An organisation whose only admin is deleted has no admin until T-Placement makes one of its people an admin, on the employer's page. T-Placement's admins are told, and so are its members when they open their team page.

## How it is put together

- Next.js (App Router, TypeScript) running on Cloudflare Workers through OpenNext. Supabase for the database, sign-in and file storage.
- The browser only ever talks to our own site. College networks often block `supabase.co`, so every call to Supabase is made on the server, as the signed-in person. There is no Supabase client in the browser and no secret key in the app.
- Because every query runs as the signed-in person, row-level security in the database decides what they can see and change. The app's own checks (`requireUser`, `requireEmployer`, `requireAdmin` in `src/lib/auth/session.ts`) send people to the right place; the database is the boundary.
- `src/proxy.ts` runs before every request: it checks that form posts come from our own pages, keeps the session fresh, sends signed-out visitors to sign in, and sets the security headers.
- Every form works with JavaScript switched off.
- Uploaded files are treated as untrusted: the type is worked out from the file's first bytes, and files are only ever sent back as downloads.

Next.js is pinned at exactly 16.4.6. A newer version built without complaint and then failed when run on Cloudflare, so run `npm run test:e2e:cf` before raising it.

### The database

| Migration | What it does |
| --- | --- |
| `20261202210000_core_schema.sql` | Every table for students, employers, colleges and DfE, plus the 15 T Level routes |
| `20261202210100_access_rules.sql` | Row-level security: who can see and change what, per role |
| `20261202210200_workflows.sql` | The steps of the process as database functions (below) |
| `20261202210300_audit_and_national_stats.sql` | Audit log on every important table, and DfE's national figures |
| `20261203090000_document_storage.sql` | Private file storage for an organisation's documents, and the admin's document check |
| `20261203090100_account_safety.sql` | A password set before an email address was confirmed is thrown away; one organisation per person |
| `20261203090200_invitations_and_team_roles.sql` | Invitation preview and cancelling, tighter sending, admin and member roles, an organisation always keeps an admin |
| `20261203090300_employer_verification.sql` | What "verified" requires, what is fixed once an organisation has been checked, asking to be checked again |
| `20261203090400_listings_and_student_summaries.sql` | Listing status changes, and the little an employer is told about a student |
| `20261203090500_message_and_report_notifications.sql` | Notifications for new messages and for concerns |
| `20261203100000_my_invitations.sql` | The invitations waiting for whoever is signed in |
| `20261203100100_organisation_members.sql` | An organisation's members with their sign-in addresses |
| `20261203100200_thread_participants.sql` | Who has written on a message thread |
| `20261204100000_no_email_change_by_users.sql` | Nobody changes their own sign-in address, and a password never follows an account to another address |
| `20261204100100_concerns_hidden_from_their_subject.sql` | The person a concern is about cannot read it |
| `20261204100200_employers_must_be_active.sql` | An employer takes students only while verified with checked insurance in date, and only on a live listing |
| `20261204100300_closed_conversations.sql` | A conversation that is over takes no more messages; an employer that is not verified cannot write |
| `20261204100400_invitations_and_leaving.sql` | An invitation counts only while its sender could still send it; anyone but the only admin can leave |
| `20261204100410_removals_wait_their_turn.sql` | Removing someone counts only if whoever does it is still an admin when it happens |
| `20261204100500_staff_access_follows_membership.sql` | What college and DfE staff can see follows their membership and their organisation's standing |
| `20261204100600_listing_terms_and_freed_places.sql` | A closed listing stays closed, a placement keeps the terms agreed, and a place given up reopens a full listing as paused |
| `20261204100700_verify_what_was_shown.sql` | An employer is verified only as it was when the admin checked it; a new name before then sends its documents back to be checked |
| `20261204100800_documents_by_admins_files_written_once.sql` | Only an organisation's admins add and remove its documents; every file is checked when it is stored |
| `20261204100900_no_statistics_on_private_columns.sql` | The database's estimated counts say nothing about a person, a student or a concern |
| `20261204101000_what_a_student_account_opens.sql` | What a student account can do, and only once their college has confirmed them |
| `20261204101100_no_statistics_on_names_and_words.sql` | Estimated counts cannot spell out a name, a message or an invitation's link |
| `20261204101200_words_for_one_side.sql` | A note written for one side is read by that side only |
| `20261204101300_placement_reasons_by_side.sql` | A college's reason for pausing or ending a placement is kept from the employer |
| `20261204101400_hours_that_can_be_trusted.sql` | Only the hours an employer was shown are confirmed, and none from before the college approved the placement |
| `20261204101500_limits_on_what_costs_others.sql` | Limits on messages, reports and invitations; notifications do not pile up |
| `20261204101600_limits_on_what_people_write.sql` | Limits on the length of what people write, dates that are real days, and no blank names or titles |
| `20261204101700_concerns_reach_who_can_act.sql` | Concerns go to everyone who can act on them, name only people involved, and can be closed |
| `20261204101800_one_answer_for_outsiders.sql` | Someone outside an organisation gets the same answer whether or not it exists |
| `20261204101900_names_given_by_their_owner.sql` | A name is kept only once the person who owns the address gives it |
| `20261204102000_people_can_be_deleted.sql` | A person's account can be deleted; what they wrote for others stays, without their name |
| `20261204102100_nothing_new_from_an_organisation_on_hold.sql` | While an organisation is suspended, or an employer it had verified is sent back, nothing students read can change: its details, its published listings, its people's names |
| `20261204102200_only_tplacement_lifts_its_pause.sql` | A listing T-Placement pauses can be made live again only by T-Placement |
| `20261204102300_a_suspended_college_approves_nothing.sql` | A placement is approved automatically only while the student's college is verified |
| `20261204102400_concern_history_for_every_admin.sql` | Every admin reads the history of a concern that names nobody |
| `20261204102500_concerns_counted_only_by_who_may_read_them.sql` | Concerns and the audit log are read through functions, so nobody can count the rows kept from them |
| `20261204102600_blank_means_nothing_to_read.sql` | An answer that is needed must have something a person can read: characters that show as nothing do not count |
| `20261204102700_a_way_out_of_every_organisation.sql` | Anyone can leave an organisation, except its only admin while others are in it; T-Placement can make one of an organisation's people its admin, and is told when an organisation has none |
| `20261204102800_a_reinstated_college_is_told_of_concerns.sql` | A college verified again is told of the concerns raised while it was suspended |
| `20261204102900_names_on_threads_as_written.sql` | A thread shows each person who wrote on it by the name they had on their side: someone who has left keeps the name they had when they left |
| `20261204103000_tplacement_pause_outlasts_a_full_listing.sql` | T-Placement's pause outlasts a listing filling up: when a place comes free, the listing reopens still paused by T-Placement |
| `20261204103100_messages_and_concerns_need_words.sql` | A message or a concern must have something a person can read |
| `20261204103200_tplacement_invitations_end_with_a_hold.sql` | Invitations T-Placement sent to an organisation are withdrawn when the organisation goes on hold |

Migrations are only ever added. One that has been pushed is never edited.

The existing `waitlist` and `partner_applications` tables are not touched.

Reads are normal Supabase queries; row-level security filters what each person sees. Concerns and the audit log are the exception: nobody reads those tables directly, only through `concerns()` and `audit_entries()` below, which return the rows the caller may read and can be filtered, ordered and paged like a table. Every status change goes through a function, called with `supabase.rpc(...)`:

| Function | Who calls it | What it does |
| --- | --- | --- |
| `complete_student_onboarding` | Student | Sets up the student record; a college email address confirms the college link straight away |
| `create_employer_organisation` | Employer | Creates the organisation (waiting to be checked) with the caller as its admin |
| `invite_to_organisation`, `cancel_invitation` | Organisation admins | Invites someone by email address; withdraws an invitation |
| `invitation_preview`, `my_invitations`, `accept_invitation` | The person invited | Shows what is on offer; lists invitations waiting for their address; joins |
| `set_membership_role` | Organisation admins, T-Placement admin | Makes someone in the organisation an admin or a member |
| `leave_organisation` | Anyone in an organisation | Leaves it. While others are in it, its only admin cannot leave until one of them is an admin |
| `organisation_members` | Members, T-Placement admin | The people in an organisation, with their sign-in addresses |
| `resubmit_organisation` | Organisation admins | Asks T-Placement to look again after a rejection |
| `set_student_college_link` | College staff | Confirms or rejects a student who chose their college |
| `admin_check_document` | T-Placement admin | Marks a document as checked |
| `admin_verify_employer` | T-Placement admin | Verifies an employer, only if its details are the ones the admin checked |
| `admin_set_organisation_status` | T-Placement admin | Rejects or suspends an organisation with a reason, taking its listings down; verifies a college or DfE |
| `admin_set_report_status` | T-Placement admin | Marks a concern as being looked into, closed, or open again |
| `concerns` | Anyone signed in | The concerns they may read: their own; every one for a T-Placement admin, and those on their students' placements for college staff; never one about themselves |
| `audit_entries` | T-Placement admin | The audit log, optionally of one record, without the entries of a concern about the caller |
| `college_settings` | College staff, T-Placement admin | A college's approval mode and email domains |
| `set_listing_status` | Employer, T-Placement admin | Publishes, pauses, reopens and closes a listing. A listing T-Placement pauses stays paused until T-Placement makes it live again |
| `apply_to_listing`, `withdraw_application` | Student | Applies to a live listing; withdraws |
| `set_application_status` | Employer | Shortlists, offers or turns down (with a reason) |
| `employer_student_summaries` | Employer | College, route and subject of the students who applied or are placed with them, and nothing else |
| `accept_offer` | Student | Creates the placement, waiting for college approval; closes the listing when places are full |
| `log_self_found_placement` | Student | A placement the student found; the employer doesn't need to be on T-Placement |
| `decide_placement` | College staff | Approves or rejects. Nothing starts without this |
| `set_placement_status` | Employer, college, student | Start, pause, resume, end early, complete, cancel |
| `log_hours`, `review_hours` | Student, employer | Hours logged daily and confirmed as shown; completion needs confirmed hours to reach the target |
| `thread_participants` | Anyone who can read the thread | Who has written on a message thread, which side they are on, and the name they had on that side |
| `national_placement_stats` | DfE | Supply and demand by region and route; figures of 1 to 4 are hidden |

Notifications are written to the `notifications` table by these functions and shown in the app. Sending them as emails comes in a later phase.

## Running it on your own machine

Needs Node 22 and Docker.

```bash
npm ci
npx supabase start     # a local Supabase: database, sign-in, storage and a mail catcher
npm run env:local      # writes .env.local and .dev.vars from the local Supabase
npm run dev            # http://localhost:3000
```

Emails are not sent anywhere: read them in the local mail catcher at http://127.0.0.1:54324.

After adding a migration: `npx supabase db reset`, then `npm run types:db` to regenerate `src/lib/supabase/database.types.ts`.

## Tests

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm run lint`, `npm run typecheck` | Code style and types | |
| `npm test` | Unit tests | |
| `npm run test:db` | Rebuilds a throwaway database from the migrations and checks, as each kind of user, what they can see and do | `DATABASE_ADMIN_URL` set to a superuser connection |
| `npm run test:e2e` | Browser tests against the built app, with and without JavaScript | `npx supabase start`, `npm run env:local`, `npm run build` |
| `npm run test:e2e:cf` | The same browser tests against the Cloudflare build | `npm run cf:build` |

```bash
DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:54322/postgres npm run test:db
```

Port 54322 with password `postgres` is the database that `supabase start` runs. Each test file gets its own copy of the freshly built database; `KEEP_TEST_DBS=1` keeps the copies for a look afterwards.

The browser tests add people and organisations to the local database every time they run and never remove them. Run `npx supabase db reset` now and then to start again from empty.

All of these run on every pull request (`.github/workflows/ci.yml`).

## Putting it live (not done yet)

Use a separate development project first. Real student data never goes into development.

The database:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

The live project (`iqksuzqqpicfqjsubyvr`) holds the waitlist. These migrations leave the waitlist tables alone, but push them there only once they've been tried on the development project.

Sign-in settings on the hosted project must match `supabase/config.toml`, because the app relies on them:

- Confirm email: on. Nobody gets a session until they have proved they own the address.
- Secure email change: on.
- Require the current password to change a password: on.
- Minimum password length: 10.
- Site URL: the address of the app. The email templates in `supabase/templates/` link to it, and they need to be set on the hosted project too.

File uploads are limited to 10 MB in the app and in the storage bucket, so the project's own upload limit must be at least that.

Switch on the `pg_cron` extension on the hosted project before pushing the migrations. They then schedule a daily job that suspends employers whose insurance has run out, pauses their listings and tells them and the colleges with students placed there. If `pg_cron` is switched on later, schedule the job by hand:

```sql
select cron.schedule('suspend-employers-without-insurance', '10 0 * * *', 'select private.suspend_employers_without_insurance()');
```

Without the job, nobody is told when an employer's insurance runs out, and it stays marked as verified. The database still checks the insurance date every time: students stop seeing its listings, and it cannot make offers, start placements, confirm hours or publish listings.

The app, on Cloudflare:

- Set `SITE_URL`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as variables on the Worker. Never put production values in a `.env` file: those files are compiled into the build.
- `POSTCODE_LOOKUP_URL` is optional. When set to `https://api.postcodes.io`, organisations and listings get map coordinates from their postcode.
- Build from a clean checkout: `npm ci && npm run cf:build`.

## Decisions to check

These were assumptions made while building. Change them if the colleges or the spec say otherwise.

- Students must be at least 15 at sign-up.
- Signing in with an email on a college's listed domains confirms the college link automatically.
- Pending students are visible to their chosen college (so staff can confirm them), but their applications and placements are not until confirmed.
- Employers never see the student record (date of birth, phone, support needs): only the name, college, route and subject, and what the student wrote to them.
- An employer can only be verified once it has a safeguarding lead, checked insurance that has not expired, and a checked risk assessment. Once verified, its name and its Companies House and charity numbers can only be changed by T-Placement.
- A person belongs to one organisation.
- Only an organisation's admins can invite and remove people, change roles, and give or delete the documents for its checks. Any member can work on listings, applications, placements and messages.
- Only a verified organisation can invite people. Invitations T-Placement sent are withdrawn when an organisation is suspended or sent back to be checked; T-Placement can invite someone again during the hold, on purpose. Anyone can leave an organisation, except its only admin while others are still in it. When an organisation is left with no admin, T-Placement's admins are told, and can make one of its people its admin.
- Someone who has left an organisation is shown on the threads they wrote on by the name they had when they left, whatever they call themselves afterwards. People who left before names were kept this way are shown by their side, such as "A colleague".
- An employer can make offers, start placements, confirm hours and publish listings only while it is verified and has checked insurance that is in date.
- Changing the organisation's name or Companies House or charity number before it is verified sends its documents back to be checked.
- While T-Placement has suspended an organisation (or sent an employer it had verified back to be checked), its details, its published listings and its people's names cannot be changed: students and colleges still read them. Drafts, documents, the safeguarding lead, pausing and closing still can.
- A listing T-Placement pauses stays paused until T-Placement makes it live again, also when it fills up and a place then comes free. The employer can still close it. Listings paused by a suspension come back to the employer once it is verified again.
- Nobody can change their own sign-in address.
- Sign-up asks only for an email address. People give their name once they have proved they own it, so nobody can put a name on someone else's address.
- A concern is never shown to the person it is about.
- Listings need a description of 50+ characters, a route, a postcode and a start date to go live. A closed listing cannot be reopened.
- Only what a person can read counts as an answer, a message or a concern. Characters that show as nothing (zero-width spaces, Braille blanks and the like) are not counted, nor is white space at either end. A description's 50 characters are counted the same way.
- An employer can make more offers than a listing has places. The listing closes when the places are filled. If a student then gives up their place, the listing comes back paused, unless the employer closed it for good.
- A conversation closes when the application or placement it is about is over, and waits until the student's college has confirmed the student. An employer that is not verified cannot write.
- A student needs a college that has confirmed them before they can apply, accept an offer or record a placement they found themselves.
- The database limits how many messages (10 a minute, 500 a day), reports (20 in ten minutes, 50 a day) and invitations (5 a day to one address, 200 a day per organisation) one account can send.
- Hours that have been confirmed cannot be changed.
- When a self-found placement's employer isn't on T-Placement, the college confirms the hours.
- Colleges can choose `auto_verified` approval mode, which approves platform placements with verified employers automatically, but only while T-Placement has the college verified.
- A suspended college cannot read concerns. When T-Placement verifies it again, its staff are told of the concerns raised in the meantime.
- Locations are stored as latitude and longitude, not PostGIS. Distance search can be added either way.
