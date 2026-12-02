-- T-Placement core schema
-- Every table for the four sides of the platform: students, employers, colleges, DfE.
-- The existing waitlist tables (waitlist, partner_applications) are left untouched.

create extension if not exists citext with schema extensions;

-- Helpers that RLS policies call live here. This schema is not exposed through the API.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.user_role as enum ('student', 'employer', 'college', 'dfe', 'admin');
create type public.organisation_type as enum ('college', 'employer', 'dfe');
create type public.membership_role as enum ('member', 'admin');
create type public.verification_status as enum ('pending', 'verified', 'rejected', 'suspended');
create type public.college_link_status as enum ('pending', 'confirmed', 'rejected');
create type public.region as enum (
  'north_east', 'north_west', 'yorkshire_and_the_humber', 'east_midlands',
  'west_midlands', 'east_of_england', 'london', 'south_east', 'south_west'
);
create type public.listing_status as enum ('draft', 'live', 'paused', 'closed');
create type public.remote_mode as enum ('on_site', 'hybrid', 'remote');
create type public.placement_pattern as enum ('block', 'day_release', 'mixed');
create type public.application_status as enum ('applied', 'shortlisted', 'offered', 'accepted', 'rejected', 'withdrawn');
create type public.placement_source as enum ('platform', 'self_found');
create type public.placement_status as enum (
  'awaiting_approval', 'approved', 'rejected', 'cancelled',
  'in_progress', 'paused', 'complete', 'ended_early'
);
create type public.hours_status as enum ('submitted', 'confirmed', 'queried');
create type public.document_kind as enum ('insurance', 'risk_assessment', 'agreement', 'other');
create type public.report_category as enum ('safeguarding', 'conduct', 'health_and_safety', 'listing', 'other');
create type public.report_status as enum ('open', 'investigating', 'closed');

-- ---------------------------------------------------------------------------
-- People and organisations
-- ---------------------------------------------------------------------------

