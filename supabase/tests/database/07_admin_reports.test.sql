-- Phase 7a database tests: maintenance mode (M1), audit log (M4, M5), issue categories,
-- version history, technician performance and the export log (N6).
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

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

create temp table results (name text primary key, res jsonb);
grant all on results to authenticated;
create function pg_temp.tid(p_name text) returns uuid language sql as $$
  select (res ->> 'ticket_id')::uuid from results where name = p_name
$$;

update public.profiles set is_active = false;
insert into public.closures (name, start_date, end_date)
values ('اختبار إغلاق اليوم', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date);

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000007a1', 'كلية اختبار الإدارة', 'college');
select pg_temp.make_user(('00000000-0000-0000-0000-000000000' || u)::uuid, 'm' || u || '@test.local')
from unnest(array['701', '711', '731', '732', '741']) u;
insert into public.profiles (id, full_name, username, email, role, org_unit_id, phone) values
  ('00000000-0000-0000-0000-000000000701', 'مشرف الإدارة', 'm.admin', 'm701@test.local', 'super_admin', null, null),
  ('00000000-0000-0000-0000-000000000711', 'مهندس الإدارة', 'm.eng', 'm711@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000000731', 'أحمد فني الأداء', 'm.tech1', 'm731@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000732', 'باسم فني الأداء', 'm.tech2', 'm732@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000741', 'مبلغ الإدارة', 'm.rep', 'm741@test.local', 'reporter', '00000000-0000-0000-0000-0000000007a1', '01022223333');
insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000007c1', 'ADM', 'اختبار مبنى الإدارة', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000007d1', '00000000-0000-0000-0000-0000000007c1', 'اختبار دور الإدارة');
insert into public.locations (floor_id, name, type)
select '00000000-0000-0000-0000-0000000007d1', 'اختبار مكتب ' || n, 'office' from generate_series(1, 3) n;

