-- Phase 7b database tests: Excel import (Planning §16, TESTING_PLAN M2; IMP-05, IMP-06).
begin;
create extension if not exists pgtap with schema extensions;
select plan(48);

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

create temp table b (name text primary key, id uuid);
grant all on b to authenticated;
create function pg_temp.bid(p_name text) returns uuid language sql as $$ select id from b where name = p_name $$;
create function pg_temp.row_of(p_batch uuid, p_row integer) returns public.import_rows language sql as $$
  select * from public.import_rows where batch_id = p_batch and row_number = p_row
$$;

update public.profiles set is_active = false;
insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000008a1', 'كلية اختبار الاستيراد', 'college');
select pg_temp.make_user(('00000000-0000-0000-0000-000000000' || u)::uuid, 'i' || u || '@test.local')
from unnest(array['801', '811', '831', '841']) u;
insert into public.profiles (id, full_name, username, email, role, org_unit_id) values
  ('00000000-0000-0000-0000-000000000801', 'مشرف الاستيراد', 'i.admin', 'i801@test.local', 'super_admin', null),
  ('00000000-0000-0000-0000-000000000811', 'مهندس الاستيراد', 'i.eng', 'i811@test.local', 'engineer', null),
  ('00000000-0000-0000-0000-000000000831', 'فني الاستيراد', 'i.tech', 'i831@test.local', 'technician', null),
  ('00000000-0000-0000-0000-000000000841', 'مبلغ الاستيراد', 'i.rep', 'i841@test.local', 'reporter', '00000000-0000-0000-0000-0000000008a1');
insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000008c1', 'IMPX', 'مبنى الاستيراد القديم', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000008d1', '00000000-0000-0000-0000-0000000008c1', 'الأرضي');
insert into public.locations (id, floor_id, name, type) values ('00000000-0000-0000-0000-0000000008e1', '00000000-0000-0000-0000-0000000008d1', 'قاعة قديمة', 'lecture_hall');
insert into public.qr_codes (location_id, code) values ('00000000-0000-0000-0000-0000000008e1', 'ZNU-QR-IMPX-101');

-- ---------------------------------------------------------------------------
-- Permissions (§16.1)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000831');
select throws_ok($$ select public.import_preview('places', 'a.xlsx', '[{"row": 2, "data": {"name": "x"}}]') $$,
  'P0001', 'not_authorized', 'a technician cannot import');
select pg_temp.act_as('00000000-0000-0000-0000-000000000841');
select throws_ok($$ select public.import_preview('places', 'a.xlsx', '[{"row": 2, "data": {"name": "x"}}]') $$,
  'P0001', 'not_authorized', 'a reporter cannot import');
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select throws_ok($$ select public.import_preview('users', 'a.xlsx', '[{"row": 2, "data": {"email": "x@y.z"}}]') $$,
  'P0001', 'not_authorized', 'an engineer cannot import users');
select throws_ok($$ select public.import_preview('org_units', 'a.xlsx', '[{"row": 2, "data": {"name": "x"}}]') $$,
  'P0001', 'not_authorized', 'an engineer cannot import colleges');
select pg_temp.act_as('00000000-0000-0000-0000-000000000801');
select throws_ok($$ select public.import_preview('places', 'a.xlsx', '[]') $$, 'P0001', 'invalid_import', 'an empty file is refused');
select throws_ok($$ select public.import_preview('places', 'a.xlsx', (select jsonb_agg(jsonb_build_object('row', n, 'data', '{}'::jsonb)) from generate_series(1, 1001) n)) $$,
  'P0001', 'invalid_import', 'more than 1000 rows is refused');

