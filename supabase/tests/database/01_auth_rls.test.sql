-- Phase 1 database tests: RLS, account RPCs, lockout, audit log.
-- Run with: npm run db:test  (needs `npm run db:start` first)
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- ---------------------------------------------------------------------------
-- Fixtures: auth users + profiles (fake data only)
-- ---------------------------------------------------------------------------
create function pg_temp.make_user(p_id uuid, p_email text) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          now(), '{}', '{}', now(), now())
$$;

create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;


-- The tests must not depend on data already in the database (e.g. a dev seed admin):
-- inside this rolled-back transaction, existing accounts are disabled.
update public.profiles set is_active = false;

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000000a1', 'كلية الاختبار', 'college');

select pg_temp.make_user('00000000-0000-0000-0000-000000000001', 'admin@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000002', 'eng@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000003', 'tech@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000004', 'rep1@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000005', 'rep2@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000006', 'off@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000007', 'new1@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000008', 'new2@test.local');

insert into public.profiles (id, full_name, username, email, role, org_unit_id, is_active) values
  ('00000000-0000-0000-0000-000000000001', 'مشرف الاختبار', 'a.admin', 'admin@test.local', 'super_admin', null, true),
  ('00000000-0000-0000-0000-000000000002', 'مهندس الاختبار', 'e.eng', 'eng@test.local', 'engineer', null, true),
  ('00000000-0000-0000-0000-000000000003', 'فني الاختبار', 't.tech', 'tech@test.local', 'technician', null, true),
  ('00000000-0000-0000-0000-000000000004', 'مبلغ أول', 'r.one', 'rep1@test.local', 'reporter', '00000000-0000-0000-0000-0000000000a1', true),
  ('00000000-0000-0000-0000-000000000005', 'مبلغ ثان', 'r.two', 'rep2@test.local', 'reporter', '00000000-0000-0000-0000-0000000000a1', true),
  ('00000000-0000-0000-0000-000000000006', 'حساب معطل', 'o.off', 'off@test.local', 'reporter', '00000000-0000-0000-0000-0000000000a1', false);

-- ---------------------------------------------------------------------------
-- Schema rules
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.profiles (id, full_name, username, email, role)
     values ('00000000-0000-0000-0000-000000000007', 'بدون كلية', 'n.noorg', 'new1@test.local', 'reporter') $$,
  '23514', null, 'a reporter must have a college or administration (CON-11)');

select throws_ok(
  $$ insert into public.profiles (id, full_name, username, email, role)
     values ('00000000-0000-0000-0000-000000000007', 'بريد مكرر', 'n.dup', 'ADMIN@test.local', 'technician') $$,
  '23505', null, 'email is unique, case-insensitive');

select is((select count(*)::int from public.user_preferences), (select count(*)::int from public.profiles),
  'every profile gets preferences');

create temp table baseline as select count(*)::int as profiles from public.profiles;
grant select on baseline to authenticated;

-- ---------------------------------------------------------------------------
-- RLS: reads
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.profiles), 1, 'reporter sees only their own profile');
select is((select count(*)::int from public.audit_logs), 0, 'reporter sees no audit log');
select throws_ok($$ select count(*) from public.login_attempts $$, '42501', null, 'login attempts are not readable from the browser at all');
select is((select count(*)::int from public.system_settings), 2, 'reporter sees only the maintenance settings');
select is((select count(*)::int from public.user_preferences), 1, 'reporter sees only their own preferences');

select pg_temp.act_as('00000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.profiles), 1, 'technician sees only their own profile');

select pg_temp.act_as('00000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.profiles), (select profiles from baseline), 'engineer sees all profiles');
select is((select count(*)::int from public.audit_logs), 0, 'engineer cannot read the audit log');

select pg_temp.act_as('00000000-0000-0000-0000-000000000006');
select is((select count(*)::int from public.profiles), 0, 'a disabled account reads nothing (A4)');
select is(public.current_app_role(), null, 'a disabled account has no role');

-- ---------------------------------------------------------------------------
-- RLS: no direct writes from the browser
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000001');
select throws_ok($$ update public.profiles set role = 'super_admin' where id = '00000000-0000-0000-0000-000000000004' $$,
  '42501', null, 'even the admin cannot update profiles directly');
select throws_ok($$ insert into public.audit_logs (action) values ('fake') $$,
  '42501', null, 'nobody inserts audit rows directly');

select pg_temp.act_as('00000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.login_precheck('a.admin', null) $$,
  '42501', null, 'login protection functions are server-only');
select throws_ok($$ select public.issue_auth_token('00000000-0000-0000-0000-000000000004', 'reset_password', 'x', '15 minutes') $$,
  '42501', null, 'token functions are server-only');

-- ---------------------------------------------------------------------------
-- Account RPCs (Planning §5.3)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.admin_create_profile('00000000-0000-0000-0000-000000000007', 'x.y', 'محاولة مبلغ',
  'new1@test.local', null, 'reporter', '00000000-0000-0000-0000-0000000000a1', null) $$,
  'P0001', 'not_authorized', 'a reporter cannot create accounts');

select pg_temp.act_as('00000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.admin_create_profile('00000000-0000-0000-0000-000000000007', 'x.y', 'مهندس جديد',
  'new1@test.local', null, 'engineer', null, null) $$,
  'P0001', 'not_authorized', 'an engineer cannot create an engineer (A10)');
