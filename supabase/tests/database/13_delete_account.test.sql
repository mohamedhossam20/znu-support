-- USR-03: the Super Admin deletes an account for good; old tickets keep the person's name.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000013' || p)::uuid
$$;

update public.profiles set is_active = false where deleted_at is null;
-- Closed today: new tickets wait, so the test decides who gets them.
insert into public.closures (name, start_date, end_date)
values ('اختبار إغلاق الحذف', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date);
insert into public.org_units (id, name, type) values (pg_temp.u('a1'), 'كلية اختبار الحذف', 'college');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select pg_temp.u(x), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'd' || x || '@test.local', 'hash', now(), '{}', '{"name": "x"}', now(), now()
from unnest(array['01', '11', '21', '41']) x;
insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), pg_temp.u('41'), now(), now());
insert into public.profiles (id, full_name, username, email, phone, role, org_unit_id) values
  (pg_temp.u('01'), 'مشرف الحذف', 'del.admin', 'd01@test.local', null, 'super_admin', null),
  (pg_temp.u('11'), 'مهندس الحذف', 'del.eng', 'd11@test.local', null, 'engineer', null),
  (pg_temp.u('21'), 'فني الحذف', 'del.tech', 'd21@test.local', null, 'technician', null),
  (pg_temp.u('41'), 'مبلغ الحذف', 'del.rep', 'd41@test.local', '01011112222', 'reporter', pg_temp.u('a1'));
insert into public.buildings (id, code, name, type) values (pg_temp.u('c1'), 'DLT', 'اختبار مبنى الحذف', 'educational');
insert into public.floors (id, building_id, name) values (pg_temp.u('d1'), pg_temp.u('c1'), 'اختبار دور الحذف');
insert into public.locations (id, floor_id, name, type) values (pg_temp.u('e1'), pg_temp.u('d1'), 'اختبار قاعة الحذف', 'lab');

select pg_temp.act_as(pg_temp.u('41'));
select lives_ok(format('select public.create_ticket(%L, array[(select id from public.issue_categories order by sort_order limit 1)])', pg_temp.u('e1')),
  'the reporter has a ticket');

set local role anon;
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('41')), '42501', null, 'a visitor cannot delete');
select pg_temp.act_as(pg_temp.u('11'));
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('41')), 'P0001', 'not_authorized', 'nor an engineer');
select pg_temp.act_as(pg_temp.u('41'));
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('41')), 'P0001', 'not_authorized', 'nor the person');
select pg_temp.act_as(pg_temp.u('01'));
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('01')), 'P0001', 'own_account', 'nobody deletes their own account');
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('99')), 'P0001', 'not_authorized', 'an unknown account is refused');

reset role;
update public.tickets set assigned_technician_id = pg_temp.u('21'), status = 'assigned', assigned_at = now() where reporter_id = pg_temp.u('41');
select pg_temp.act_as(pg_temp.u('01'));
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('21')), 'P0001', 'has_open_work', 'a technician with open tickets is refused');
select lives_ok(format('select public.admin_delete_account(%L)', pg_temp.u('41')), 'the Super Admin deletes the reporter');
select throws_ok(format('select public.admin_delete_account(%L)', pg_temp.u('41')), 'P0001', 'account_deleted', 'only once');
select throws_ok(format('select public.admin_set_active(%L, true)', pg_temp.u('41')), 'P0001', 'account_deleted', 'it cannot be enabled again');
select throws_ok(format('select public.admin_unlock(%L)', pg_temp.u('41')), 'P0001', 'account_deleted', 'nor unlocked');

reset role;
select is((select full_name from public.tickets t join public.profiles p on p.id = t.reporter_id where p.id = pg_temp.u('41')),
  'مبلغ الحذف', 'the ticket keeps the name');
select is((select status::text from public.tickets where reporter_id = pg_temp.u('41')), 'assigned', 'and carries on');
select ok((select phone is null and not is_active and deleted_at is not null and email::text like 'deleted.%' and username::text like 'deleted.%'
  from public.profiles where id = pg_temp.u('41')), 'email, phone and username are erased');
select is((select count(*)::int from auth.sessions where user_id = pg_temp.u('41')), 0, 'every device is out');
select ok((select email like 'deleted.%' and encrypted_password = '' and raw_user_meta_data = '{}' and banned_until > now() + interval '50 years'
  from auth.users where id = pg_temp.u('41')), 'the sign-in is erased and blocked');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('41')), 0, 'and the notifications');
select is((select status from public.login_precheck('del.rep', null)), 'unknown', 'the old username no longer exists');
select is((select count(*)::int from public.find_profile_by_email('d41@test.local')), 0, 'the email can be used again');
select is((select old_values from public.audit_logs where action = 'account_deleted' and entity_id = pg_temp.u('41')::text and actor_id = pg_temp.u('01')),
  '{"full_name": "مبلغ الحذف", "username": "del.rep", "role": "reporter"}'::jsonb, 'audited, without the email or phone');
select is((select count(*)::int from public.audit_logs where action = 'profile_updated' and entity_id = pg_temp.u('41')::text), 0,
  'and the erased details are not copied to the log');

-- Ordinary edits are still audited.
select pg_temp.act_as(pg_temp.u('01'));
select lives_ok(format('select public.admin_set_active(%L, false)', pg_temp.u('11')), 'an ordinary change still works');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'profile_updated' and entity_id = pg_temp.u('11')::text), 1, 'and is still logged');

update public.tickets set status = 'cancelled', cancelled_at = now(), cancel_reason = 'اختبار' where assigned_technician_id = pg_temp.u('21');
select pg_temp.act_as(pg_temp.u('01'));
select lives_ok(format('select public.admin_delete_account(%L)', pg_temp.u('21')), 'without open work the technician can go');
select lives_ok(format('select public.admin_delete_account(%L)', pg_temp.u('11')), 'a disabled account can be deleted too');

select * from finish();
rollback;
