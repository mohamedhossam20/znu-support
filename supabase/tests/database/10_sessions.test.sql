-- Phase 8: an ended session stops at once, not when its access token expires (A3, CON-04).
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

update public.profiles set is_active = false;
insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-00000000a0a1', 'كلية جلسات الاختبار', 'college');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'sess@test.local', '', now(), '{}', '{}', now(), now());
insert into public.profiles (id, full_name, username, email, role, org_unit_id, is_active)
values ('00000000-0000-0000-0000-00000000a001', 'مستخدم الجلسات', 's.sess', 'sess@test.local', 'reporter',
        '00000000-0000-0000-0000-00000000a0a1', true);
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a001', now(), now()),
  ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-00000000a001', now(), now());

create function pg_temp.act_in(p_session text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-0000-0000-00000000a001', 'role', 'authenticated', 'session_id', p_session)::text, true);
end $$;

select pg_temp.act_in('00000000-0000-0000-0000-00000000b001');
select is(public.current_app_role(), 'reporter'::public.app_role, 'a live session has its role');
select is((select count(*) from public.profiles)::int, 1, 'a live session reads its own profile');

select pg_temp.act_in('00000000-0000-0000-0000-00000000b009');
select is(public.current_app_role(), null, 'a token whose session was ended has no role');
select is((select count(*) from public.profiles)::int, 0, 'a token whose session was ended reads nothing');

-- Signing out everywhere deletes the sessions: the other device stops at once.
reset role;
delete from auth.sessions where id = '00000000-0000-0000-0000-00000000b002';
select pg_temp.act_in('00000000-0000-0000-0000-00000000b002');
select is(public.current_app_role(), null, 'a session ended by "sign out everywhere" stops at once');

select pg_temp.act_in('00000000-0000-0000-0000-00000000b001');
select is(public.current_app_role(), 'reporter'::public.app_role, 'the remaining session keeps working');

-- A session past its hard end (not_after) is over too.
reset role;
update auth.sessions set not_after = now() - interval '1 minute' where id = '00000000-0000-0000-0000-00000000b001';
select pg_temp.act_in('00000000-0000-0000-0000-00000000b001');
select is(public.current_app_role(), null, 'a session past not_after has no role');

select * from finish();
rollback;