-- ---------------------------------------------------------------------------
-- Places preview (engineer): new building, existing building, duplicates, in-file duplicates, errors.
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
insert into b select 'places', public.import_preview('places', 'أماكن.xlsx', $j$[
  {"row": 2, "data": {"building_code": "IMPN", "building_name": "مبنى الاستيراد الجديد", "building_type": "administrative", "org_unit": "كلية اختبار الاستيراد", "floor": "الأول", "level": 1, "name": "مكتب 1", "type": "office", "number": null}},
  {"row": 3, "data": {"building_code": "IMPN", "building_name": "مبنى الاستيراد الجديد", "building_type": null, "org_unit": null, "floor": "الأول", "level": 1, "name": "مكتب 2", "type": "workstation", "number": null}},
  {"row": 4, "data": {"building_code": "IMPN", "building_name": "مبنى الاستيراد الجديد", "building_type": null, "org_unit": null, "floor": "الأول", "level": 1, "name": "مكتب 1", "type": "office", "number": null}},
  {"row": 5, "data": {"building_code": "IMPX", "building_name": "اسم مختلف", "building_type": null, "org_unit": null, "floor": "الأرضي", "level": 0, "name": "قاعة قديمة", "type": "lecture_hall", "number": null}},
  {"row": 6, "data": {"building_code": "IMPX", "building_name": "مبنى الاستيراد القديم", "building_type": null, "org_unit": null, "floor": "الأرضي", "level": 0, "name": "قاعة جديدة", "type": "lecture_hall", "number": "101"}},
  {"row": 7, "data": {"building_code": "IMPX", "building_name": "مبنى الاستيراد القديم", "building_type": null, "org_unit": null, "floor": "الثاني", "level": 2, "name": "قاعة 201", "type": "lecture_hall", "number": "201"}},
  {"row": 8, "data": {"building_code": "IMPY", "building_name": "مبنى الاستيراد القديم", "building_type": "educational", "org_unit": null, "floor": "الأول", "level": 1, "name": "معمل", "type": "lab", "number": null}},
  {"row": 9, "data": {"building_code": "IMPZ", "building_name": "مبنى بلا نوع", "building_type": null, "org_unit": null, "floor": "الأول", "level": 1, "name": "معمل", "type": "lab", "number": null}},
  {"row": 10, "data": {}, "error": "اسم الموقع مطلوب."},
  {"row": 11, "data": {"building_code": "IMPW", "building_name": "مبنى كلية مجهولة", "building_type": "educational", "org_unit": "كلية غير موجودة", "floor": "الأول", "level": 1, "name": "معمل", "type": "lab", "number": null}}
]$j$::jsonb);

select is((pg_temp.row_of(pg_temp.bid('places'), 2)).result, 'accepted', 'a location in a new building is accepted');
select is((pg_temp.row_of(pg_temp.bid('places'), 3)).result, 'accepted', 'a later row of the same new building needs no type again');
select is((pg_temp.row_of(pg_temp.bid('places'), 4)).result, 'duplicate', 'the same location twice in the file: the second is a duplicate');
select is((pg_temp.row_of(pg_temp.bid('places'), 5)).result, 'duplicate', 'a location that already exists is a duplicate');
select is((pg_temp.row_of(pg_temp.bid('places'), 6)).result, 'rejected', 'a number already printed on another location is rejected');
select is((pg_temp.row_of(pg_temp.bid('places'), 7)).result, 'accepted', 'a new floor of an existing building is accepted');
select is((pg_temp.row_of(pg_temp.bid('places'), 8)).result, 'rejected', 'a new building cannot reuse another building''s name');
select is((pg_temp.row_of(pg_temp.bid('places'), 9)).reason, 'نوع المبنى مطلوب لأن المبنى جديد.', 'a new building needs its type');
select is((pg_temp.row_of(pg_temp.bid('places'), 10)).reason, 'اسم الموقع مطلوب.', 'a format error found by the app is kept as the reason');
select is((pg_temp.row_of(pg_temp.bid('places'), 11)).result, 'rejected', 'an unknown college is rejected');
select is((select status from public.import_batches where id = pg_temp.bid('places')), 'preview', 'nothing is written before confirmation');
select is((select count(*) from public.buildings where code = 'IMPN'), 0::bigint, 'no building is created at preview');

-- Another uploader's batch is hidden from the engineer.
select pg_temp.act_as('00000000-0000-0000-0000-000000000801');
insert into b select 'admin_places', public.import_preview('places', 'b.xlsx', '[{"row": 2, "data": {}, "error": "x"}]');
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select is((select count(*) from public.import_batches where id = pg_temp.bid('admin_places')), 0::bigint, 'an engineer sees only his own batches');
select throws_ok(format('select public.import_confirm(%L)', pg_temp.bid('admin_places')), 'P0001', 'not_found', 'and cannot confirm another''s batch');

