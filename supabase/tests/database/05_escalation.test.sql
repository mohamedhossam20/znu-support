-- Phase 5 database tests: escalation (TESTING_PLAN E1, E3–E8). E2, two engineers claiming at
-- the same moment, is in scripts/db-concurrency-test.sh. Times are injected where it matters.
begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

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
create function pg_temp.at(p text) returns timestamptz language sql as $$ select (p || ' Africa/Cairo')::timestamptz $$;

create temp table results (name text primary key, res jsonb);
grant all on results to authenticated;
create function pg_temp.tid(p_name text) returns uuid language sql as $$
  select (res ->> 'ticket_id')::uuid from results where name = p_name
$$;
create function pg_temp.status(p_name text) returns text language sql as $$
  select status::text from public.tickets where id = pg_temp.tid(p_name)
$$;
create function pg_temp.req(p_name text) returns uuid language sql as $$
  select id from public.engineer_support_requests where ticket_id = pg_temp.tid(p_name) order by created_at desc limit 1
$$;

update public.profiles set is_active = false;
-- New tickets wait in the queue during the test, whatever the real clock says.
insert into public.closures (name, start_date, end_date)
values ('اختبار إغلاق اليوم', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date);

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000005a1', 'كلية اختبار التصعيد', 'college');
select pg_temp.make_user('00000000-0000-0000-0000-000000000501', 'e-admin@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000511', 'e-eng1@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000512', 'e-eng2@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000513', 'e-eng3@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000531', 'e-tech@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000532', 'e-tech2@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000541', 'e-rep@test.local');
insert into public.profiles (id, full_name, username, email, role, org_unit_id, phone) values
  ('00000000-0000-0000-0000-000000000501', 'مشرف التصعيد', 'e.admin', 'e-admin@test.local', 'super_admin', null, null),
  ('00000000-0000-0000-0000-000000000511', 'مهندس أول', 'e.eng1', 'e-eng1@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000000512', 'مهندس ثان', 'e.eng2', 'e-eng2@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000000513', 'مهندس ثالث', 'e.eng3', 'e-eng3@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000000531', 'فني التصعيد', 'e.tech', 'e-tech@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000532', 'فني آخر', 'e.tech2', 'e-tech2@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000541', 'مبلغ التصعيد', 'e.rep', 'e-rep@test.local', 'reporter', '00000000-0000-0000-0000-0000000005a1', '01098765432');

insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000005c1', 'ESC', 'اختبار مبنى التصعيد', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000005d1', '00000000-0000-0000-0000-0000000005c1', 'اختبار دور التصعيد');
insert into public.locations (floor_id, name, type)
select '00000000-0000-0000-0000-0000000005d1', 'اختبار معمل ' || n, 'lab' from generate_series(1, 4) n;

select pg_temp.act_as('00000000-0000-0000-0000-000000000541');
insert into results
select 't' || n, public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000005d1' and name = 'اختبار معمل ' || n),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')])
from generate_series(1, 4) n;

-- All four go to the technician; t1–t3 reach "started", t4 stays "accepted".
select pg_temp.act_as('00000000-0000-0000-0000-000000000501');
select public.assign_ticket(pg_temp.tid('t' || n), '00000000-0000-0000-0000-000000000531') from generate_series(1, 4) n;
select pg_temp.act_as('00000000-0000-0000-0000-000000000531');
select public.advance_ticket(pg_temp.tid('t' || n), 'accepted') from generate_series(1, 4) n;
select public.advance_ticket(pg_temp.tid('t' || n), 'on_the_way') from generate_series(1, 3) n;
select public.advance_ticket(pg_temp.tid('t' || n), 'started') from generate_series(1, 3) n;

-- ---------------------------------------------------------------------------
-- E1: escalation only after "started", with reason, steps and results
-- ---------------------------------------------------------------------------
select throws_ok($$ select public.escalate_ticket(pg_temp.tid('t4'), 'سبب', 'خطوات', 'نتائج') $$,
  'P0001', 'escalation_not_allowed', 'no escalation before "started" (E1)');
select throws_ok($$ select public.escalate_ticket(pg_temp.tid('t1'), 'سبب', '', 'نتائج') $$,
  'P0001', 'invalid_escalation', 'the steps attempted are required (E1)');
select throws_ok($$ select public.escalate_ticket(pg_temp.tid('t1'), 'سبب', 'خطوات', '  ') $$,
  'P0001', 'invalid_escalation', 'the results are required (E1)');
