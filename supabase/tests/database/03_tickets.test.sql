-- Phase 3 database tests: tickets (TESTING_PLAN T1, T3–T13; T2 and T6 are in scripts/db-concurrency-test.sh).
-- Run with: npm run db:test
begin;
create extension if not exists pgtap with schema extensions;
select plan(80);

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

-- Results of create_ticket, by a short name.
create temp table results (name text primary key, res jsonb);
grant all on results to authenticated;
create function pg_temp.tid(p_name text) returns uuid language sql as $$
  select (res ->> 'ticket_id')::uuid from results where name = p_name
$$;
create function pg_temp.cat(p_name text) returns uuid language sql as $$
  select id from public.issue_categories where name = p_name
$$;

-- Independent of data already in the database.
update public.profiles set is_active = false;

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000000b1', 'كلية اختبار البلاغات', 'college');
select pg_temp.make_user('00000000-0000-0000-0000-000000000021', 't-admin@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000022', 't-eng@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000023', 't-tech@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000024', 't-rep-a@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000025', 't-rep-b@test.local');
insert into public.profiles (id, full_name, username, email, role, org_unit_id) values
  ('00000000-0000-0000-0000-000000000021', 'مشرف البلاغات', 't.admin', 't-admin@test.local', 'super_admin', null),
  ('00000000-0000-0000-0000-000000000022', 'مهندس البلاغات', 't.eng', 't-eng@test.local', 'engineer', null),
  ('00000000-0000-0000-0000-000000000023', 'فني البلاغات', 't.tech', 't-tech@test.local', 'technician', null),
  ('00000000-0000-0000-0000-000000000024', 'مبلغ أول', 't.rep.a', 't-rep-a@test.local', 'reporter', '00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-000000000025', 'مبلغ ثان', 't.rep.b', 't-rep-b@test.local', 'reporter', '00000000-0000-0000-0000-0000000000b1');

insert into public.buildings (id, code, name, type) values
  ('00000000-0000-0000-0000-0000000000c1', 'TKT', 'اختبار مبنى البلاغات', 'educational');
insert into public.floors (id, building_id, name) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'اختبار الدور الأول');
insert into public.locations (id, floor_id, name, type, is_active) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'اختبار قاعة 1', 'lecture_hall', true),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'اختبار مكتب 1', 'office', true),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000d1', 'اختبار موقع مؤرشف', 'room', false),
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000d1', 'اختبار معمل 1', 'lab', true);
insert into public.issue_categories (id, name, is_active, sort_order) values
  ('00000000-0000-0000-0000-0000000000f1', 'اختبار فئة معطلة', false, 99);

-- ---------------------------------------------------------------------------
-- Categories (OPN-15)
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.issue_categories where is_active and name in (
  'جهاز الكمبيوتر', 'الطابعة والماسح الضوئي', 'الشبكة والإنترنت',
  'جهاز العرض (البروجيكتور) والشاشات', 'السبورة الذكية', 'الصوتيات والميكروفونات')), 6,
  'the six approved categories exist');
select is((select count(*)::int from public.issue_categories where name = 'أخرى'), 0, 'there is no "other" category');

-- ---------------------------------------------------------------------------
-- Who may create (Planning §8.1, OPN-03)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000023');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e1', array[pg_temp.cat('جهاز الكمبيوتر')]) $$,
  'P0001', 'not_authorized', 'a technician cannot create tickets');
select pg_temp.act_as('00000000-0000-0000-0000-000000000022');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e1', array[pg_temp.cat('جهاز الكمبيوتر')]) $$,
  'P0001', 'not_authorized', 'an engineer cannot create tickets');
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e1', array[pg_temp.cat('جهاز الكمبيوتر')], null,
  '00000000-0000-0000-0000-000000000025') $$,
  'P0001', 'not_authorized', 'a reporter cannot create a ticket for someone else');
select throws_ok($$ insert into public.tickets (ticket_number, year, seq, reporter_id, created_by_id, location_id,
  building_name_snap, floor_name_snap, location_name_snap, priority)
  values ('ZNU-2026-999999', 2026, 999999, auth.uid(), auth.uid(), '00000000-0000-0000-0000-0000000000e1', 'a', 'b', 'c', 'normal') $$,
  '42501', null, 'no direct inserts into tickets');