-- One row per signed-up user. role stays null until onboarding is finished.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role,
  full_name text check (char_length(full_name) between 1 and 200),
  preferred_name text check (char_length(preferred_name) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  type public.organisation_type not null,
  name text not null check (char_length(name) between 1 and 200),
  address_line1 text,
  address_line2 text,
  town text,
  postcode text,
  region public.region,
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  website text,
  status public.verification_status not null default 'pending',
  status_note text,
  verified_at timestamptz,
  verified_by uuid references public.profiles (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  user_id uuid not null references public.profiles (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  role public.membership_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (user_id, organisation_id)
);

create table public.colleges (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  ukprn text unique check (ukprn ~ '^[0-9]{8}$'),
  -- manual: staff approve every placement. auto_verified: placements with verified employers are approved automatically.
  approval_mode text not null default 'manual' check (approval_mode in ('manual', 'auto_verified')),
  -- Email domains the college gives students, used to confirm a student belongs to the college.
  email_domains text[] not null default '{}'
);

create table public.employers (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  sector text,
  size_band text check (size_band in ('1-9', '10-49', '50-249', '250+')),
  companies_house_number text,
  charity_number text,
  safeguarding_lead_name text,
  safeguarding_lead_email extensions.citext,
  safeguarding_lead_phone text,
  insurance_expires_on date,
  risk_assessment_on date
);

-- The 15 occupational routes T Levels sit within.
create table public.routes (
  id smallint primary key,
  slug text not null unique,
  name text not null unique
);

insert into public.routes (id, slug, name) values
  (1, 'agriculture-environmental-animal-care', 'Agriculture, environmental and animal care'),
  (2, 'business-administration', 'Business and administration'),
  (3, 'care-services', 'Care services'),
  (4, 'catering-hospitality', 'Catering and hospitality'),
  (5, 'construction-built-environment', 'Construction and the built environment'),
  (6, 'creative-design', 'Creative and design'),
  (7, 'digital', 'Digital'),
  (8, 'education-early-years', 'Education and early years'),
  (9, 'engineering-manufacturing', 'Engineering and manufacturing'),
  (10, 'hair-beauty', 'Hair and beauty'),
  (11, 'health-science', 'Health and science'),
  (12, 'legal-finance-accounting', 'Legal, finance and accounting'),
  (13, 'protective-services', 'Protective services'),
  (14, 'sales-marketing-procurement', 'Sales, marketing and procurement'),
  (15, 'transport-logistics', 'Transport and logistics');

create table public.students (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  college_id uuid references public.colleges (organisation_id) on delete set null,
  college_link_status public.college_link_status not null default 'pending',
  college_email extensions.citext,
  route_id smallint references public.routes (id),
  t_level_subject text,
  year_of_study smallint check (year_of_study in (1, 2)),
  date_of_birth date,
  phone text,
  postcode text,
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  -- Support needs the student chooses to share. Visible to the student and their college only.
  needs_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind public.document_kind not null,
  storage_path text not null,
  file_name text not null,
  expires_on date,
  uploaded_by uuid references public.profiles (id),
  checked_by uuid references public.profiles (id),
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  email extensions.citext not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_role public.user_role not null,
  membership_role public.membership_role,
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid references public.profiles (id),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  -- Students join a college but never become members of it.
  check ((user_role = 'student') = (membership_role is null))
);

-- ---------------------------------------------------------------------------
-- Listings, applications, placements, hours
-- ---------------------------------------------------------------------------

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references public.employers (organisation_id) on delete cascade,
  title text not null check (char_length(title) between 3 and 150),
  description text not null default '' check (char_length(description) <= 10000),
  route_id smallint references public.routes (id),
  subjects text[] not null default '{}',
  address_line1 text,
  town text,
  postcode text,
  region public.region,
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  remote_mode public.remote_mode not null default 'on_site',
  places integer not null default 1 check (places between 1 and 100),
  hours_total integer not null default 315 check (hours_total between 1 and 2000),
  start_date date,
  end_date date,
  pattern public.placement_pattern,
  closing_date date,
  status public.listing_status not null default 'draft',
  published_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  student_id uuid not null references public.students (profile_id) on delete cascade,
  cover_note text check (char_length(cover_note) <= 3000),
  status public.application_status not null default 'applied',
  status_reason text,
  status_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (listing_id, student_id)
);

create table public.placements (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (profile_id) on delete cascade,
  employer_id uuid references public.employers (organisation_id) on delete set null,
  listing_id uuid references public.listings (id) on delete set null,
  application_id uuid unique references public.applications (id) on delete set null,
  source public.placement_source not null,
  role_title text not null check (char_length(role_title) between 1 and 150),
  -- Self-found placements with an employer not yet on T-Placement.
  invited_employer_name text,
  invited_employer_contact text,
  invited_employer_email extensions.citext,
  start_date date,
  end_date date,
  hours_target integer not null default 315 check (hours_target between 1 and 2000),
  status public.placement_status not null default 'awaiting_approval',
  status_reason text,
  college_decided_by uuid references public.profiles (id),
  college_decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (employer_id is not null or invited_employer_email is not null),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.hours_logs (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements (id) on delete cascade,
  work_date date not null,
  hours numeric(4, 2) not null check (hours > 0 and hours <= 12),
  note text check (char_length(note) <= 1000),
  status public.hours_status not null default 'submitted',
  submitted_by uuid references public.profiles (id),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  unique (placement_id, work_date)
);

-- ---------------------------------------------------------------------------
-- Messaging, reports, notifications, audit
-- ---------------------------------------------------------------------------

-- One thread per application and one per placement. The student's college can read both.
create table public.message_threads (
  id uuid primary key default gen_random_uuid(),
  application_id uuid unique references public.applications (id) on delete cascade,
  placement_id uuid unique references public.placements (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(application_id, placement_id) = 1)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.message_threads (id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  raised_by uuid not null default auth.uid() references public.profiles (id) on delete set null,
  placement_id uuid references public.placements (id) on delete set null,
  listing_id uuid references public.listings (id) on delete set null,
  about_user_id uuid references public.profiles (id) on delete set null,
  category public.report_category not null,
  body text not null check (char_length(body) between 1 and 5000),
  status public.report_status not null default 'open',
  handled_by uuid references public.profiles (id),
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  table_name text not null,
  record_id text,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index on public.memberships (organisation_id);
create index on public.students (college_id);
create index on public.documents (organisation_id);
create index on public.invitations (organisation_id);
create index on public.invitations (email);
create index on public.listings (employer_id);
create index on public.listings (status, route_id);
create index on public.listings (region) where status = 'live';
create index on public.applications (student_id);
create index on public.applications (listing_id, status);
create index on public.placements (student_id);
create index on public.placements (employer_id);
create index on public.placements (status);
create index on public.hours_logs (placement_id, status);
create index on public.messages (thread_id, created_at);
create index on public.reports (status);
create index on public.notifications (user_id, created_at desc) where read_at is null;
create index on public.audit_log (table_name, record_id);
create index on public.audit_log (actor_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger touch_updated_at before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.organisations
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.students
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.listings
  for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on public.placements
  for each row execute function private.touch_updated_at();