select throws_ok($$ select public.escalate_ticket(pg_temp.tid('t1'), '', 'خطوات', 'نتائج') $$,
  'P0001', 'invalid_escalation', 'the reason is required (E1)');
select public.request_transfer(pg_temp.tid('t1'), 'طلب قبل التصعيد');
select lives_ok($$ select public.escalate_ticket(pg_temp.tid('t1'), 'اللوحة الأم معطلة', 'غيرت الرامات وكابل الكهرباء', 'الجهاز لا يقلع') $$,
  'the technician escalates a started ticket');
select lives_ok($$ select public.escalate_ticket(pg_temp.tid('t2'), 'عطل في السويتش', 'أعدت التشغيل', 'لا يوجد اتصال') $$, 'and a second one');
select lives_ok($$ select public.escalate_ticket(pg_temp.tid('t3'), 'شاشة محروقة', 'جربت كابل آخر', 'لا صورة') $$, 'and a third one');
select is(pg_temp.status('t1'), 'escalated', 'the ticket is escalated');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'closed') $$,
  'P0001', 'not_found', 'the technician no longer moves an escalated ticket');
select throws_ok($$ select public.escalate_ticket(pg_temp.tid('t1'), 'سبب', 'خطوات', 'نتائج') $$,
  'P0001', 'escalation_not_allowed', 'nor escalates it twice');
select is((select count(*)::int from public.escalations where ticket_id = pg_temp.tid('t1')), 1, 'the technician still reads the escalation');

select pg_temp.as_owner();
select is((select status::text from public.transfer_requests where ticket_id = pg_temp.tid('t1')), 'cancelled',
  'escalating cancels a pending transfer request');
select is((select steps_attempted || ' | ' || results from public.escalations where ticket_id = pg_temp.tid('t1')),
  'غيرت الرامات وكابل الكهرباء | الجهاز لا يقلع', 'the technician''s attempts are kept (§12.2)');
select is((select reason from public.status_history where ticket_id = pg_temp.tid('t1') and to_status = 'escalated'),
  'اللوحة الأم معطلة', 'the reason is in the history');

-- ---------------------------------------------------------------------------
-- The shared queue and the claim
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select is((select count(*)::int from public.escalations where status = 'pending'), 3, 'every engineer sees the shared queue');
select pg_temp.act_as('00000000-0000-0000-0000-000000000531');
select throws_ok($$ select public.claim_escalation(pg_temp.tid('t1')) $$, 'P0001', 'not_authorized', 'a technician cannot claim');
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select lives_ok($$ select public.claim_escalation(pg_temp.tid('t1')) $$, 'the first engineer claims');
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select throws_ok($$ select public.claim_escalation(pg_temp.tid('t1')) $$, 'P0001', 'escalation_taken', 'the second one is told it is taken');
select pg_temp.as_owner();
select is((select status::text || '|' || primary_engineer_id::text from public.tickets where id = pg_temp.tid('t1')),
  'eng_assigned|00000000-0000-0000-0000-000000000511', 'the claiming engineer is now responsible');
select is((select status::text || '|' || engineer_id::text from public.escalations where ticket_id = pg_temp.tid('t1')),
  'claimed|00000000-0000-0000-0000-000000000511', 'the escalation is claimed');
select is((select assigned_technician_id from public.tickets where id = pg_temp.tid('t1')),
  '00000000-0000-0000-0000-000000000531'::uuid, 'the technician stays on record');

-- ---------------------------------------------------------------------------
-- The engineer's steps (§12.4)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'eng_on_the_way') $$,
  'P0001', 'not_found', 'another engineer cannot move it');
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'eng_started') $$,
  'P0001', 'invalid_transition', 'the engineer cannot skip "on the way"');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'started') $$,
  'P0001', 'invalid_transition', 'nor use the technician''s steps');
select throws_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000512') $$,
  'P0001', 'helper_not_allowed', 'no helper before the engineer starts work (E4)');
select lives_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'eng_on_the_way');
                   select public.advance_ticket(pg_temp.tid('t1'), 'eng_started') $$, 'on the way, then started');
select is(public.get_ticket_contact(pg_temp.tid('t1')) ->> 'phone', '01098765432', 'the primary engineer sees the reporter phone');
select pg_temp.act_as('00000000-0000-0000-0000-000000000531');
select is(public.get_ticket_contact(pg_temp.tid('t1')), null, 'the technician no longer does');

