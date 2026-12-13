-- Phase 2 database tests: buildings, floors, locations, QR codes.
-- Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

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

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Independent of data already in the database.
update public.profiles set is_active = false;

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000000a1', 'كلية اختبار المواقع', 'college');
select pg_temp.make_user('00000000-0000-0000-0000-000000000011', 'l-admin@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000012', 'l-eng@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000013', 'l-tech@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000014', 'l-rep@test.local');
insert into public.profiles (id, full_name, username, email, role, org_unit_id) values
  ('00000000-0000-0000-0000-000000000011', 'مشرف المواقع', 'l.admin', 'l-admin@test.local', 'super_admin', null),
  ('00000000-0000-0000-0000-000000000012', 'مهندس المواقع', 'l.eng', 'l-eng@test.local', 'engineer', null),
  ('00000000-0000-0000-0000-000000000013', 'فني المواقع', 'l.tech', 'l-tech@test.local', 'technician', null),
  ('00000000-0000-0000-0000-000000000014', 'مبلغ المواقع', 'l.rep', 'l-rep@test.local', 'reporter', '00000000-0000-0000-0000-0000000000a1');

-- ---------------------------------------------------------------------------
-- Who may write (Planning §6.3)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000014');
select throws_ok($$ select public.save_building(null, 'TST', 'مبنى المبلغ', 'educational', null, true) $$,
  'P0001', 'not_authorized', 'a reporter cannot create buildings');
select throws_ok($$ insert into public.buildings (code, name, type) values ('TST', 'مباشر', 'educational') $$,
  '42501', null, 'no direct inserts from the browser');

select pg_temp.act_as('00000000-0000-0000-0000-000000000013');
select throws_ok($$ select public.save_building(null, 'TST', 'مبنى الفني', 'educational', null, true) $$,
  'P0001', 'not_authorized', 'a technician cannot create buildings');

select pg_temp.act_as('00000000-0000-0000-0000-000000000012');
select lives_ok($$ select public.save_building(null, 'tst', 'مبنى الاختبار', 'educational', null, true) $$,
  'an engineer creates a building');
select is((select code from public.buildings where name = 'مبنى الاختبار'), 'TST', 'the building code is stored in capitals');
select throws_ok($$ select public.save_building(null, 'TST', 'مبنى آخر', 'educational', null, true) $$,
  '23505', null, 'building codes are unique');
select lives_ok($$ select public.save_floor(null, (select id from public.buildings where code = 'TST'), 'اختبار الدور الثاني', 2, true) $$,
  'an engineer adds a floor');
select lives_ok($$ select public.save_floor(null, (select id from public.buildings where code = 'TST'), 'اختبار الدور الثالث', 3, true) $$,
  'and another floor');

-- ---------------------------------------------------------------------------
-- Codes: typed for numbered rooms, generated for the rest (decision 2026-12-12)
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(code order by code) from public.create_locations(
    (select id from public.floors where name = 'اختبار الدور الثاني'), 'lecture_hall',
    '[{"name": "اختبار قاعة 204", "code": "204"}, {"name": "اختبار قاعة 205", "code": "205"}]')),
  array['ZNU-QR-TST-204', 'ZNU-QR-TST-205'], 'typed codes become ZNU-QR-<building>-<code>');
select is(
  (select array_agg(code order by code) from public.create_locations(
    (select id from public.floors where name = 'اختبار الدور الثاني'), 'workstation',
    '[{"name": "اختبار كمبيوتر شؤون العاملين"}, {"name": "اختبار كمبيوتر الخزينة", "code": ""}]')),
  array['ZNU-QR-TST-206', 'ZNU-QR-TST-207'], 'empty codes get the next free number');
select throws_ok($$ select * from public.create_locations((select id from public.floors where name = 'اختبار الدور الثالث'),
  'lab', '[{"name": "اختبار معمل جديد", "code": "301"}, {"name": "اختبار قاعة مكررة", "code": "204"}]') $$,
  'P0001', 'code_taken', 'a duplicate code stops the batch');
select is((select count(*)::int from public.locations where name = 'اختبار معمل جديد'), 0, 'and nothing from that batch is saved');
select throws_ok($$ select * from public.create_locations((select id from public.floors where name = 'اختبار الدور الثالث'),
  'lab', '[{"name": "اختبار معمل", "code": "30 1"}]') $$, 'P0001', 'invalid_code', 'codes allow letters, digits and dashes only');

select ok((select bool_and(length(token) >= 24) from public.qr_codes q join public.locations l on l.id = q.location_id
  join public.floors f on f.id = l.floor_id join public.buildings b on b.id = f.building_id where b.code = 'TST'),
  'every QR token is long and random');