select pg_temp.act_as('00000000-0000-0000-0000-000000000741');
insert into results
select 't' || n, public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000007d1' and name = 'اختبار مكتب ' || n),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')])
from generate_series(1, 2) n;
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
select public.assign_ticket(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000731');
select public.assign_ticket(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000731');

-- ---------------------------------------------------------------------------
-- M1: maintenance mode
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000711');
select throws_ok($$ select public.admin_set_maintenance(true, 'x') $$, 'P0001', 'not_authorized', 'only the Super Admin switches maintenance on');
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
select lives_ok($$ select public.admin_set_maintenance(true, 'تحديث النظام حتى الساعة 2') $$, 'the Super Admin switches it on');
select is(public.maintenance_status() ->> 'message', 'تحديث النظام حتى الساعة 2', 'with the message users see');

select pg_temp.act_as('00000000-0000-0000-0000-000000000741');
select is((public.maintenance_status() ->> 'on')::boolean, true, 'every user can read that maintenance is on');
select throws_ok($$ select public.create_ticket((select id from public.locations where name = 'اختبار مكتب 3'),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')]) $$, 'P0001', 'maintenance',
  'no new tickets during maintenance, even straight through the API (M1)');
select throws_ok(format($$ select public.add_ticket_clarification(%L, 'توضيح') $$, pg_temp.tid('t1')), 'P0001', 'maintenance',
  'no ticket updates from the reporter');
select isnt(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 't1')), null,
  'the reporter can still follow his ticket');
select pg_temp.act_as('00000000-0000-0000-0000-000000000731');
select throws_ok(format($$ select public.advance_ticket(%L, 'accepted') $$, pg_temp.tid('t1')), 'P0001', 'maintenance',
  'no status changes by the technician');
select is((select count(*) from public.tickets where id = pg_temp.tid('t1')), 1::bigint, 'he can still read his tickets');
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
select lives_ok($$ select public.admin_save_category(null, 'اختبار فئة أثناء الصيانة', true, 50) $$,
  'the Super Admin still manages the system');
select lives_ok($$ select public.admin_set_maintenance(false) $$, 'and switches it off');
select pg_temp.as_owner();
select is((select count(*) from public.audit_logs where action in ('maintenance_on', 'maintenance_off')
           and actor_id = '00000000-0000-0000-0000-000000000701'), 2::bigint, 'both switches are in the audit log (§19)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000731');
select lives_ok(format($$ select public.advance_ticket(%L, 'accepted') $$, pg_temp.tid('t1')), 'after maintenance, work goes on');

-- ---------------------------------------------------------------------------
-- Issue categories
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000711');
select throws_ok($$ select public.admin_save_category(null, 'فئة من المهندس', true, 1) $$, 'P0001', 'not_authorized',
  'only the Super Admin manages categories (§18.1)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
insert into results select 'cat', jsonb_build_object('id', public.admin_save_category(null, 'اختبار التكييف', true, 20));
select throws_ok($$ select public.admin_save_category(null, 'اختبار التكييف', true, 21) $$, 'P0001', 'category_exists', 'no two with the same name');
select throws_ok($$ select public.admin_save_category(null, 'ا', true, 1) $$, 'P0001', 'invalid_input', 'a name needs 2 letters at least');
select lives_ok($$ select public.admin_save_category((select (res ->> 'id')::uuid from results where name = 'cat'), 'اختبار التكييف المركزي', false, 20) $$,
  'rename and switch off');
select is((select name || '|' || is_active from public.issue_categories where id = (select (res ->> 'id')::uuid from results where name = 'cat')),
  'اختبار التكييف المركزي|false', 'saved');
select pg_temp.act_as('00000000-0000-0000-0000-000000000741');
select throws_ok($$ select public.create_ticket((select id from public.locations where name = 'اختبار مكتب 3'),
  array[(select id from public.issue_categories where name = 'اختبار التكييف المركزي')]) $$, 'P0001', null,
  'a switched-off category cannot be reported');
select pg_temp.as_owner();
select is((select count(*) from public.audit_logs where action in ('category_created', 'category_updated')
           and actor_id = '00000000-0000-0000-0000-000000000701'), 3::bigint, 'category changes are audited');

-- ---------------------------------------------------------------------------
-- Version history (§18.3, OPN-11)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000711');
select is((select count(*) from public.release_versions), 0::bigint, 'engineers do not see the version notes (OPN-11)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
select ok((select count(*) from public.release_versions) >= 7, 'the Super Admin sees the history');
select lives_ok($$ select public.admin_add_release('9.9.1', current_date, 'اختبار: إصلاحات') $$, 'he adds a release');
select throws_ok($$ select public.admin_add_release('9.9.1', current_date, 'مكرر') $$, 'P0001', 'version_exists', 'a version number is used once');
select throws_ok($$ select public.admin_add_release('v10', current_date, 'خطأ') $$, 'P0001', 'invalid_input', 'the number reads like 1.2.3');

-- ---------------------------------------------------------------------------
-- Technician performance (§15.5)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000731');
select public.request_transfer(pg_temp.tid('t2'), 'يحتاج فني آخر');
select throws_ok($$ select * from public.technician_performance(current_date - 7, current_date) $$, 'P0001', 'not_authorized',
  'technicians do not see the report');
select pg_temp.act_as('00000000-0000-0000-0000-000000000711');
select is((select assigned::int || '|' || pending || '|' || transfers from public.technician_performance(current_date - 7, current_date)
           where technician_id = '00000000-0000-0000-0000-000000000731'), '2|2|1', 'engineers see assigned, pending and transfers');
select is((select string_agg(full_name, ',') from public.technician_performance(current_date - 7, current_date)
           where full_name like '%فني الأداء'), 'أحمد فني الأداء,باسم فني الأداء', 'ordered by name: no ranking (§15.5)');
select throws_ok($$ select * from public.technician_performance(current_date, current_date - 1) $$, 'P0001', 'invalid_input', 'the dates must make sense');
select ok(not exists (select 1 from information_schema.routines r join information_schema.parameters p using (specific_name)
                      where r.routine_name = 'technician_performance' and p.parameter_name ~* 'score|rank|rating'),
  'no score, rank or rating column');

-- ---------------------------------------------------------------------------
-- Export log (N6, CON-14)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000731');
select lives_ok($$ select public.log_export('tickets', 'xlsx', '{"view":"mine"}', 2) $$, 'a technician exports his tickets');
select throws_ok($$ select public.log_export('audit_logs', 'xlsx', '{}', 5) $$, 'P0001', 'not_authorized', 'only the Super Admin exports the audit log');
select throws_ok($$ select public.log_export('technician_performance', 'pdf', '{}', 5) $$, 'P0001', 'not_authorized', 'nor the performance report');
select pg_temp.act_as('00000000-0000-0000-0000-000000000701');
select lives_ok($$ select public.log_export('audit_logs', 'xlsx', '{}', 5) $$, 'the Super Admin exports the audit log');
select pg_temp.as_owner();
select is((select count(*) from public.audit_logs where action = 'export' and actor_id in
           ('00000000-0000-0000-0000-000000000731', '00000000-0000-0000-0000-000000000701')), 2::bigint, 'every export is recorded');
select is((select new_values ->> 'rows' from public.audit_logs where action = 'export' and actor_id = '00000000-0000-0000-0000-000000000731'),
  '2', 'with the format, the filters and the row count');

-- ---------------------------------------------------------------------------
-- M4, M5: the audit log cannot change and holds no secrets
-- ---------------------------------------------------------------------------
select throws_ok($$ update public.audit_logs set action = 'x' where action = 'export' $$, 'P0001', null, 'audit rows cannot be changed (M4)');
select throws_ok($$ delete from public.audit_logs where action = 'export' $$, 'P0001', null, 'nor deleted, even by the owner');
select pg_temp.act_as('00000000-0000-0000-0000-000000000711');
select is((select count(*) from public.audit_logs), 0::bigint, 'only the Super Admin reads the audit log');
select pg_temp.as_owner();
select is((select count(*) from public.audit_logs
           where coalesce(old_values::text, '') || coalesce(new_values::text, '') ~* '"(password|encrypted_password|token|token_hash|secret|p256dh|auth_key)"'),
  0::bigint, 'no passwords, tokens or keys in any audit row (M5)');

select * from finish();
rollback;
