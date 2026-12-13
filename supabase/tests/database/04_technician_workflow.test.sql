-- Phase 4 database tests: Round Robin, schedule, technician steps, transfer, response alert,
-- reassignment, reopening (TESTING_PLAN D1–D7, T11–T12). D8 is in scripts/db-concurrency-test.sh.
-- Times are injected (Monday 2031-01-06, Cairo) so the results never depend on when tests run.
begin;
create extension if not exists pgtap with schema extensions;
select plan(88);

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
-- Cairo wall-clock time on a fixed date.
create function pg_temp.at(p text) returns timestamptz language sql as $$ select (p || ' Africa/Cairo')::timestamptz $$;

create temp table results (name text primary key, res jsonb);
grant all on results to authenticated;
create function pg_temp.tid(p_name text) returns uuid language sql as $$
  select (res ->> 'ticket_id')::uuid from results where name = p_name
$$;
create function pg_temp.cat() returns uuid language sql as $$
  select id from public.issue_categories where name = 'جهاز الكمبيوتر'
$$;
create function pg_temp.tech_of(p_name text) returns uuid language sql as $$
  select assigned_technician_id from public.tickets where id = pg_temp.tid(p_name)
$$;

-- Independent of data already in the database.
update public.profiles set is_active = false;
update public.round_robin_state set last_technician_id = null;
-- New tickets created today wait in the queue (closure), so creation never depends on the clock.
insert into public.closures (name, start_date, end_date)
values ('اختبار إغلاق اليوم', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date);

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000004a1', 'كلية اختبار التوزيع', 'college');
select pg_temp.make_user('00000000-0000-0000-0000-000000000401', 'w-admin@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000402', 'w-eng@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000431', 'w-t1@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000432', 'w-t2@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000433', 'w-t3@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000441', 'w-rep@test.local');
insert into public.profiles (id, full_name, username, email, role, org_unit_id, phone) values
  ('00000000-0000-0000-0000-000000000401', 'مشرف التوزيع', 'w.admin', 'w-admin@test.local', 'super_admin', null, null),
  ('00000000-0000-0000-0000-000000000402', 'مهندس التوزيع', 'w.eng', 'w-eng@test.local', 'engineer', null, null),
  ('00000000-0000-0000-0000-000000000431', 'فني أول', 'w.t1', 'w-t1@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000432', 'فني ثان', 'w.t2', 'w-t2@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000433', 'فني ثالث', 'w.t3', 'w-t3@test.local', 'technician', null, null),
  ('00000000-0000-0000-0000-000000000441', 'مبلغ التوزيع', 'w.rep', 'w-rep@test.local', 'reporter', '00000000-0000-0000-0000-0000000004a1', '01012345678');
-- Technicians 1 and 2 are signed in; technician 3 is not (ARCH-1).
insert into auth.sessions (id, user_id) values
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000431'),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000432');

insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000004c1', 'WFL', 'اختبار مبنى التوزيع', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000004d1', '00000000-0000-0000-0000-0000000004c1', 'اختبار دور التوزيع');
insert into public.locations (floor_id, name, type)
select '00000000-0000-0000-0000-0000000004d1', 'اختبار قاعة ' || n, 'lecture_hall' from generate_series(1, 8) n;
create function pg_temp.loc(n integer) returns uuid language sql as $$
  select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000004d1' and name = 'اختبار قاعة ' || n
$$;

select pg_temp.act_as('00000000-0000-0000-0000-000000000441');
insert into results select 't' || n, public.create_ticket(pg_temp.loc(n), array[pg_temp.cat()]) from generate_series(1, 6) n;

-- ---------------------------------------------------------------------------
-- Working schedule (Planning §11.3, OPN-18)
-- ---------------------------------------------------------------------------
select pg_temp.as_owner();
select is((select status::text || '|' || queued_reason::text || '|' || coalesce(assigned_technician_id::text, '-') from public.tickets where id = pg_temp.tid('t1')),
  'new|closure|-', 'a ticket created during a closure waits in the queue with the reason (D2)');
select is(public.is_working_time(pg_temp.at('2031-01-06 10:00')), true, 'Monday 10:00 is working time');
select is(public.is_working_time(pg_temp.at('2031-01-06 08:59')), false, 'before 9:00 is not');
select is(public.is_working_time(pg_temp.at('2031-01-06 15:00')), false, '15:00 is the end of the day');
select is(public.is_working_time(pg_temp.at('2031-01-10 10:00')), false, 'Friday is off');
select is(public.is_working_time(pg_temp.at('2031-01-11 10:00')), true, 'Saturday is a working day');