-- Renaming keeps the code and the link (Planning §6.4).
create temp table before_rename as
  select q.code, q.token from public.qr_codes q join public.locations l on l.id = q.location_id where l.name = 'اختبار قاعة 204';
grant select on before_rename to authenticated;
select lives_ok($$ select public.update_location((select id from public.locations where name = 'اختبار قاعة 204'),
  'اختبار قاعة 204 (مجددة)', 'lecture_hall', (select id from public.floors where name = 'اختبار الدور الثالث'), null, true) $$,
  'an engineer renames a location and moves it to another floor of the same building');
select ok((select q.code = b.code and q.token = b.token from public.qr_codes q
  join public.locations l on l.id = q.location_id, before_rename b where l.name = 'اختبار قاعة 204 (مجددة)'),
  'the QR code and link stay the same');

select lives_ok($$ select public.save_building(null, 'OTH', 'مبنى آخر للاختبار', 'administrative', null, true) $$, 'second building');
select lives_ok($$ select public.save_floor(null, (select id from public.buildings where code = 'OTH'), 'اختبار الأرضي', 0, true) $$, 'its floor');
select throws_ok($$ select public.update_location((select id from public.locations where name = 'اختبار قاعة 205'),
  'اختبار قاعة 205', 'lecture_hall', (select id from public.floors where name = 'اختبار الأرضي'), null, true) $$,
  'P0001', 'invalid_floor', 'a location cannot move to another building (its code names the building)');
select throws_ok($$ select public.update_location((select id from public.locations where name = 'اختبار قاعة 205'),
  'اختبار قاعة 205', 'lecture_hall', (select id from public.floors where name = 'اختبار الدور الثاني'),
  '00000000-0000-0000-0000-000000000014', true) $$,
  'P0001', 'invalid_workstation_user', 'only workstations have an assigned user');
select lives_ok($$ select public.update_location((select id from public.locations where name = 'اختبار كمبيوتر الخزينة'),
  'اختبار كمبيوتر الخزينة', 'workstation', (select id from public.floors where name = 'اختبار الدور الثاني'),
  '00000000-0000-0000-0000-000000000014', true) $$, 'a workstation gets its user');

-- ---------------------------------------------------------------------------
-- Reads
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000014');
select ok((select count(*) from public.locations l join public.floors f on f.id = l.floor_id
  join public.buildings b on b.id = f.building_id where b.code = 'TST') = 4,
  'a reporter can read locations (to pick one when reporting)');
select is((select count(*)::int from public.qr_codes), 0, 'a reporter cannot list QR codes (no enumeration)');
select throws_ok($$ select workstation_user_id from public.locations limit 1 $$,
  '42501', null, 'a reporter cannot read who sits at a workstation');
select throws_ok($$ select * from public.admin_list_locations((select id from public.buildings where code = 'TST')) $$,
  'P0001', 'not_authorized', 'a reporter cannot use the admin list');
select is((select location_name from public.resolve_qr((select token from before_rename))), 'اختبار قاعة 204 (مجددة)',
  'a signed-in reporter resolves a QR token to its location');
select is((select count(*)::int from public.resolve_qr('not-a-real-token')), 0, 'an unknown token resolves to nothing');

select pg_temp.act_as('00000000-0000-0000-0000-000000000012');
select is((select workstation_user_name from public.admin_list_locations((select id from public.buildings where code = 'TST'))
  where name = 'اختبار كمبيوتر الخزينة'), 'مبلغ المواقع', 'the engineer sees the workstation user');
select lives_ok($$ select public.update_location((select id from public.locations where name = 'اختبار قاعة 204 (مجددة)'),
  'اختبار قاعة 204 (مجددة)', 'lecture_hall', (select id from public.floors where name = 'اختبار الدور الثالث'), null, false) $$,
  'an engineer archives a location');

select pg_temp.act_as('00000000-0000-0000-0000-000000000014');
select is((select count(*)::int from public.resolve_qr((select token from before_rename))), 0,
  'an archived location resolves to nothing, same as an unknown token');

select pg_temp.as_owner();
select is((select count(*)::int from public.audit_logs where action in ('building_created', 'floor_created',
  'location_created', 'location_updated') and actor_id = '00000000-0000-0000-0000-000000000012'), 12,
  'every change is audited with the actor');

-- Maintenance blocks the engineer.
update public.system_settings set value = 'true' where key = 'maintenance_mode';
select pg_temp.act_as('00000000-0000-0000-0000-000000000012');
select throws_ok($$ select public.save_building(null, 'MNT', 'مبنى الصيانة', 'educational', null, true) $$,
  'P0001', 'maintenance', 'maintenance mode blocks location changes for non-admins');

select pg_temp.as_owner();
select * from finish();
rollback;
