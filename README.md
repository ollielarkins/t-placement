# T-Placement

The national T Level placement platform: students find and apply for industry placements, employers list them, colleges approve them, and DfE sees the national picture.

Build spec: [T-Placement platform build spec](https://claude.ai/artifact/EUeFoGmZD4sg6VB7XayMFY)

## What's here so far

Phase 1, the database foundations, in `supabase/migrations/`:

| Migration | What it does |
| --- | --- |
| `..._core_schema.sql` | Every table for students, employers, colleges and DfE, plus the 15 T Level routes |
| `..._access_rules.sql` | Row-level security: who can see and change what, per role |
| `..._workflows.sql` | The steps of the process as database functions (below) |
| `..._audit_and_national_stats.sql` | Audit log on every important table, and DfE's national figures |

The existing `waitlist` and `partner_applications` tables are not touched.

### How the app talks to the database

Reads are normal Supabase queries; row-level security filters what each person sees. Every status change goes through a function, called with `supabase.rpc(...)`:

| Function | Who calls it | What it does |
| --- | --- | --- |
| `complete_student_onboarding` | Student | Sets up the student record; a college email address confirms the college link straight away |
| `create_employer_organisation` | Employer | Creates the organisation (pending verification) with the caller as admin |
| `invite_to_organisation`, `accept_invitation` | Org admins, invitees | Staff, team and student invitations, locked to the invited email address |
| `set_student_college_link` | College staff | Confirms or rejects a student who chose their college |
| `admin_set_organisation_status` | T-Placement admin | Verifies, rejects or suspends an organisation; suspension takes listings down |
| `apply_to_listing`, `withdraw_application` | Student | Applies to a live listing; withdraws |
| `set_application_status` | Employer | Shortlists, offers or rejects (rejections need a reason) |
| `accept_offer` | Student | Creates the placement, waiting for college approval; closes the listing when places are full |
| `log_self_found_placement` | Student | A placement the student found; the employer doesn't need to be on T-Placement |
| `decide_placement` | College staff | Approves or rejects. Nothing starts without this |
| `set_placement_status` | Employer, college, student | Start, pause, resume, end early, complete, cancel |
| `log_hours`, `review_hours` | Student, employer | Hours logged daily and confirmed; completion needs confirmed hours to reach the target |
| `national_placement_stats` | DfE | Supply and demand by region and route; figures of 1 to 4 are hidden |

Notifications are written to the `notifications` table by these functions. Sending them as emails comes in a later phase.

## Running the tests

The tests rebuild a throwaway database from the migrations and walk through the whole process as each kind of user, checking what each can see and do.

Needs Node 20+ and a local Postgres 15+ (or the database from `supabase start`).

```bash
npm install
DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:54322/postgres npm run test:db
```

`DATABASE_ADMIN_URL` must be a superuser connection. Port 54322 with password `postgres` is the database that `supabase start` runs.

## Putting the migrations on a Supabase project

Use a separate development project first. Real student data never goes into development.

```bash
npm install -g supabase
supabase login
supabase link --project-ref <project-ref>
supabase db push
```

The live project (`iqksuzqqpicfqjsubyvr`) holds the waitlist. These migrations leave the waitlist tables alone, but push them there only once they've been tried on the development project.

## Decisions to check

These were assumptions made while building. Change them if the colleges or the spec say otherwise.

- Students must be at least 15 at sign-up.
- Signing in with an email on a college's listed domains confirms the college link automatically.
- Pending students are visible to their chosen college (so staff can confirm them), but their applications and placements are not until confirmed.
- Employers never see the student record (date of birth, phone, support needs): only the name, through the application, and the cover note.
- Listings need a description of 50+ characters, a route, a postcode and a start date to go live.
- When a self-found placement's employer isn't on T-Placement, the college confirms the hours.
- Colleges can choose `auto_verified` approval mode, which approves platform placements with verified employers automatically.
- Locations are stored as latitude and longitude, not PostGIS. Distance search can be added either way.