-- ---------------------------------------------------------------------------
-- Creation, numbering, multiple issues, priority (T1, T3, T8)
-- ---------------------------------------------------------------------------
insert into results select 'hall', public.create_ticket('00000000-0000-0000-0000-0000000000e1',
  array[pg_temp.cat('جهاز الكمبيوتر'), pg_temp.cat('الشبكة والإنترنت'), pg_temp.cat('جهاز الكمبيوتر')], '  الجهاز لا يعمل  ');
insert into results select 'office', public.create_ticket('00000000-0000-0000-0000-0000000000e2',
  array[pg_temp.cat('الطابعة والماسح الضوئي'), pg_temp.cat('جهاز الكمبيوتر')]);

select is((select count(*)::int from public.tickets), 0, 'a reporter cannot list tickets directly (§8.9)');

select pg_temp.as_owner();
select matches((select res ->> 'ticket_number' from results where name = 'hall'), '^ZNU-[0-9]{4}-[0-9]{6}$',
  'the ticket number looks like ZNU-YYYY-000001');
select is((select year from public.tickets where id = pg_temp.tid('hall')),
  extract(year from now() at time zone 'Africa/Cairo')::integer, 'the year is the current year in Cairo');
select is((select seq from public.tickets where id = pg_temp.tid('office')),
  (select seq + 1 from public.tickets where id = pg_temp.tid('hall')), 'numbers follow each other');
select is((select last_seq from public.ticket_counters where year = (select year from public.tickets where id = pg_temp.tid('office'))),
  (select seq from public.tickets where id = pg_temp.tid('office')), 'the yearly counter holds the last number');
select is((select count(*)::int from public.ticket_issue_items where ticket_id = pg_temp.tid('hall')), 2,
  'one ticket holds several issues, a repeated category counts once');
select is((select priority::text from public.tickets where id = pg_temp.tid('hall')), 'urgent', 'a lecture hall ticket is urgent');
select is((select priority::text from public.tickets where id = pg_temp.tid('office')), 'normal', 'an office ticket is normal');
select is((select description from public.tickets where id = pg_temp.tid('hall')), 'الجهاز لا يعمل', 'the description is trimmed');
select is((select description from public.tickets where id = pg_temp.tid('office')), null, 'the description is optional');
select is((select building_name_snap || ' / ' || floor_name_snap || ' / ' || location_name_snap from public.tickets where id = pg_temp.tid('hall')),
  'اختبار مبنى البلاغات / اختبار الدور الأول / اختبار قاعة 1', 'place names are kept on the ticket');
select is((select reporter_id = created_by_id and reporter_id = '00000000-0000-0000-0000-000000000024' from public.tickets where id = pg_temp.tid('hall')),
  true, 'the reporter owns and created the ticket');
select is((select to_status::text || ':' || coalesce(from_status::text, '-') || ':' || actor_id::text from public.status_history where ticket_id = pg_temp.tid('hall')),
  'new:-:00000000-0000-0000-0000-000000000024', 'creation is the first status step, with its actor');
select is((select count(*)::int from public.audit_logs where action = 'ticket_created' and entity_id = pg_temp.tid('hall')::text), 1,
  'creation is in the audit log');

-- Validation
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array[]::uuid[]) $$,
  'P0001', 'invalid_categories', 'at least one category is required');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array['00000000-0000-0000-0000-0000000000f1'::uuid]) $$,
  'P0001', 'invalid_categories', 'an inactive category cannot be chosen');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e3', array[pg_temp.cat('السبورة الذكية')]) $$,
  'P0001', 'invalid_location', 'an archived location cannot be reported');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array[pg_temp.cat('السبورة الذكية')], repeat('x', 2001)) $$,
  'P0001', 'invalid_description', 'the description has a maximum length');

-- ---------------------------------------------------------------------------
-- Duplicate prevention (T4, T5)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000025');
insert into results select 'partial', public.create_ticket('00000000-0000-0000-0000-0000000000e1',
  array[pg_temp.cat('جهاز الكمبيوتر'), pg_temp.cat('السبورة الذكية')]);
insert into results select 'all_dup', public.create_ticket('00000000-0000-0000-0000-0000000000e1',
  array[pg_temp.cat('جهاز الكمبيوتر'), pg_temp.cat('الشبكة والإنترنت')]);