select pg_temp.act_as('00000000-0000-0000-0000-000000000441');
select throws_ok($$ select public.admin_add_closure('إجازة', '2031-02-01', '2031-02-02') $$,
  'P0001', 'not_authorized', 'only the admin manages holidays');
select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select lives_ok($$ select public.admin_add_closure('اختبار إجازة', '2031-01-13', '2031-01-14') $$, 'the admin adds a holiday');
select lives_ok($$ select public.admin_add_period('اختبار رمضان', '2031-01-20', '2031-01-24', '10:00', '14:00') $$,
  'the admin adds an exceptional period');
select throws_ok($$ select public.admin_add_period('متداخلة', '2031-01-24', '2031-01-30', '10:00', '13:00') $$,
  'P0001', 'period_overlap', 'periods cannot overlap');
select throws_ok($$ select public.admin_add_period('مقلوبة', '2031-03-01', '2031-03-02', '14:00', '10:00') $$,
  'P0001', 'invalid_period', 'the end must come after the start');

select pg_temp.as_owner();
select is(public.is_working_time(pg_temp.at('2031-01-13 10:00')), false, 'no working time during a holiday');
select is(public.off_hours_reason(pg_temp.at('2031-01-13 10:00'))::text, 'closure', 'the queue reason is the closure');
select is(public.is_working_time(pg_temp.at('2031-01-20 09:30')), false, 'the special period starts at 10:00 (D3)');
select is(public.is_working_time(pg_temp.at('2031-01-20 13:30')), true, 'and is working until 14:00');
select is(public.is_working_time(pg_temp.at('2031-01-20 14:00')), false, 'and stops at 14:00');
select is(public.working_minutes(pg_temp.at('2031-01-06 14:55'), pg_temp.at('2031-01-07 09:05')), 10::numeric,
  'working minutes skip the night (ARCH-6)');
select is(public.working_minutes(pg_temp.at('2031-01-09 14:58'), pg_temp.at('2031-01-11 09:03')), 5::numeric,
  'and skip Friday');

-- ---------------------------------------------------------------------------
-- Round Robin (D1, D2, D4)
-- ---------------------------------------------------------------------------
select is(public.auto_assign_ticket(pg_temp.tid('t1'), pg_temp.at('2031-01-06 10:00')),
  '00000000-0000-0000-0000-000000000431'::uuid, 'the first available technician gets the first ticket');
select is(public.auto_assign_ticket(pg_temp.tid('t2'), pg_temp.at('2031-01-06 10:01')),
  '00000000-0000-0000-0000-000000000432'::uuid, 'the next one gets the next ticket');
select is(public.auto_assign_ticket(pg_temp.tid('t3'), pg_temp.at('2031-01-06 10:02')),
  '00000000-0000-0000-0000-000000000431'::uuid, 'the turn wraps around, skipping the technician who is not signed in');
select is((select status::text || '|' || coalesce(queued_reason::text, '-') from public.tickets where id = pg_temp.tid('t1')),
  'assigned|-', 'the assigned ticket leaves the queue');
select is((select actor_id from public.status_history where ticket_id = pg_temp.tid('t1') and to_status = 'assigned'), null,
  'Round Robin acts as the system, not as a person');
select is((select method::text from public.assignments where ticket_id = pg_temp.tid('t1')), 'round_robin', 'the assignment is recorded');

select is(public.auto_assign_ticket(pg_temp.tid('t4'), pg_temp.at('2031-01-06 16:00')), null, 'nothing is assigned after hours');
select is((select queued_reason::text from public.tickets where id = pg_temp.tid('t4')), 'outside_hours', 'the reason is "outside hours"');
delete from auth.sessions where user_id in ('00000000-0000-0000-0000-000000000431', '00000000-0000-0000-0000-000000000432');
select is(public.auto_assign_ticket(pg_temp.tid('t5'), pg_temp.at('2031-01-06 11:00')), null, 'nothing is assigned when nobody is signed in');
select is((select queued_reason::text from public.tickets where id = pg_temp.tid('t5')), 'no_technician', 'the reason is "no technician"');
insert into auth.sessions (id, user_id) values
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000431'),
  (gen_random_uuid(), '00000000-0000-0000-0000-000000000432');
