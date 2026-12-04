-- Minimal stand-in for the parts of Supabase the migrations rely on, so they can be
-- tested on plain Postgres. Not needed (and skipped) when testing against `supabase start`.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end;
$$;

create schema if not exists extensions;
create schema if not exists auth;

grant usage on schema public, extensions to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;

-- Only the columns the migrations and tests use. On Supabase, Auth writes a new user as an
-- insert followed by updates in the same transaction (the confirmation is one of those
-- updates), and nobody but Auth and trusted database roles can write to this table.
-- email_change is where Auth keeps the address a signed-in user has asked to change to,
-- until the link sent to that address is followed.
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  email_confirmed_at timestamptz,
  phone_confirmed_at timestamptz,
  email_change text default '',
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- One row per signed-in device. Auth's refresh tokens hang off these, so deleting a user's
-- rows signs them out everywhere once their current access token runs out.
create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now()
);

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select auth.jwt() ->> 'role'
$$;

grant execute on function auth.jwt(), auth.uid(), auth.role() to anon, authenticated, service_role;

-- Supabase grants everything in public to these roles by default. Mirror that so the
-- migrations' own revokes are tested for real.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- Stand-in for the live waitlist table, to check the migrations leave it alone.
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  role text not null,
  created_at timestamptz not null default now()
);
alter table public.waitlist enable row level security;
drop policy if exists "Anyone can join the waitlist" on public.waitlist;
create policy "Anyone can join the waitlist" on public.waitlist for insert to anon with check (true);

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------
-- A stand-in for the database side of Supabase Storage, so migrations that create a bucket
-- and put policies on storage.objects can be applied and tested on plain Postgres. Only the
-- long-standing columns are mirrored. Files themselves are not involved: the Storage API
-- checks permissions by running an insert, select or delete on storage.objects as the
-- signed-in role, which is what the tests do too.

create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  owner_id text,
  user_metadata jsonb,
  unique (bucket_id, name)
);

-- Same as the real thing: row-level security on, no policies, and the API roles hold table
-- privileges, so the migrations' policies are the only thing that lets a user in.
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.buckets, storage.objects to anon, authenticated;
grant all on storage.buckets, storage.objects to service_role;

-- Real Storage refuses SQL deletes on its tables unless the session says it is the Storage
-- API (which sets this itself). Mirrored so nobody writes a migration or function that
-- deletes files by SQL: it would pass here and fail on Supabase.
create or replace function storage.protect_delete()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('storage.allow_delete_query', true), 'false') != 'true' then
    raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'
      using hint = 'This prevents accidental data loss from orphaned objects.', errcode = '42501';
  end if;
  return null;
end;
$$;

drop trigger if exists protect_objects_delete on storage.objects;
create trigger protect_objects_delete before delete on storage.objects
  for each statement execute function storage.protect_delete();
drop trigger if exists protect_buckets_delete on storage.buckets;
create trigger protect_buckets_delete before delete on storage.buckets
  for each statement execute function storage.protect_delete();