select pg_temp.as_owner();
select isnt((select res ->> 'ticket_number' from results where name = 'partial'), null,
  'a ticket is created with the new issues');
select is((select array_agg(category_name_snap) from public.ticket_issue_items where ticket_id = pg_temp.tid('partial')),
  array['السبورة الذكية'], 'the duplicate issue is left out of the new ticket');
select is((select res -> 'duplicates' -> 0 ->> 'ticket_number' from results where name = 'partial'),
  (select res ->> 'ticket_number' from results where name = 'hall'), 'the open ticket number is shown for the duplicate');
select is((select res ->> 'ticket_id' from results where name = 'all_dup'), null, 'no ticket when every issue is a duplicate');
select is((select jsonb_array_length(res -> 'duplicates') from results where name = 'all_dup'), 2, 'both open tickets are listed');
select is((select count(*)::int from public.tickets where location_id = '00000000-0000-0000-0000-0000000000e1'), 2,
  'only two tickets exist at the hall');
select throws_ok($$ insert into public.ticket_issue_items (ticket_id, category_id, category_name_snap, location_id)
  values (pg_temp.tid('partial'), pg_temp.cat('جهاز الكمبيوتر'), 'x', '00000000-0000-0000-0000-0000000000e1') $$,
  '23505', null, 'the database itself refuses a second open issue at the same place');

-- ---------------------------------------------------------------------------
-- Admin creates on behalf (T13, OPN-03)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000021');
insert into results select 'behalf', public.create_ticket('00000000-0000-0000-0000-0000000000e4',
  array[pg_temp.cat('السبورة الذكية')], null, '00000000-0000-0000-0000-000000000024');
select is((select reporter_id::text || '|' || created_by_id::text from public.tickets where id = pg_temp.tid('behalf')),
  '00000000-0000-0000-0000-000000000024|00000000-0000-0000-0000-000000000021',
  'the ticket belongs to the reporter and records the admin as creator');
select is((select priority::text from public.tickets where id = pg_temp.tid('behalf')), 'urgent', 'a lab ticket is urgent');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array[pg_temp.cat('الشبكة والإنترنت')], null,
  '00000000-0000-0000-0000-000000000023') $$, 'P0001', 'invalid_reporter', 'the owner must be a reporter');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array[pg_temp.cat('الشبكة والإنترنت')]) $$,
  'P0001', 'invalid_reporter', 'the admin must choose the owner');

-- ---------------------------------------------------------------------------
-- Tracking by number (Planning §8.9, §14.4)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select is((public.get_my_ticket(lower((select res ->> 'ticket_number' from results where name = 'hall'))) ->> 'id')::uuid,
  pg_temp.tid('hall'), 'the reporter opens their ticket by number');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'behalf')) ->> 'ticket_number',
  (select res ->> 'ticket_number' from results where name = 'behalf'), 'the reporter follows a ticket created for them');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'hall')) -> 'timeline' -> 0 ->> 'kind',
  'created', 'the public timeline starts with the creation');
select pg_temp.act_as('00000000-0000-0000-0000-000000000025');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'hall')), null,
  'another reporter gets nothing for the same number');
select pg_temp.act_as('00000000-0000-0000-0000-000000000023');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'hall')), null,
  'the tracking function is for reporters only');

-- ---------------------------------------------------------------------------
-- Edit and clarify before work starts (T9)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select lives_ok($$ select public.update_ticket_description(pg_temp.tid('hall'), 'الجهاز لا يعمل والشاشة سوداء') $$,
  'the owner edits the description before work starts');
select lives_ok($$ select public.add_ticket_clarification(pg_temp.tid('hall'), 'الجهاز رقم 3 في الصف الأول') $$,
  'the owner adds a clarification');
select throws_ok($$ select public.add_ticket_clarification(pg_temp.tid('hall'), '   ') $$,
  'P0001', 'invalid_message', 'an empty clarification is refused');
select pg_temp.act_as('00000000-0000-0000-0000-000000000025');
select throws_ok($$ select public.update_ticket_description(pg_temp.tid('hall'), 'تعديل من شخص آخر') $$,
  'P0001', 'not_found', 'another reporter cannot edit the ticket');