-- ---------------------------------------------------------------------------
-- Helper engineer (E4, E5, E6)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select throws_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000511') $$,
  'P0001', 'invalid_engineer', 'the primary cannot be his own helper');
select lives_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000512') $$, 'the primary asks engineer 2');
select throws_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000513') $$,
  'P0001', 'helper_exists', 'a second request is refused while one is pending (E4)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000513');
select throws_ok($$ select public.respond_helper(pg_temp.req('t1'), true) $$, 'P0001', 'not_found', 'only the asked engineer answers');
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select lives_ok($$ select public.respond_helper(pg_temp.req('t1'), false) $$, 'engineer 2 rejects');
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select lives_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000513') $$,
  'after a rejection the primary asks someone else');
select pg_temp.act_as('00000000-0000-0000-0000-000000000513');
select lives_ok($$ select public.respond_helper(pg_temp.req('t1'), true) $$, 'engineer 3 accepts');
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select throws_ok($$ select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000512') $$,
  'P0001', 'helper_exists', 'no third engineer (E4)');
select pg_temp.as_owner();
select is((select string_agg(status::text, ',' order by created_at) from public.engineer_support_requests where ticket_id = pg_temp.tid('t1')),
  'rejected,accepted', 'the rejected request is kept');

select pg_temp.act_as('00000000-0000-0000-0000-000000000513');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'closed') $$, 'P0001', 'not_found', 'the helper cannot close (E5)');
select lives_ok($$ select public.add_internal_note(pg_temp.tid('t1'), 'المساعد: فحصت مزود الطاقة') $$, 'the helper writes notes');
select is(public.get_ticket_contact(pg_temp.tid('t1')) ->> 'phone', '01098765432', 'and sees the reporter phone');
select throws_ok($$ select public.cancel_helper(pg_temp.req('t1'), 'سبب') $$, 'P0001', 'not_found', 'the helper cannot end the help himself');

select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select throws_ok($$ select public.cancel_helper(pg_temp.req('t1'), '') $$, 'P0001', 'invalid_reason', 'ending the help needs a reason (E6)');
select lives_ok($$ select public.cancel_helper(pg_temp.req('t1'), 'لم نعد نحتاج المساعدة') $$, 'the primary ends the help');
select pg_temp.act_as('00000000-0000-0000-0000-000000000513');
select is(public.get_ticket_contact(pg_temp.tid('t1')), null, 'the former helper loses his rights (E6)');
select pg_temp.as_owner();
select is((select count(*)::int from public.audit_logs where action = 'helper_cancelled' and entity_id = pg_temp.tid('t1')::text), 1,
  'ending the help is logged');

select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000512');
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select public.respond_helper(pg_temp.req('t1'), true);
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select lives_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'closed') $$, 'only the primary closes (E5)');
select pg_temp.as_owner();
select is((select status::text || '|' || closed_by::text from public.tickets where id = pg_temp.tid('t1')),
  'closed|00000000-0000-0000-0000-000000000511', 'closed by the primary engineer');
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select is((select count(*)::int from public.tickets where id = pg_temp.tid('t1')), 1, 'the helper keeps reading the closed ticket');
select pg_temp.act_as('00000000-0000-0000-0000-000000000513');
select is((select count(*)::int from public.tickets where id = pg_temp.tid('t1')), 0,
  'the cancelled helper does not see it once closed');