select throws_ok($$ select public.admin_create_profile('00000000-0000-0000-0000-000000000007', 'x.y', 'مشرف جديد',
  'new1@test.local', null, 'super_admin', null, null) $$,
  'P0001', 'not_authorized', 'an engineer cannot create a super admin (A10)');
select is(public.admin_create_profile('00000000-0000-0000-0000-000000000007', 't.tech', 'فني جديد',
  'new1@test.local', null, 'technician', null, null), 't.tech2', 'an engineer creates a technician; duplicate username gets a suffix');
select throws_ok($$ select public.admin_update_profile('00000000-0000-0000-0000-000000000003', 'فني الاختبار', null,
  'engineer', null, null) $$, 'P0001', 'not_authorized', 'an engineer cannot promote to engineer');
select throws_ok($$ select public.admin_update_profile('00000000-0000-0000-0000-000000000004', 'مبلغ أول', null,
  'technician', '00000000-0000-0000-0000-0000000000a1', null) $$, 'P0001', 'not_authorized', 'an engineer cannot change roles');
select throws_ok($$ select public.admin_set_active('00000000-0000-0000-0000-000000000001', false) $$,
  'P0001', 'not_authorized', 'an engineer cannot disable a super admin');
select throws_ok($$ select public.admin_unlock('00000000-0000-0000-0000-000000000004') $$,
  'P0001', 'not_authorized', 'only the super admin unlocks accounts');
select lives_ok($$ select public.admin_set_active('00000000-0000-0000-0000-000000000004', false) $$,
  'an engineer disables a reporter');

select pg_temp.act_as('00000000-0000-0000-0000-000000000001');
select throws_ok($$ select public.admin_set_active('00000000-0000-0000-0000-000000000001', false) $$,
  'P0001', 'cannot_change_self', 'an admin cannot disable themself');
select throws_ok($$ select public.admin_update_profile('00000000-0000-0000-0000-000000000001', 'مشرف الاختبار', null,
  'engineer', null, null) $$, 'P0001', 'last_admin', 'the last active super admin cannot be demoted');
select lives_ok($$ select public.update_my_name('مشرف معدّل') $$, 'users edit their own name (OPN-07)');

reset role;
select set_config('request.jwt.claims', '', true);
select ok(exists (select 1 from public.audit_logs where action = 'profile_updated'
  and entity_id = '00000000-0000-0000-0000-000000000004' and actor_id = '00000000-0000-0000-0000-000000000002'
  and new_values = '{"is_active": false}'), 'disabling is audited with old/new values and the actor (§5.14)');

-- ---------------------------------------------------------------------------
-- Maintenance mode
-- ---------------------------------------------------------------------------
update public.system_settings set value = 'true' where key = 'maintenance_mode';
select pg_temp.act_as('00000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.admin_set_active('00000000-0000-0000-0000-000000000005', false) $$,
  'P0001', 'maintenance', 'maintenance blocks writes for non-admins');
reset role;
select set_config('request.jwt.claims', '', true);
update public.system_settings set value = 'false' where key = 'maintenance_mode';

-- ---------------------------------------------------------------------------
-- Lockout (Planning §5.12): 5 failures in 10 minutes => 15 minutes
-- ---------------------------------------------------------------------------
select public.record_login_attempt('r.two', '10.0.0.1', false) from generate_series(1, 4);
select is((select status from public.login_precheck('r.two', '10.0.0.1')), 'ok', '4 failures do not lock');
select public.record_login_attempt('r.two', '10.0.0.1', false);
select is((select status from public.login_precheck('r.two', '10.0.0.1')), 'locked', 'the 5th failure locks the account (A5)');
select ok((select locked_until > now() + interval '14 minutes' from public.profiles where username = 'r.two'),
  'locked_until is about 15 minutes ahead');

select public.record_login_attempt('ghost.user', '10.0.0.2', false) from generate_series(1, 5);
select is((select status from public.login_precheck('ghost.user', '10.0.0.2')), 'locked',
  'unknown usernames lock the same way, so locking reveals nothing');

select pg_temp.act_as('00000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.admin_unlock('00000000-0000-0000-0000-000000000005') $$, 'the admin unlocks');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select status from public.login_precheck('r.two', '10.0.0.1')), 'ok', 'after unlock the user can sign in again');

-- ---------------------------------------------------------------------------
-- Audit log is append-only
-- ---------------------------------------------------------------------------
select throws_ok($$ delete from public.audit_logs $$, 'P0001', null, 'audit rows cannot be deleted, even by the owner');

select * from finish();
rollback;