select pg_temp.as_owner();
select is((select old_description || ' → ' || new_description from public.description_revisions where ticket_id = pg_temp.tid('hall')),
  'الجهاز لا يعمل → الجهاز لا يعمل والشاشة سوداء', 'the edit is kept with old and new text');
select is((select description from public.tickets where id = pg_temp.tid('hall')), 'الجهاز لا يعمل والشاشة سوداء',
  'the new description is saved');

-- ---------------------------------------------------------------------------
-- Status steps (T11, T12)
-- ---------------------------------------------------------------------------
select throws_ok($$ update public.tickets set status = 'closed' where id = pg_temp.tid('office') $$,
  'P0001', 'invalid_transition', 'a new ticket cannot be closed directly');
select throws_ok($$ update public.tickets set status = 'started' where id = pg_temp.tid('office') $$,
  'P0001', 'invalid_transition', 'no step can be skipped');
select lives_ok($$
  update public.tickets set status = 'assigned', assigned_technician_id = '00000000-0000-0000-0000-000000000023' where id = pg_temp.tid('hall');
  update public.tickets set status = 'accepted' where id = pg_temp.tid('hall');
  update public.tickets set status = 'on_the_way' where id = pg_temp.tid('hall');
  update public.tickets set status = 'started' where id = pg_temp.tid('hall');
$$, 'the steps go one at a time');
select is((select count(*)::int from public.status_history where ticket_id = pg_temp.tid('hall')), 5,
  'every step is in the status history');

select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select throws_ok($$ select public.update_ticket_description(pg_temp.tid('hall'), 'بعد بدء العمل') $$,
  'P0001', 'ticket_locked', 'no description edit after work starts');
select throws_ok($$ select public.add_ticket_clarification(pg_temp.tid('hall'), 'بعد بدء العمل') $$,
  'P0001', 'ticket_locked', 'no clarification after work starts');
select throws_ok($$ select public.cancel_ticket(pg_temp.tid('hall'), 'لم أعد أحتاجه') $$,
  'P0001', 'ticket_locked', 'no cancellation by the reporter after work starts');

select pg_temp.as_owner();
update public.tickets set status = 'escalated' where id = pg_temp.tid('hall');
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'hall')) ->> 'status', 'started',
  'the reporter never sees the escalation (DSN-04)');
select is((select count(*)::int from jsonb_array_elements(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 'hall')) -> 'timeline') e
  where e ->> 'status' = 'escalated'), 0, 'the public timeline hides escalation steps');

select pg_temp.as_owner();
update public.tickets set status = 'eng_assigned' where id = pg_temp.tid('hall');
update public.tickets set status = 'eng_on_the_way' where id = pg_temp.tid('hall');
update public.tickets set status = 'eng_started' where id = pg_temp.tid('hall');
update public.tickets set status = 'closed', closed_at = now() where id = pg_temp.tid('hall');
select is((select bool_or(is_open) from public.ticket_issue_items where ticket_id = pg_temp.tid('hall')), false,
  'closing closes every issue of the ticket');
select throws_ok($$ update public.tickets set description = 'تعديل بعد الإغلاق' where id = pg_temp.tid('hall') $$,
  'P0001', 'ticket_locked', 'a closed ticket is read-only (T12)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000025');
insert into results select 'after_close', public.create_ticket('00000000-0000-0000-0000-0000000000e1',
  array[pg_temp.cat('جهاز الكمبيوتر')]);
select isnt((select res ->> 'ticket_id' from results where name = 'after_close'), null,
  'a closed ticket does not block a new one for the same issue (T7)');

-- ---------------------------------------------------------------------------
-- Cancellation (T10)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select throws_ok($$ select public.cancel_ticket(pg_temp.tid('office'), ' ') $$,
  'P0001', 'invalid_reason', 'a reason is required to cancel');
select lives_ok($$ select public.cancel_ticket(pg_temp.tid('office'), 'تم حل المشكلة بنفسي') $$,
  'the owner cancels before work starts');

select pg_temp.as_owner();
select is((select status::text || '|' || cancel_reason || '|' || cancelled_by::text from public.tickets where id = pg_temp.tid('office')),
  'cancelled|تم حل المشكلة بنفسي|00000000-0000-0000-0000-000000000024', 'the cancellation keeps who, why and the status');
