-- Self sign-up for reporters (REG-01..03): reporter only, phone and college required, the Super Admin can
-- close the page, a per-address limit, and nobody but the server reaches the functions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

create function pg_temp.make_user(p_id uuid, p_email text) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{}', '{}', now(), now())
$$;
create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.as_role(p_role text) returns void language plpgsql as $$
begin
  perform set_config('role', p_role, true);
  perform set_config('request.jwt.claims', json_build_object('role', p_role)::text, true);
end $$;

insert into public.org_units (id, name, type) values
  ('00000000-0000-0000-0000-0000000011a1', 'كلية اختبار التسجيل', 'college');
insert into public.org_units (id, name, type, is_active) values
  ('00000000-0000-0000-0000-0000000011a2', 'كلية اختبار موقوفة', 'college', false);
select pg_temp.make_user(('00000000-0000-0000-0000-0000000011' || u)::uuid, 'r' || u || '@test.local')
from unnest(array['01', '11', '21', '22', '23', '24', '25']) u;
insert into public.profiles (id, full_name, username, email, role) values
  ('00000000-0000-0000-0000-000000001101', 'مشرف التسجيل', 'reg.admin', 'r01@test.local', 'super_admin'),
  ('00000000-0000-0000-0000-000000001111', 'مهندس التسجيل', 'reg.eng', 'r11@test.local', 'engineer');

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
select pg_temp.as_role('anon');
select throws_ok($$ select public.self_signup_precheck('x.user', 'x@test.local', null) $$, '42501', null,
  'the browser cannot reach the sign-up check');
select throws_ok($$ select public.self_signup_org_units() $$, '42501', null,
  'nor the public list of colleges');
select pg_temp.act_as('00000000-0000-0000-0000-000000001111');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001121', 'reg.one',
  'مبلغ أول', 'r21@test.local', '01012345678', '00000000-0000-0000-0000-0000000011a1', null) $$, '42501', null,
  'a signed-in user cannot create a profile through it either');

-- ---------------------------------------------------------------------------
-- Creating a reporter (service role, as the server does)
-- ---------------------------------------------------------------------------
select pg_temp.as_role('service_role');
select is(public.self_signup_is_open(), true, 'sign-up is open by default');
select is(public.self_signup_precheck('reg.one', 'r21@test.local', '10.9.9.1'), 'ok', 'a new name and email pass the check');
select is(public.self_signup_precheck('REG.ENG', 'new@test.local', null), 'username_taken', 'a used username is refused, any case');
select is(public.self_signup_precheck('reg.new', 'R11@TEST.LOCAL', null), 'email_taken', 'a used email is refused, any case');
select ok(exists (select 1 from public.self_signup_org_units() where name = 'كلية اختبار التسجيل')
  and not exists (select 1 from public.self_signup_org_units() where name = 'كلية اختبار موقوفة'),
  'the form lists active colleges only');

select lives_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001121', 'reg.one',
  ' مبلغ أول ', 'R21@test.local', '01012345678', '00000000-0000-0000-0000-0000000011a1', '10.9.9.1') $$,
  'the server creates the profile');
select results_eq($$ select role::text, full_name, email::text, phone, org_unit_id from public.profiles
  where id = '00000000-0000-0000-0000-000000001121' $$,
  $$ values ('reporter', 'مبلغ أول', 'r21@test.local', '01012345678', '00000000-0000-0000-0000-0000000011a1'::uuid) $$,
  'always a reporter, with the phone and college given');
select ok((select email_verified_at is null and is_active from public.profiles where id = '00000000-0000-0000-0000-000000001121'),
  'active but not verified: login waits for the email link');
select is((select count(*)::int from public.audit_logs where action = 'profile_self_registered'
  and entity_id = '00000000-0000-0000-0000-000000001121' and actor_id = '00000000-0000-0000-0000-000000001121'
  and ip = '10.9.9.1'), 1, 'the sign-up is audited with the address');

select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001122', 'reg.two',
  'مبلغ ثاني', 'r22@test.local', '01112345678', null, null) $$, 'P0001', 'invalid_org_unit', 'the college is required (CON-11)');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001123', 'reg.three',
  'مبلغ ثالث', 'r23@test.local', null, '00000000-0000-0000-0000-0000000011a1', null) $$, 'P0001', 'invalid_input', 'the phone is required');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001123', 'reg.three',
  'مبلغ ثالث', 'r23@test.local', '0201234567', '00000000-0000-0000-0000-0000000011a1', null) $$, 'P0001', 'invalid_input', 'and must be an Egyptian mobile');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001123', 'Reg Three',
  'مبلغ ثالث', 'r23@test.local', '01212345678', '00000000-0000-0000-0000-0000000011a1', null) $$, 'P0001', 'invalid_input', 'the username format is checked');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001123', 'reg.three',
  'مبلغ ثالث', 'r23@test.local', '01212345678', '00000000-0000-0000-0000-0000000011a2', null) $$,
  'P0001', 'invalid_org_unit', 'an inactive college is refused');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001123', 'reg.one',
  'مبلغ ثالث', 'r23@test.local', '01212345678', '00000000-0000-0000-0000-0000000011a1', null) $$, 'P0001', 'username_taken',
  'the database checks the username again');

-- ---------------------------------------------------------------------------
-- Per-address limit (REG-03): 20 an hour
-- ---------------------------------------------------------------------------
insert into public.audit_logs (action, entity_type, ip)
select 'profile_self_registered', 'profile', '10.9.9.2' from generate_series(1, 20);
select is(public.self_signup_precheck('reg.four', 'r24@test.local', '10.9.9.2'), 'rate_limited', 'the 21st sign-up from one address waits');
select is(public.self_signup_precheck('reg.four', 'r24@test.local', '10.9.9.3'), 'ok', 'another address is not affected');

-- ---------------------------------------------------------------------------
-- The Super Admin closes the page (REG-03)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000001111');
select throws_ok($$ select public.admin_set_self_signup(false) $$, 'P0001', 'not_authorized', 'an engineer cannot close it');
select pg_temp.act_as('00000000-0000-0000-0000-000000001101');
select lives_ok($$ select public.admin_set_self_signup(false) $$, 'the Super Admin closes it');
select pg_temp.as_role('service_role');
select throws_ok($$ select public.self_signup_create_profile('00000000-0000-0000-0000-000000001125', 'reg.five',
  'مبلغ خامس', 'r25@test.local', '01512345678', '00000000-0000-0000-0000-0000000011a1', null) $$, 'P0001', 'closed', 'no account is created while it is closed');
select is((select count(*)::int from public.audit_logs where action = 'self_signup_closed'
  and actor_id = '00000000-0000-0000-0000-000000001101'), 1, 'closing it is audited');

select * from finish();
rollback;