-- ---------------------------------------------------------------------------
-- Places confirmation: accepted rows only, nothing existing changed, counts, audit, once only.
-- ---------------------------------------------------------------------------
select is(public.import_confirm(pg_temp.bid('places')), '{"inserted": 3, "ignored": 2, "rejected": 5}'::jsonb, 'summary: 3 inserted, 2 ignored, 5 rejected');
select is((select type::text from public.buildings where code = 'IMPN'), 'administrative', 'the new building is created with its type');
select is((select o.name from public.buildings x join public.org_units o on o.id = x.org_unit_id where x.code = 'IMPN'), 'كلية اختبار الاستيراد', 'and its college');
select is((select count(*) from public.locations l join public.floors f on f.id = l.floor_id join public.buildings x on x.id = f.building_id where x.code = 'IMPN'), 2::bigint, 'two locations in the new building');
select is((select count(*) from public.floors f join public.buildings x on x.id = f.building_id where x.code = 'IMPN' and f.name = 'الأول'), 1::bigint, 'one floor created for both');
select ok(exists (select 1 from public.qr_codes where code = 'ZNU-QR-IMPN-001'), 'unnumbered locations are numbered automatically');
select ok(exists (select 1 from public.qr_codes where code = 'ZNU-QR-IMPX-201'), 'a typed number becomes the QR code');
select is((select name from public.buildings where code = 'IMPX'), 'مبنى الاستيراد القديم', 'an existing building is not renamed');
select is((select count(*) from public.locations where floor_id = '00000000-0000-0000-0000-0000000008d1'), 1::bigint, 'the existing floor is unchanged');
select is((select (inserted_count, ignored_count, rejected_count, status::text) from public.import_batches where id = pg_temp.bid('places')),
  row(3, 2, 5, 'confirmed'::text), 'the batch keeps its counts');
select pg_temp.as_owner();
select ok(exists (select 1 from public.audit_logs where action = 'import_confirmed' and entity_id = pg_temp.bid('places')::text
  and (new_values ->> 'inserted')::int = 3), 'the batch and its result are in the audit log');
select ok(exists (select 1 from public.audit_logs where action = 'location_created' and actor_id = '00000000-0000-0000-0000-000000000811'
  and new_values ->> 'code' = 'ZNU-QR-IMPX-201'), 'each created location is audited too');
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select throws_ok(format('select public.import_confirm(%L)', pg_temp.bid('places')), 'P0001', 'import_closed', 'a batch is confirmed once only');
select throws_ok(format('select public.import_cancel(%L)', pg_temp.bid('places')), 'P0001', 'import_closed', 'a confirmed batch cannot be cancelled');

-- A row that became a duplicate after the preview is ignored at confirmation.
insert into b select 'late', public.import_preview('places', 'c.xlsx', $j$[
  {"row": 2, "data": {"building_code": "IMPX", "building_name": "مبنى الاستيراد القديم", "building_type": null, "org_unit": null, "floor": "الأرضي", "level": 0, "name": "قاعة متأخرة", "type": "lab", "number": null}}
]$j$::jsonb);
select pg_temp.as_owner();
insert into public.locations (floor_id, name, type) values ('00000000-0000-0000-0000-0000000008d1', 'قاعة متأخرة', 'lab');
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select is(public.import_confirm(pg_temp.bid('late')), '{"inserted": 0, "ignored": 1, "rejected": 0}'::jsonb, 'a row added by someone else meanwhile is ignored');

-- Cancel
insert into b select 'cancel', public.import_preview('places', 'd.xlsx', '[{"row": 2, "data": {}, "error": "x"}]');
select lives_ok(format('select public.import_cancel(%L)', pg_temp.bid('cancel')), 'a preview can be cancelled');
select is((select status::text from public.import_batches where id = pg_temp.bid('cancel')), 'cancelled', 'and stays cancelled');