-- ---------------------------------------------------------------------------
-- E7: the engineer cannot move an accepted escalation; the admin can, keeping the stage
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select public.claim_escalation(pg_temp.tid('t2'));
select public.advance_ticket(pg_temp.tid('t2'), 'eng_on_the_way');
select throws_ok($$ select public.admin_assign_engineer(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000513', 'سبب') $$,
  'P0001', 'not_authorized', 'an engineer cannot move an accepted escalation (E7)');
select throws_ok($$ select public.assign_ticket(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000532', 'سبب') $$,
  'P0001', 'ticket_escalated', 'nor give it back to a technician');
select pg_temp.act_as('00000000-0000-0000-0000-000000000501');
select throws_ok($$ select public.admin_assign_engineer(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000513') $$,
  'P0001', 'invalid_reason', 'moving it needs a reason');
select throws_ok($$ select public.admin_assign_engineer(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000531', 'سبب') $$,
  'P0001', 'invalid_engineer', 'only to an active engineer');
select lives_ok($$ select public.admin_assign_engineer(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000513', 'المهندس في إجازة') $$,
  'the admin moves it (§12.6)');
select pg_temp.as_owner();
select is((select status::text || '|' || primary_engineer_id::text from public.tickets where id = pg_temp.tid('t2')),
  'eng_on_the_way|00000000-0000-0000-0000-000000000513', 'the stage stays the same (E7)');
select is((select count(*)::int from public.status_history where ticket_id = pg_temp.tid('t2')), 8, 'the history is kept');
select is((select string_agg(method::text || ':' || (ended_at is not null)::text, ',' order by assigned_at)
  from public.assignments where ticket_id = pg_temp.tid('t2') and assignee_role = 'engineer'),
  'escalation_claim:true,escalation_manual:false', 'the change of engineer is recorded');
select pg_temp.act_as('00000000-0000-0000-0000-000000000512');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t2'), 'eng_started') $$, 'P0001', 'not_found',
  'the former engineer can no longer move it');

-- ---------------------------------------------------------------------------
-- E3: the alert after 10 working minutes, once; no automatic engineer; manual assignment
-- ---------------------------------------------------------------------------
select pg_temp.as_owner();
update public.escalations set created_at = pg_temp.at('2031-01-06 14:55') where ticket_id = pg_temp.tid('t3');
select public.run_escalation_alerts(pg_temp.at('2031-01-06 16:00'));
select is((select alert_sent_at from public.escalations where ticket_id = pg_temp.tid('t3')), null,
  'after hours the clock stops: 5 working minutes, no alert (IMP-03)');
select public.run_escalation_alerts(pg_temp.at('2031-01-07 09:05'));
select is((select alert_sent_at from public.escalations where ticket_id = pg_temp.tid('t3')), pg_temp.at('2031-01-07 09:05'),
  'the admin is alerted after 10 working minutes (E3)');
select public.run_escalation_alerts(pg_temp.at('2031-01-07 10:00'));
select is((select count(*)::int from public.audit_logs where action = 'escalation_alert' and entity_id = pg_temp.tid('t3')::text), 1,
  'the alert is sent once');
select is(pg_temp.status('t3'), 'escalated', 'no engineer is assigned automatically (E3)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000501');
select lives_ok($$ select public.admin_assign_engineer(pg_temp.tid('t3'), '00000000-0000-0000-0000-000000000512') $$,
  'the admin assigns the waiting escalation by hand');
select pg_temp.as_owner();
select is((select e.status::text || '|' || t.status::text || '|' || t.primary_engineer_id::text
  from public.escalations e join public.tickets t on t.id = e.ticket_id where e.ticket_id = pg_temp.tid('t3')),
  'manually_assigned|eng_assigned|00000000-0000-0000-0000-000000000512', 'it is the engineer''s now');
select pg_temp.act_as('00000000-0000-0000-0000-000000000511');
select throws_ok($$ select public.claim_escalation(pg_temp.tid('t3')) $$, 'P0001', 'escalation_taken', 'and can no longer be claimed');

-- ---------------------------------------------------------------------------
-- E8: the reporter sees "started" and nothing of the escalation
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000541');
select is(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 't2')) ->> 'status', 'started',
  'the reporter sees "started" during the escalation (E8)');
select is((select count(*)::int from jsonb_array_elements(public.get_my_ticket((select res ->> 'ticket_number' from results where name = 't2')) -> 'timeline') e
  where e ->> 'status' in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started')), 0, 'no escalation step in the timeline (E8)');
select is((select count(*)::int from public.escalations), 0, 'nor any escalation row (E8)');
select is((select count(*)::int from public.engineer_support_requests), 0, 'nor helper requests');

-- ---------------------------------------------------------------------------
-- Reopening an escalated ticket goes back to the same technician (IMP-02)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000501');
select lives_ok($$ select public.reopen_ticket(pg_temp.tid('t1'), 'رجع العطل') $$, 'the admin reopens the escalated ticket');
select pg_temp.as_owner();
select is((select status::text || '|' || assigned_technician_id::text || '|' || coalesce(primary_engineer_id::text, '-') from public.tickets where id = pg_temp.tid('t1')),
  'assigned|00000000-0000-0000-0000-000000000531|-', 'back to the technician, without an engineer');
select is((select count(*)::int from public.engineer_support_requests where ticket_id = pg_temp.tid('t1') and status = 'accepted'), 0,
  'the helper''s part ends');

select * from finish();
rollback;
