// A look at the catalogue rather than at behaviour: which functions exist, who may run them
// and how they are set up. A new function has to be added here on purpose, with its grants.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerRows } from './helpers.mjs';

const functions = () => ownerRows(
  `select n.nspname as schema,
          p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
          p.prosecdef as definer,
          coalesce(array_to_string(p.proconfig, ','), '') as config,
          has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated,
          has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role,
          exists (
            select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            where a.grantee = 0 and a.privilege_type = 'EXECUTE'
          ) as everyone
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
   order by 1, 2`);

test('the functions the app can call are exactly these, for signed-in users only', async () => {
  const callable = (await functions()).filter((f) => f.schema === 'public');
  assert.deepEqual(callable.map((f) => f.signature).sort(), [
    'accept_invitation(p_token uuid)',
    'accept_offer(p_application_id uuid)',
    'admin_check_document(p_document_id uuid, p_expires_on date)',
    'admin_set_organisation_status(p_organisation_id uuid, p_status verification_status, p_note text)',
    'admin_set_report_status(p_report_id uuid, p_status report_status)',
    'admin_verify_employer(p_organisation_id uuid, p_organisation_version timestamp with time zone, p_employer_version timestamp with time zone)',
    'apply_to_listing(p_listing_id uuid, p_cover_note text)',
    'audit_entries(p_table_name text, p_record_id text)',
    'cancel_invitation(p_invitation_id uuid)',
    'college_settings(p_college_id uuid)',
    'concerns()',
    'complete_student_onboarding(p_full_name text, p_date_of_birth date, p_college_id uuid, p_route_id smallint, p_t_level_subject text, p_year_of_study smallint, p_postcode text)',
    'create_employer_organisation(p_name text, p_postcode text, p_region region, p_address_line1 text, p_town text, p_website text, p_sector text, p_size_band text, p_companies_house_number text, p_charity_number text)',
    'decide_placement(p_placement_id uuid, p_approve boolean, p_reason text)',
    'employer_student_summaries()',
    'invitation_preview(p_token uuid)',
    'invite_to_organisation(p_organisation_id uuid, p_email text, p_user_role user_role, p_membership_role membership_role)',
    'leave_organisation(p_organisation_id uuid)',
    'log_hours(p_placement_id uuid, p_work_date date, p_hours numeric, p_note text)',
    'log_self_found_placement(p_role_title text, p_start_date date, p_end_date date, p_employer_id uuid, p_employer_name text, p_employer_contact text, p_employer_email text, p_hours_target integer)',
    'my_invitations()',
    'national_placement_stats()',
    'organisation_members(p_organisation_id uuid)',
    'resubmit_organisation(p_organisation_id uuid)',
    'review_hours(p_hours_log_id uuid, p_confirm boolean, p_note text, p_expected_hours numeric)',
    'set_application_status(p_application_id uuid, p_status application_status, p_reason text)',
    'set_listing_status(p_listing_id uuid, p_status listing_status)',
    'set_membership_role(p_organisation_id uuid, p_user_id uuid, p_role membership_role)',
    'set_placement_status(p_placement_id uuid, p_status placement_status, p_reason text)',
    'set_student_college_link(p_student_id uuid, p_status college_link_status)',
    'thread_participants(p_thread_id uuid)',
    'withdraw_application(p_application_id uuid)',
  ].sort());
  for (const f of callable) {
    assert.equal(f.definer, true, `${f.signature} should be security definer`);
    assert.equal(f.authenticated, true, `${f.signature} should be callable by signed-in users`);
    assert.equal(f.service_role, true, `${f.signature} should be callable by the service role`);
  }
});

test('nothing can be run signed out, and every function pins its search path', async () => {
  for (const f of await functions()) {
    const name = `${f.schema}.${f.signature}`;
    assert.equal(f.anon, false, `${name} is callable signed out`);
    assert.equal(f.everyone, false, `${name} is granted to everyone`);
    assert.equal(f.config, 'search_path=""', `${name} does not set an empty search_path`);
  }
});

test('signed-in users can run only the helpers that policies need from the private schema', async () => {
  const open = (await functions()).filter((f) => f.schema === 'private' && f.authenticated).map((f) => f.signature);
  assert.deepEqual(open.sort(), [
    'can_access_thread(thread uuid)',
    'can_see_application(app uuid)',
    'can_see_listing(listing uuid)',
    'can_see_placement(placement uuid)',
    'can_see_placement_decision(placement uuid)',
    'can_see_profile(target uuid)',
    'document_folder_has_room(org uuid)',
    'document_path_in_use(path text)',
    'document_path_org(path text)',
    'is_admin()',
    'is_college_staff_for(student uuid, require_confirmed boolean)',
    'is_current_staff(kind organisation_type, org uuid)',
    'is_member(org uuid)',
    'is_org_admin(org uuid)',
    'my_role()',
    'touch_updated_at()',
  ].sort());
});