select is((select count(*)::int from public.tickets where id in (pg_temp.tid('t4'), pg_temp.tid('t5')) and assigned_technician_id is null), 2,
  'queued tickets stay queued when technicians come back (D4)');

-- ---------------------------------------------------------------------------
-- Technician steps (T11, D7)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000432');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'accepted') $$,
  'P0001', 'not_found', 'another technician cannot move the ticket');
select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'on_the_way') $$,
  'P0001', 'invalid_transition', 'the technician cannot skip "accepted"');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'new') $$,
  'P0001', 'invalid_transition', 'there is no way to reject or send the ticket back (D7)');
select lives_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'accepted');
                   select public.advance_ticket(pg_temp.tid('t1'), 'on_the_way');
                   select public.advance_ticket(pg_temp.tid('t1'), 'started') $$, 'accept, on the way, start');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'escalated') $$,
  'P0001', 'invalid_transition', 'escalation is not a technician step in this phase');
select lives_ok($$ select public.add_internal_note(pg_temp.tid('t1'), 'تم تغيير كابل الشبكة') $$, 'the technician writes an internal note');
select lives_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'closed') $$, 'the technician closes the ticket');
select throws_ok($$ select public.add_internal_note(pg_temp.tid('t1'), 'بعد الإغلاق') $$,
  'P0001', 'ticket_locked', 'a closed ticket is read-only for the technician (T12)');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t1'), 'closed') $$,
  'P0001', 'ticket_locked', 'a closed ticket cannot move');

select pg_temp.as_owner();
select is((select accepted_at is not null and on_the_way_at is not null and started_at is not null and closed_by = '00000000-0000-0000-0000-000000000431'
  from public.tickets where id = pg_temp.tid('t1')), true, 'every step keeps its time, and who closed it');
select is((select array_agg(to_status::text order by id) from public.status_history where ticket_id = pg_temp.tid('t1')),
  array['new', 'assigned', 'accepted', 'on_the_way', 'started', 'closed'], 'the history has the six steps in order');

-- ---------------------------------------------------------------------------
-- Response alert (D5, D6)
-- ---------------------------------------------------------------------------
update public.tickets set assigned_at = pg_temp.at('2031-01-06 14:55') where id = pg_temp.tid('t2');
select public.run_response_alerts(pg_temp.at('2031-01-06 15:30'));
select is((select response_alert_sent_at from public.tickets where id = pg_temp.tid('t2')), null,
  'after hours the clock stops: 5 working minutes, no alert');
select public.run_response_alerts(pg_temp.at('2031-01-07 09:05'));
select is((select response_alert_sent_at from public.tickets where id = pg_temp.tid('t2')), pg_temp.at('2031-01-07 09:05'),
  'the alert comes after 10 working minutes (D5)');
select is(public.run_response_alerts(pg_temp.at('2031-01-07 10:00')) >= 0
  and (select response_alert_sent_at from public.tickets where id = pg_temp.tid('t2')) = pg_temp.at('2031-01-07 09:05'), true,
  'the alert is sent once');
select is((select count(*)::int from public.audit_logs where action = 'response_alert' and entity_id = pg_temp.tid('t2')::text), 1,
  'the alert is logged once');

update public.tickets set assigned_at = pg_temp.at('2031-01-06 10:02') where id = pg_temp.tid('t3');
select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select lives_ok($$ select public.request_transfer(pg_temp.tid('t3'), 'لست في المبنى اليوم') $$, 'the technician asks for a transfer');
select throws_ok($$ select public.request_transfer(pg_temp.tid('t3'), 'مرة ثانية') $$,
  'P0001', 'transfer_pending', 'one pending request per ticket');
select pg_temp.as_owner();
select is((select assigned_at from public.tickets where id = pg_temp.tid('t3')), pg_temp.at('2031-01-06 10:02'),
  'a transfer request does not reset the clock (D6)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select throws_ok($$ select public.decide_transfer((select id from public.transfer_requests where ticket_id = pg_temp.tid('t3')), false, null, '') $$,
  'P0001', 'invalid_reason', 'rejecting needs a reason');
select throws_ok($$ select public.decide_transfer((select id from public.transfer_requests where ticket_id = pg_temp.tid('t3')), true,
  '00000000-0000-0000-0000-000000000431', null) $$, 'P0001', 'invalid_technician', 'the new technician must be someone else');
select lives_ok($$ select public.decide_transfer((select id from public.transfer_requests where ticket_id = pg_temp.tid('t3')), true,
  '00000000-0000-0000-0000-000000000432', 'موافق') $$, 'the admin approves and picks the new technician');
