-- Correcting a mistyped email (USR-01): managers only, unverified accounts only, and links sent to
-- the wrong address stop working.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('00000000-0000-0000-0000-0000000012' || u)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
       'authenticated', 'm' || u || '@test.local', '', '{}', '{}', now(), now()
from unnest(array['01', '11', '12', '21', '31']) u;
insert into public.org_units (id, name, type) values
  ('00000000-0000-0000-0000-0000000012a1', 'كلية اختبار تصحيح البريد', 'college');
insert into public.profiles (id, full_name, username, email, role, org_unit_id, email_verified_at) values
  ('00000000-0000-0000-0000-000000001201', 'مشرف البريد', 'mail.admin', 'm01@test.local', 'super_admin', null, now()),
  ('00000000-0000-0000-0000-000000001211', 'مهندس البريد', 'mail.eng', 'm11@test.local', 'engineer', null, now()),
  ('00000000-0000-0000-0000-000000001212', 'مهندس جديد', 'mail.new', 'm12@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000001221', 'فني البريد', 'mail.tech', 'm21@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000001231', 'مبلغ البريد', 'mail.rep', 'm31@test.local', 'reporter',
   '00000000-0000-0000-0000-0000000012a1', null);
-- What the wrong mailbox holds: a verification link and a reset link.
select public.issue_auth_token('00000000-0000-0000-0000-000000001212', 'verify_email', 'h-verify-12', '24 hours');
select public.issue_auth_token('00000000-0000-0000-0000-000000001212', 'reset_password', 'h-reset-12', '15 minutes');
select public.issue_auth_token('00000000-0000-0000-0000-000000001221', 'verify_email', 'h-verify-21', '24 hours');

set local role anon;
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001212', 'ok@test.local') $$,
  '42501', null, 'a visitor cannot call it');
select pg_temp.act_as('00000000-0000-0000-0000-000000001231');
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001221', 'ok@test.local') $$,
  'P0001', 'not_authorized', 'a reporter cannot');
select pg_temp.act_as('00000000-0000-0000-0000-000000001211');
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001212', 'ok@test.local') $$,
  'P0001', 'not_authorized', 'an engineer cannot correct another engineer');

select pg_temp.act_as('00000000-0000-0000-0000-000000001201');
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001211', 'ok@test.local') $$,
  'P0001', 'email_verified', 'a verified email is changed by its owner only');
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001212', 'M11@Test.Local') $$,
  'P0001', 'email_taken', 'an email in use is refused, any case');
select throws_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001212', 'not-an-email') $$,
  'P0001', 'invalid_input', 'and so is a malformed one');
select lives_ok($$ select public.admin_correct_email('00000000-0000-0000-0000-000000001212', ' M12.Right@Test.Local ') $$,
  'the Super Admin corrects it');

reset role;
select is((select email::text from public.profiles where id = '00000000-0000-0000-0000-000000001212'),
  'm12.right@test.local', 'saved trimmed, in lower case');
select ok((select email_verified_at is null from public.profiles where id = '00000000-0000-0000-0000-000000001212'),
  'and still waiting for verification');
select is_empty($$ select * from public.consume_auth_token('h-verify-12', 'verify_email')
  union all select * from public.consume_auth_token('h-reset-12', 'reset_password') $$,
  'no link sent to the wrong address works any more');
select is((select count(*)::int from public.auth_tokens where token_hash = 'h-verify-21' and used_at is null), 1,
  'other people''s links are untouched');
select is(public.issue_auth_token('00000000-0000-0000-0000-000000001212', 'verify_email', 'h-verify-12b', '24 hours'), true,
  'a new link can go out at once, without the 60-second wait');
select ok(exists (select 1 from public.audit_logs where action = 'profile_updated'
  and entity_id = '00000000-0000-0000-0000-000000001212' and actor_id = '00000000-0000-0000-0000-000000001201'
  and old_values ->> 'email' = 'm12@test.local' and new_values ->> 'email' = 'm12.right@test.local'),
  'audited with the old and new email, and who changed it');

select * from finish();
rollback;