-- ---------------------------------------------------------------------------
-- Colleges and administrations (Super Admin)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000801');
insert into b select 'org', public.import_preview('org_units', 'كليات.xlsx', $j$[
  {"row": 2, "data": {"name": "كلية الاستيراد الثانية", "type": "college"}},
  {"row": 3, "data": {"name": "كلية اختبار الاستيراد", "type": "college"}},
  {"row": 4, "data": {"name": "كلية الاستيراد الثانية", "type": "college"}}
]$j$::jsonb);
select is(public.import_confirm(pg_temp.bid('org')), '{"inserted": 1, "ignored": 2, "rejected": 0}'::jsonb, 'colleges: new one inserted, existing and repeated ignored');

-- ---------------------------------------------------------------------------
-- Users (Super Admin): duplicates by e-mail, role and college checks, then row-by-row outcomes.
-- ---------------------------------------------------------------------------
insert into b select 'users', public.import_preview('users', 'حسابات.xlsx', $j$[
  {"row": 2, "data": {"full_name": "مستخدم جديد", "email": "new1@test.local", "phone": null, "role": "reporter", "org_unit": "كلية اختبار الاستيراد", "department": null}},
  {"row": 3, "data": {"full_name": "مستخدم مكرر", "email": "I801@test.local", "phone": null, "role": "reporter", "org_unit": "كلية اختبار الاستيراد", "department": null}},
  {"row": 4, "data": {"full_name": "مستخدم مكرر في الملف", "email": "new1@test.local", "phone": null, "role": "technician", "org_unit": null, "department": null}},
  {"row": 5, "data": {"full_name": "مستخدم كلية مجهولة", "email": "new2@test.local", "phone": null, "role": "reporter", "org_unit": "كلية غير موجودة", "department": null}},
  {"row": 6, "data": {"full_name": "فني جديد", "email": "new3@test.local", "phone": "01011112222", "role": "technician", "org_unit": null, "department": "الصيانة"}}
]$j$::jsonb);
select is((select array_agg(result::text order by row_number) from public.import_rows where batch_id = pg_temp.bid('users')),
  array['accepted', 'duplicate', 'duplicate', 'rejected', 'accepted'], 'users: e-mail duplicates (any case, in the file too) and unknown colleges');
select throws_ok(format('select public.import_confirm(%L)', pg_temp.bid('users')), 'P0001', 'invalid_import', 'users are not confirmed by the places function');
select is((select count(*) from public.import_users_take(pg_temp.bid('users'))), 2::bigint, 'the app takes the two accepted users');
select throws_ok(format('select * from public.import_users_take(%L)', pg_temp.bid('users')), 'P0001', 'import_closed', 'taking twice is refused');
select lives_ok(format('select public.import_users_row(%L, 2, ''inserted'')', pg_temp.bid('users')), 'the app records a created account');
select lives_ok(format('select public.import_users_row(%L, 6, ''failed'', ''تعذر إنشاء الحساب'')', pg_temp.bid('users')), 'and a failed one');
select is(public.import_users_finish(pg_temp.bid('users')), '{"inserted": 1, "ignored": 2, "rejected": 2}'::jsonb, 'users summary');

-- The engineer cannot import users even through the user functions.
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select throws_ok(format('select public.import_users_finish(%L)', pg_temp.bid('users')), 'P0001', 'not_found', 'an engineer cannot close a users batch');

-- ---------------------------------------------------------------------------
-- Maintenance mode stops imports (M1); the tables cannot be written directly.
-- ---------------------------------------------------------------------------
select pg_temp.as_owner();
update public.system_settings set value = 'true' where key = 'maintenance_mode';
select pg_temp.act_as('00000000-0000-0000-0000-000000000811');
select throws_ok($$ select public.import_preview('places', 'a.xlsx', '[{"row": 2, "data": {}, "error": "x"}]') $$, 'P0001', 'maintenance', 'no import during maintenance');
select pg_temp.as_owner();
update public.system_settings set value = 'false' where key = 'maintenance_mode';
select pg_temp.act_as('00000000-0000-0000-0000-000000000801');
select throws_ok($$ insert into public.import_batches (entity_type, file_name, uploaded_by) values ('places', 'x', auth.uid()) $$,
  '42501', null, 'batches cannot be written directly');

select * from finish();
rollback;