select pg_temp.as_owner();
select is((select assigned_technician_id::text || '|' || (assigned_at <> pg_temp.at('2031-01-06 10:02'))::text from public.tickets where id = pg_temp.tid('t3')),
  '00000000-0000-0000-0000-000000000432|true', 'the approved transfer starts a new clock for the new technician (D6)');
select is((select string_agg(method::text || ':' || (ended_at is not null)::text, ',' order by assigned_at) from public.assignments where ticket_id = pg_temp.tid('t3')),
  'round_robin:true,transfer:false', 'the old assignment ends and the transfer is recorded');
select is((select status::text from public.transfer_requests where ticket_id = pg_temp.tid('t3')), 'approved', 'the request is approved');

select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select is((select count(*)::int from public.tickets where id = pg_temp.tid('t3')), 1,
  'the first technician still reads the ticket in their history (ARCH-3)');
select throws_ok($$ select public.advance_ticket(pg_temp.tid('t3'), 'accepted') $$,
  'P0001', 'not_found', 'but cannot change it');

-- ---------------------------------------------------------------------------
-- Reassignment (Planning §11.6)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000432');
select lives_ok($$ select public.advance_ticket(pg_temp.tid('t2'), 'accepted');
                   select public.advance_ticket(pg_temp.tid('t2'), 'on_the_way');
                   select public.advance_ticket(pg_temp.tid('t2'), 'started') $$, 'technician 2 starts work');
