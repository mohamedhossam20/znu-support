-- No email links (USR-02): the Super Admin replaces a forgotten password, and sets the number the
-- "forgot password" page shows.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('00000000-0000-0000-0000-0000000012' || u)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'p' || u || '@test.local', '', '{}', '{}', now(), now()
from unnest(array['01', '11', '21', '22']) u;
insert into public.profiles (id, full_name, username, email, role, is_active, locked_until) values
  ('00000000-0000-0000-0000-000000001201', 'مشرف كلمات المرور', 'pw.admin', 'p01@test.local', 'super_admin', true, null),
  ('00000000-0000-0000-0000-000000001211', 'مهندس كلمات المرور', 'pw.eng', 'p11@test.local', 'engineer', true, null),
  ('00000000-0000-0000-0000-000000001221', 'فني مقفول', 'pw.tech', 'p21@test.local', 'technician', true, now() + interval '15 minutes'),
  ('00000000-0000-0000-0000-000000001222', 'فني معطل', 'pw.off', 'p22@test.local', 'technician', false, null);

set local role anon;
select throws_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001221') $$,
  '42501', null, 'a visitor cannot replace a password');
select throws_ok($$ select public.admin_set_support_contact('مشرف', '01012345678') $$,
  '42501', null, 'nor set the contact number');

select pg_temp.act_as('00000000-0000-0000-0000-000000001211');
select throws_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001221') $$,
  'P0001', 'not_authorized', 'an engineer cannot replace a password, even a technician''s');
select throws_ok($$ select public.admin_set_support_contact('مهندس', '01012345678') $$,
  'P0001', 'not_authorized', 'nor set the contact number');

select pg_temp.act_as('00000000-0000-0000-0000-000000001201');
select throws_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001201') $$,
  'P0001', 'own_password', 'the Super Admin changes their own password from the account page');
select throws_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001222') $$,
  'P0001', 'account_disabled', 'a disabled account is enabled first');
select throws_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001299') $$,
  'P0001', 'not_authorized', 'an unknown account is refused');
select lives_ok($$ select public.admin_begin_password_reset('00000000-0000-0000-0000-000000001221') $$,
  'the Super Admin may replace a technician''s');
select throws_ok($$ select public.admin_set_support_contact('مشرف', 'call me') $$,
  'P0001', 'invalid_input', 'the contact number is digits only');
select lives_ok($$ select public.admin_set_support_contact(' أستاذ المشرف ', '01012345678') $$, 'a valid contact is saved');

reset role;
select ok((select locked_until is null from public.profiles where id = '00000000-0000-0000-0000-000000001221'),
  'the lock left by the wrong guesses is lifted');
select is((select count(*)::int from public.audit_logs where action = 'password_reset_by_admin'
  and entity_id = '00000000-0000-0000-0000-000000001221' and actor_id = '00000000-0000-0000-0000-000000001201'), 1,
  'audited, with who did it');
select is((select value from public.system_settings where key = 'support_contact'),
  '{"name": "أستاذ المشرف", "phone": "01012345678"}'::jsonb, 'the contact is stored trimmed');
select is((select count(*)::int from public.audit_logs where action = 'support_contact_changed'
  and actor_id = '00000000-0000-0000-0000-000000001201'), 1, 'and the change is audited');

select * from finish();
rollback;