select is((select count(*)::int from public.ticket_issue_items where ticket_id = pg_temp.tid('office') and is_open), 0,
  'cancelling a multi-issue ticket cancels all its issues');
select is((select reason from public.status_history where ticket_id = pg_temp.tid('office') and to_status = 'cancelled'),
  'تم حل المشكلة بنفسي', 'the reason is in the status history');
select is((select count(*)::int from public.tickets where id = pg_temp.tid('office')), 1, 'a cancelled ticket is kept');

select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
insert into results select 'after_cancel', public.create_ticket('00000000-0000-0000-0000-0000000000e2',
  array[pg_temp.cat('الطابعة والماسح الضوئي')]);
select isnt((select res ->> 'ticket_id' from results where name = 'after_cancel'), null,
  'a cancelled ticket does not block a new one for the same issue');

-- ---------------------------------------------------------------------------
-- Admin powers (OPN-02, Planning §10)
-- ---------------------------------------------------------------------------
select throws_ok($$ select public.admin_set_ticket_priority(pg_temp.tid('behalf'), 'normal', 'سبب') $$,
  'P0001', 'not_authorized', 'a reporter cannot change the priority');
select pg_temp.act_as('00000000-0000-0000-0000-000000000021');
select throws_ok($$ select public.admin_set_ticket_priority(pg_temp.tid('behalf'), 'normal', '') $$,
  'P0001', 'invalid_reason', 'changing the priority needs a reason');
select lives_ok($$ select public.admin_set_ticket_priority(pg_temp.tid('behalf'), 'normal', 'المعمل غير مستخدم هذا الأسبوع') $$,
  'the admin changes the priority with a reason');
select lives_ok($$ select public.add_ticket_clarification(pg_temp.tid('behalf'), 'توضيح من المشرف') $$,
  'the admin may add a clarification');
select throws_ok($$ select public.add_ticket_clarification(pg_temp.tid('office'), 'على بلاغ ملغى') $$,
  'P0001', 'ticket_locked', 'nothing is added to a cancelled ticket');
select lives_ok($$ select public.update_ticket_description(pg_temp.tid('hall'), 'تصحيح من المشرف بعد الإغلاق') $$,
  'the admin may edit a closed ticket (override, audited)');

select pg_temp.as_owner();
select is((select priority::text || '|' || priority_changed_by::text from public.tickets where id = pg_temp.tid('behalf')),
  'normal|00000000-0000-0000-0000-000000000021', 'the new priority and who changed it are kept');
select is((select count(*)::int from public.audit_logs where action = 'ticket_priority_changed' and entity_id = pg_temp.tid('behalf')::text), 1,
  'the priority change is audited');

-- ---------------------------------------------------------------------------
-- Who sees what (PERMISSIONS_RLS §3–§4)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000023');
select is((select array_agg(id) from public.tickets), array[pg_temp.tid('hall')],
  'a technician sees only the ticket assigned to them');
select is((select count(*)::int from public.reporter_messages where ticket_id = pg_temp.tid('behalf')), 0,
  'a technician cannot read clarifications of other tickets');
select pg_temp.act_as('00000000-0000-0000-0000-000000000022');
select is((select count(*)::int from public.tickets where id in (pg_temp.tid('hall'), pg_temp.tid('office'))), 0,
  'an engineer does not see closed or cancelled normal tickets');
select ok((select count(*) from public.tickets where id = pg_temp.tid('behalf')) = 1,
  'an engineer sees open tickets (for redistribution)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select is((select count(*)::int from public.status_history), 0, 'a reporter cannot read the status history directly');
select throws_ok($$ update public.tickets set description = 'x' where id = pg_temp.tid('behalf') $$,
  '42501', null, 'no direct updates from the browser');

-- ---------------------------------------------------------------------------
-- Maintenance mode (PERMISSIONS_RLS §2.3)
-- ---------------------------------------------------------------------------
select pg_temp.as_owner();
update public.system_settings set value = 'true' where key = 'maintenance_mode';
select pg_temp.act_as('00000000-0000-0000-0000-000000000024');
select throws_ok($$ select public.create_ticket('00000000-0000-0000-0000-0000000000e4', array[pg_temp.cat('الشبكة والإنترنت')]) $$,
  'P0001', 'maintenance', 'no new tickets during maintenance');

select * from finish();
rollback;