test('every table in public has row-level security switched on', async () => {
  const unprotected = await ownerRows(
    "select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity");
  assert.deepEqual(unprotected, []);
});

test('signed-in users write only the columns they are meant to', async () => {
  const writable = await ownerRows(
    `select c.table_name || '.' || c.column_name || ' ' || lower(c.privilege_type) as grant
     from information_schema.column_privileges c
     where c.grantee = 'authenticated' and c.table_schema = 'public'
       and c.privilege_type in ('INSERT', 'UPDATE')
       and c.table_name in ('listings', 'documents', 'employers', 'organisations', 'memberships', 'notifications', 'invitations', 'messages', 'reports')
     order by 1`);
  assert.deepEqual(writable.map((w) => w.grant).sort(), [
    'documents.expires_on insert', 'documents.file_name insert', 'documents.kind insert',
    'documents.organisation_id insert', 'documents.storage_path insert',
    'employers.charity_number update', 'employers.companies_house_number update',
    'employers.safeguarding_lead_email update', 'employers.safeguarding_lead_name update',
    'employers.safeguarding_lead_phone update', 'employers.sector update', 'employers.size_band update',
    'listings.address_line1 insert', 'listings.address_line1 update',
    'listings.closing_date insert', 'listings.closing_date update',
    'listings.description insert', 'listings.description update',
    'listings.employer_id insert',
    'listings.end_date insert', 'listings.end_date update',
    'listings.hours_total insert', 'listings.hours_total update',
    'listings.latitude insert', 'listings.latitude update',
    'listings.longitude insert', 'listings.longitude update',
    'listings.pattern insert', 'listings.pattern update',
    'listings.places insert', 'listings.places update',
    'listings.postcode insert', 'listings.postcode update',
    'listings.region insert', 'listings.region update',
    'listings.remote_mode insert', 'listings.remote_mode update',
    'listings.route_id insert', 'listings.route_id update',
    'listings.start_date insert', 'listings.start_date update',
    'listings.subjects insert', 'listings.subjects update',
    'listings.title insert', 'listings.title update',
    'listings.town insert', 'listings.town update',
    'messages.body insert', 'messages.thread_id insert',
    'notifications.read_at update',
    'organisations.address_line1 update', 'organisations.address_line2 update',
    'organisations.latitude update', 'organisations.longitude update',
    'organisations.name update', 'organisations.postcode update', 'organisations.region update',
    'organisations.town update', 'organisations.website update',
    'reports.about_user_id insert', 'reports.body insert', 'reports.category insert',
    'reports.listing_id insert', 'reports.placement_id insert',
  ].sort());
});

test('signed-in users read every column of the tables they may read, except these', async () => {
  // Row-level security decides which rows. These columns are withheld from every row.
  const withheld = await ownerRows(
    `select c.relname || '.' || a.attname as col
     from pg_class c
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and has_any_column_privilege('authenticated', c.oid, 'SELECT')
       and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
     order by 1`);
  assert.deepEqual(withheld.map((w) => w.col), [
    'colleges.approval_mode', 'colleges.email_domains', 'colleges.ukprn',
    'organisations.created_by', 'organisations.verified_by',
  ]);
});

test('the tables kept for one side can be read and nothing else', async () => {
  const grants = await ownerRows(
    `select g.table_name || ' ' || lower(g.privilege_type) || ' ' || g.grantee as grant
     from information_schema.table_privileges g
     where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated')
       and g.table_name in ('organisation_status_notes', 'placement_decisions', 'listing_pauses')
     union
     select c.table_name || '.' || c.column_name || ' ' || lower(c.privilege_type) || ' ' || c.grantee
     from information_schema.column_privileges c
     where c.table_schema = 'public' and c.grantee in ('anon', 'authenticated')
       and c.table_name in ('organisation_status_notes', 'placement_decisions', 'listing_pauses') and c.privilege_type <> 'SELECT'
     order by 1`);
  assert.deepEqual(grants.map((g) => g.grant), [
    'listing_pauses select authenticated',
    'organisation_status_notes select authenticated', 'placement_decisions select authenticated',
  ]);
});
