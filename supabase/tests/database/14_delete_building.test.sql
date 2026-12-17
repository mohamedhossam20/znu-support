-- LOC-01: the Super Admin deletes a building; old tickets stay.
-- Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000000' || p)::uuid $$;
create function pg_temp.make_user(p_id uuid, p_name text, p_username text, p_role public.app_role, p_org uuid) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_username || '@test.local', '',
          now(), '{}', '{}', now(), now());
  insert into public.profiles (id, full_name, username, email, role, org_unit_id)
  values (p_id, p_name, p_username, p_username || '@test.local', p_role, p_org);
$$;
create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;

-- Independent of data already in the database.
update public.profiles set is_active = false;
update public.system_settings set value = 'false' where key = 'maintenance_mode';
insert into public.org_units (id, name, type) values (pg_temp.u('a1'), 'كلية اختبار حذف المبنى', 'college');
select pg_temp.make_user(pg_temp.u('01'), 'مشرف المباني', 'b.admin', 'super_admin', null);
select pg_temp.make_user(pg_temp.u('11'), 'مهندس المباني', 'b.eng', 'engineer', null);
select pg_temp.make_user(pg_temp.u('21'), 'فني المباني', 'b.tech', 'technician', null);
select pg_temp.make_user(pg_temp.u('41'), 'مبلغ المباني', 'b.rep', 'reporter', pg_temp.u('a1'));

insert into public.buildings (id, code, name, type) values
  (pg_temp.u('b1'), 'DELBLD', 'مبنى للحذف', 'educational'), (pg_temp.u('b2'), 'KEEPBLD', 'مبنى باق', 'educational');
insert into public.floors (id, building_id, name) values (pg_temp.u('f1'), pg_temp.u('b1'), 'الأرضي'), (pg_temp.u('f2'), pg_temp.u('b2'), 'الأرضي');
insert into public.locations (id, floor_id, name, type) values
  (pg_temp.u('c1'), pg_temp.u('f1'), 'قاعة لها بلاغ', 'room'), (pg_temp.u('c2'), pg_temp.u('f1'), 'قاعة بلا بلاغات', 'room'),
  (pg_temp.u('c3'), pg_temp.u('f2'), 'قاعة باقية', 'room');
insert into public.qr_codes (location_id, code, token) values
  (pg_temp.u('c1'), 'ZNU-QR-DELBLD-001', 'tok-del-1'), (pg_temp.u('c2'), 'ZNU-QR-DELBLD-002', 'tok-del-2'), (pg_temp.u('c3'), 'ZNU-QR-KEEPBLD-001', 'tok-keep');

select pg_temp.act_as(pg_temp.u('41'));
select lives_ok(format('select public.create_ticket(%L, array(select id from public.issue_categories where is_active order by name limit 1))', pg_temp.u('c1')), 'a ticket in the building');
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'not_authorized', 'a reporter cannot delete a building');
select pg_temp.act_as(pg_temp.u('21'));
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'not_authorized', 'nor a technician');
select pg_temp.act_as(pg_temp.u('11'));
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'not_authorized', 'nor an engineer');
reset role;
set local role anon;
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), '42501', null, 'nor a visitor');
reset role;

select set_config('test.ticket', (select ticket_number from public.tickets where location_id = pg_temp.u('c1')), true);
select pg_temp.act_as(pg_temp.u('01'));
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('99')), 'not_found', 'an unknown building');
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'building_has_open_tickets', 'an open ticket stops it');
reset role;
select is((select count(*)::int from public.qr_codes where code like 'ZNU-QR-DELBLD-%'), 2, 'and nothing is touched');

select set_config('app.status_override', 'on', true);
update public.tickets set status = 'closed', closed_at = now() where location_id = pg_temp.u('c1');
update public.ticket_issue_items set is_open = false where location_id = pg_temp.u('c1');
select set_config('app.status_override', '', true);

select pg_temp.act_as(pg_temp.u('01'));
select lives_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'without open tickets the building goes');
select is((select count(*)::int from public.locations where id in (pg_temp.u('c1'), pg_temp.u('c2'))), 0, 'its places are seen by nobody');
select is((select count(*)::int from public.resolve_qr('tok-del-1')), 0, 'its labels stop');
select is((select count(*)::int from public.resolve_qr('tok-keep')), 1, 'other buildings are untouched');
select throws_ok(format('select public.admin_delete_building(%L)', pg_temp.u('b1')), 'not_found', 'deleting twice');
select throws_ok(format('select public.update_location(%L, ''x'', ''room'', %L, null, true)', pg_temp.u('c1'), pg_temp.u('f2')), 'not_found', 'what is left cannot be moved elsewhere');
select throws_ok(format('select public.reopen_ticket((select id from public.tickets where location_id = %L), ''سبب الاختبار'')', pg_temp.u('c1')), 'building_deleted', 'its old tickets cannot be reopened');
reset role;

select is((select count(*)::int from public.buildings where id = pg_temp.u('b1')), 0, 'the building row is gone');
select is((select count(*)::int from public.floors where id = pg_temp.u('f1')), 0, 'and its floors');
select is((select count(*)::int from public.locations where id = pg_temp.u('c2')), 0, 'and the places without tickets');
select is((select count(*)::int from public.qr_codes where code like 'ZNU-QR-DELBLD-%'), 0, 'and the QR codes');
select ok((select floor_id is null and not is_active from public.locations where id = pg_temp.u('c1')), 'a place with tickets stays for them only');
select results_eq(format('select building_name_snap, floor_name_snap, location_name_snap, status::text from public.tickets where location_id = %L', pg_temp.u('c1')),
  $$ values ('مبنى للحذف', 'الأرضي', 'قاعة لها بلاغ', 'closed') $$, 'the old ticket keeps its place names');
select is((select old_values from public.audit_logs where action = 'building_deleted' and entity_id = pg_temp.u('b1')::text and actor_id = pg_temp.u('01')),
  '{"code": "DELBLD", "name": "مبنى للحذف", "type": "educational", "floors": 1, "locations": 2}'::jsonb, 'audited');

select pg_temp.act_as(pg_temp.u('41'));
select is(public.get_my_ticket(current_setting('test.ticket')) ->> 'building', 'مبنى للحذف', 'the reporter still opens the old ticket, with its building name');
select throws_ok(format('select public.create_ticket(%L, array(select id from public.issue_categories where is_active limit 1))', pg_temp.u('c1')), 'invalid_location', 'no new ticket there');

select pg_temp.act_as(pg_temp.u('01'));
select lives_ok($$ select public.save_building(null, 'DELBLD', 'مبنى للحذف', 'educational', null, true) $$, 'the code and name can be used again');
select lives_ok($$ select public.save_floor(null, (select id from public.buildings where code = 'DELBLD'), 'الأرضي', 0, true) $$, 'with a floor');
select is((select code from public.create_locations((select f.id from public.floors f join public.buildings b on b.id = f.building_id where b.code = 'DELBLD'), 'room', '[{"name": "جديدة"}]')), 'ZNU-QR-DELBLD-001', 'and numbers start again');
select lives_ok(format('select public.admin_delete_building(%L)', (select id from public.buildings where code = 'DELBLD')), 'a building that never had tickets goes whole');

select * from finish();
rollback;
