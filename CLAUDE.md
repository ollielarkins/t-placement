# T-Placement

National T Level placement platform. Most users are 16 to 18, so access rules and safeguarding come first.

## Stack

Next.js (App Router, TypeScript) on Cloudflare Workers through OpenNext, Supabase (Postgres, Auth, Storage). The app is in `src/`, the database layer in `supabase/migrations/`.

Next.js is pinned at exactly 16.4.6. A newer version built fine and then failed at runtime on Cloudflare, so run `npm run test:e2e:cf` before raising it. Its docs are in `node_modules/next/dist/docs/`; read them rather than rely on memory of older versions.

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

## App rules

- No Supabase client in the browser and no secret key in the app. Every query runs on the server as the signed-in user, so row-level security is the boundary.
- Every page and every Server Action calls `requireUser`, `requireEmployer` or `requireAdmin` itself (`src/lib/auth/session.ts`). A layout's check does not cover its pages, and a page's check does not cover its actions.
- An update or delete that row-level security filters out returns no error. Add `.select("id")` and treat zero rows as refused.
- Forms post to Server Actions through `ActionForm` (`src/components/ui/form.tsx`) and must work with JavaScript off. No GET request changes anything.
- The Content-Security-Policy blocks inline styles and scripts: no `style` prop, no `next/image`.
- Words for statuses come from `src/lib/labels.ts`. A "listing" is an employer's advert; a "placement" is a student's agreed time with an employer.
- Uploaded files are untrusted: check the type from the file's first bytes and only ever serve them as downloads.
- Never put production values in `.env` files: they are compiled into the Cloudflare build. Set them as Cloudflare variables.

## Testing

- `npm run test:db` rebuilds a throwaway database from every migration and runs `tests/db/*.test.mjs` as each role. Add a test for every new rule or workflow step. Set `DATABASE_ADMIN_URL` to a superuser connection.
- `npm test` runs the unit tests (Vitest, `tests/unit/`).
- `npm run test:e2e` runs the browser tests (Playwright, `tests/e2e/`) against the built app and a local Supabase: `npx supabase start`, `npm run env:local`, `npm run build` first. `npm run test:e2e:cf` runs the same tests on the Cloudflare build (`npm run cf:build` first).
- Add a browser test for every flow, including what must not work: another organisation, a plain member, a signed-out visitor.
