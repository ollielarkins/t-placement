# T-Placement

National T Level placement platform. Most users are 16 to 18, so access rules and safeguarding come first.

## Stack

Next.js (App Router, TypeScript) on Cloudflare, Supabase (Postgres, Auth, Storage). The Next.js app isn't built yet; the database layer is in `supabase/migrations/`.

## Rules

- Migrations are append-only. Never edit one that has been pushed; add a new one.
- Every new table gets row-level security in the same migration, and its grants are set explicitly (revoke from anon and authenticated, then grant only what's needed). Supabase grants everything by default.
- Status changes go through `security definer` functions in `public` that check the caller, never direct table updates. Give them `set search_path = ''` and fully qualified names.
- Helpers used by policies live in the `private` schema, which isn't exposed through the API.
- Never touch the `waitlist` or `partner_applications` tables: they back the live site.
- Employers must never be able to read the `students` table.
- No real student data in development or tests.
- Browser traffic goes to tplacement.co.uk only; call Supabase server-side (college web filters block supabase.co).
- User-facing text is British English, plain and short.

## Testing

`npm run test:db` rebuilds a throwaway database from every migration and runs `tests/db/*.test.mjs` as each role. Add a test for every new rule or workflow step. Set `DATABASE_ADMIN_URL` to a superuser connection.