select throws_ok($$ select public.assign_ticket(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000431', 'سبب') $$,
  'P0001', 'not_authorized', 'a technician cannot reassign');
select pg_temp.act_as('00000000-0000-0000-0000-000000000402');
select throws_ok($$ select public.assign_ticket(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000431') $$,
  'P0001', 'invalid_reason', 'reassigning needs a reason');
select lives_ok($$ select public.assign_ticket(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000431', 'الفني الثاني في مهمة أخرى') $$,
  'the engineer reassigns between technicians');
select throws_ok($$ select public.assign_ticket(pg_temp.tid('t4'), '00000000-0000-0000-0000-000000000431') $$,
  'P0001', 'not_authorized', 'the engineer cannot assign from the unassigned queue');
select pg_temp.as_owner();
select is((select status::text || '|' || assigned_technician_id::text || '|' || (started_at is not null)::text from public.tickets where id = pg_temp.tid('t2')),
  'assigned|00000000-0000-0000-0000-000000000431|true', 'the new technician starts from "assigned"');
select pg_temp.act_as('00000000-0000-0000-0000-000000000441');
select throws_ok($$ select public.cancel_ticket(pg_temp.tid('t2'), 'لم أعد أحتاجه') $$,
  'P0001', 'ticket_locked', 'once work started, the reporter cannot cancel even after a reassignment');

select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select throws_ok($$ select public.assign_ticket(pg_temp.tid('t4'), '00000000-0000-0000-0000-000000000441') $$,
  'P0001', 'invalid_technician', 'only an active technician can be assigned');
select lives_ok($$ select public.assign_ticket(pg_temp.tid('t4'), '00000000-0000-0000-0000-000000000433') $$,
  'the admin assigns a queued ticket by hand');
select pg_temp.as_owner();
select is((select method::text || '|' || assigned_by::text from public.assignments where ticket_id = pg_temp.tid('t4')),
  'manual|00000000-0000-0000-0000-000000000401', 'the manual assignment records the admin');

-- ---------------------------------------------------------------------------
-- Contact and notes (OPN-09, §14.4)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000433');
select is(public.get_ticket_contact(pg_temp.tid('t4')) ->> 'phone', '01012345678', 'the assigned technician sees the reporter phone');
select is(public.get_ticket_contact(pg_temp.tid('t2')), null, 'another technician does not');
select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select is(public.get_ticket_contact(pg_temp.tid('t1')), null, 'nor the technician once the ticket is closed');
select pg_temp.act_as('00000000-0000-0000-0000-000000000433');
select is((select count(*)::int from public.internal_notes where ticket_id = pg_temp.tid('t1')), 0, 'nor their internal notes');
select pg_temp.act_as('00000000-0000-0000-0000-000000000441');
select is((select count(*)::int from public.internal_notes), 0, 'the reporter never reads internal notes');
select throws_ok($$ select public.add_internal_note(pg_temp.tid('t4'), 'من المبلغ') $$,
  'P0001', 'not_found', 'the reporter cannot write internal notes');
select is((select count(*)::int from public.assignments), 0, 'the reporter cannot read assignments');

select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select is((select count(*)::int from public.list_technicians()), 3, 'the admin lists the technicians');
select is((select count(*)::int from public.list_technicians() where is_available), 0,
  'availability is checked at the real time, outside the injected schedule (today is a test closure)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select is((select count(*)::int from public.list_technicians()), 0, 'a technician cannot list technicians');

-- ---------------------------------------------------------------------------
-- Reopen (IMP-02)
-- ---------------------------------------------------------------------------
select throws_ok($$ select public.reopen_ticket(pg_temp.tid('t1'), 'لم يُحل') $$, 'P0001', 'not_authorized', 'only the admin reopens');
select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select throws_ok($$ select public.reopen_ticket(pg_temp.tid('t1'), '') $$, 'P0001', 'invalid_reason', 'reopening needs a reason');
select throws_ok($$ select public.reopen_ticket(pg_temp.tid('t3'), 'سبب') $$, 'P0001', 'invalid_transition', 'only a closed ticket is reopened');
select lives_ok($$ select public.reopen_ticket(pg_temp.tid('t1'), 'العطل رجع تاني') $$, 'the admin reopens a closed ticket');
select pg_temp.as_owner();
select is((select status::text || '|' || assigned_technician_id::text || '|' || reopened_count::text || '|' || (response_alert_sent_at is null)::text
  from public.tickets where id = pg_temp.tid('t1')),
  'assigned|00000000-0000-0000-0000-000000000431|1|true', 'it goes back to the same technician, steps from the start');
select is((select bool_and(is_open) from public.ticket_issue_items where ticket_id = pg_temp.tid('t1')), true, 'its issues are open again');
select is((select is_override::text || '|' || reason from public.status_history where ticket_id = pg_temp.tid('t1') order by id desc limit 1),
  'true|العطل رجع تاني', 'the reopening is in the history with its reason');

-- Closed, then a new ticket for the same issue: reopening the old one is refused.
select pg_temp.act_as('00000000-0000-0000-0000-000000000431');
select public.advance_ticket(pg_temp.tid('t1'), 'accepted');
select public.advance_ticket(pg_temp.tid('t1'), 'on_the_way');
select public.advance_ticket(pg_temp.tid('t1'), 'started');
select public.advance_ticket(pg_temp.tid('t1'), 'closed');
select pg_temp.act_as('00000000-0000-0000-0000-000000000441');
insert into results select 'again', public.create_ticket(pg_temp.loc(1), array[pg_temp.cat()]);
select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select throws_ok($$ select public.reopen_ticket(pg_temp.tid('t1'), 'العطل رجع') $$,
  'P0001', 'reopen_conflict', 'no reopening when a newer open ticket covers the same issue');

-- The technician left: the reopened ticket goes to the queue.
select pg_temp.as_owner();
update public.tickets set status = 'accepted' where id = pg_temp.tid('t3');
update public.tickets set status = 'on_the_way' where id = pg_temp.tid('t3');
update public.tickets set status = 'started' where id = pg_temp.tid('t3');
update public.tickets set status = 'closed' where id = pg_temp.tid('t3');
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-000000000432';
select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select lives_ok($$ select public.reopen_ticket(pg_temp.tid('t3'), 'لم يُحل') $$, 'reopen when the technician is no longer active');
select pg_temp.as_owner();
select is((select status::text || '|' || coalesce(assigned_technician_id::text, '-') || '|' || queued_reason::text from public.tickets where id = pg_temp.tid('t3')),
  'new|-|no_technician', 'it waits in the unassigned queue');

-- ---------------------------------------------------------------------------
-- Schedule clean-up
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000401');
select lives_ok($$ select public.admin_delete_schedule_item('period', (select id from public.schedule_periods where name = 'اختبار رمضان')) $$,
  'the admin deletes a period');
select throws_ok($$ select public.admin_delete_schedule_item('period', (select id from public.schedule_periods where name = 'اختبار رمضان')) $$,
  'P0001', 'not_found', 'deleting twice finds nothing');
select is((select count(*)::int from public.audit_logs where action in ('closure_added', 'schedule_period_added', 'period_deleted')
  and actor_id = '00000000-0000-0000-0000-000000000401'), 3, 'schedule changes are audited');

select * from finish();
rollback;
