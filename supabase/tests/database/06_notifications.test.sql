-- Phase 6 database tests: notifications (TESTING_PLAN N1, N2, N5; N4 is covered by the RLS
-- tests of phases 3–5). Who receives each event, mandatory vs optional, read-and-delete, push.
begin;
create extension if not exists pgtap with schema extensions;
select plan(70);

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
-- How many notifications of a type a user has (call as owner).
create function pg_temp.n(p_user text, p_type text) returns bigint language sql as $$
  select count(*) from public.notifications
  where user_id = ('00000000-0000-0000-0000-000000000' || p_user)::uuid and type_code = p_type
$$;
create function pg_temp.total(p_user text) returns bigint language sql as $$
  select count(*) from public.notifications where user_id = ('00000000-0000-0000-0000-000000000' || p_user)::uuid
$$;

update public.profiles set is_active = false;
insert into public.closures (name, start_date, end_date)
values ('اختبار إغلاق اليوم', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date);

insert into public.org_units (id, name, type) values ('00000000-0000-0000-0000-0000000006a1', 'كلية اختبار الإشعارات', 'college');
select pg_temp.make_user(('00000000-0000-0000-0000-000000000' || u)::uuid, 'n' || u || '@test.local')
from unnest(array['601', '602', '611', '612', '631', '632', '641', '642', '651']) u;
insert into public.profiles (id, full_name, username, email, role, org_unit_id, phone, is_active) values
  ('00000000-0000-0000-0000-000000000601', 'مشرف أول', 'n.admin1', 'n601@test.local', 'super_admin', null, null, true),
  ('00000000-0000-0000-0000-000000000602', 'مشرف ثان', 'n.admin2', 'n602@test.local', 'super_admin', null, null, true),
  ('00000000-0000-0000-0000-000000000611', 'مهندس أول', 'n.eng1', 'n611@test.local', 'engineer', null, null, true),
  ('00000000-0000-0000-0000-000000000612', 'مهندس ثان', 'n.eng2', 'n612@test.local', 'engineer', null, null, true),
  ('00000000-0000-0000-0000-000000000631', 'فني أول', 'n.tech1', 'n631@test.local', 'technician', null, null, true),
  ('00000000-0000-0000-0000-000000000632', 'فني ثان', 'n.tech2', 'n632@test.local', 'technician', null, null, true),
  ('00000000-0000-0000-0000-000000000641', 'مبلغ أول', 'n.rep1', 'n641@test.local', 'reporter', '00000000-0000-0000-0000-0000000006a1', '01011112222', true),
  ('00000000-0000-0000-0000-000000000642', 'مبلغ ثان', 'n.rep2', 'n642@test.local', 'reporter', '00000000-0000-0000-0000-0000000006a1', '01011113333', true),
  ('00000000-0000-0000-0000-000000000651', 'مشرف موقوف', 'n.admin3', 'n651@test.local', 'super_admin', null, null, false);

insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000006c1', 'NTF', 'اختبار مبنى الإشعارات', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000006d1', '00000000-0000-0000-0000-0000000006c1', 'اختبار دور الإشعارات');
insert into public.locations (floor_id, name, type)
select '00000000-0000-0000-0000-0000000006d1', 'اختبار قاعة ' || n, 'lab' from generate_series(1, 4) n;

-- ---------------------------------------------------------------------------
-- N1: a new ticket
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000641');
insert into results
select 't' || n, public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000006d1' and name = 'اختبار قاعة ' || n),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')])
from generate_series(1, 3) n;

select pg_temp.as_owner();
select is(pg_temp.n('641', 'rep_received'), 3::bigint, 'the reporter is told each ticket was received (OPN-05)');
select is(pg_temp.n('601', 'admin_new_ticket'), 3::bigint, 'every admin hears of a new ticket (§13.2)');
select is(pg_temp.n('602', 'admin_new_ticket'), 3::bigint, 'the second admin too');
select is(pg_temp.n('601', 'admin_queued'), 3::bigint, 'the admin hears the ticket waits in the queue (holiday today)');
select is(pg_temp.total('651'), 0::bigint, 'a disabled account gets nothing');
select is(pg_temp.total('631') + pg_temp.total('611') + pg_temp.total('642'), 0::bigint,
  'technicians, engineers and other reporters hear nothing of it');
select is((select link from public.notifications where user_id = '00000000-0000-0000-0000-000000000601' and ticket_id = pg_temp.tid('t1') limit 1),
  '/admin/tickets/' || (select ticket_number from public.tickets where id = pg_temp.tid('t1')),
  'the admin''s notification opens the ticket in the admin area');
select is((select link from public.notifications where user_id = '00000000-0000-0000-0000-000000000641' and ticket_id = pg_temp.tid('t1')),
  '/track?number=' || (select ticket_number from public.tickets where id = pg_temp.tid('t1')),
  'the reporter''s opens the tracking page');
select ok((select body from public.notifications where user_id = '00000000-0000-0000-0000-000000000601' and type_code = 'admin_new_ticket' limit 1)
  like '%اختبار مبنى الإشعارات%', 'the body names the place');

-- ---------------------------------------------------------------------------
-- Assignment, the reporter's optional steps, preferences (N2)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.assign_ticket(pg_temp.tid('t' || n), '00000000-0000-0000-0000-000000000631') from generate_series(1, 3) n;
select pg_temp.as_owner();
select is(pg_temp.n('631', 'tech_new_assignment'), 3::bigint, 'the technician hears of each ticket given to him (§13.4)');
select is(pg_temp.n('641', 'rep_status'), 3::bigint, 'the reporter is told a technician took it (optional, on by default)');
select is(pg_temp.total('601') - pg_temp.n('601', 'admin_new_ticket') - pg_temp.n('601', 'admin_queued'), 0::bigint,
  'whoever acts is not told of their own action');
-- Each notification links to its own ticket (compared row by row, so the order does not matter).
select is((select count(*) from public.notifications n join public.tickets t on t.id = n.ticket_id
           where n.user_id = '00000000-0000-0000-0000-000000000631'
             and n.link is distinct from '/technician/tickets/' || t.ticket_number), 0::bigint,
  'the technician''s opens the ticket in his area');

select pg_temp.act_as('00000000-0000-0000-0000-000000000641');
select is((select count(*) from public.my_notification_settings()), 4::bigint, 'the reporter sees his four types');
select is((select count(*) from public.my_notification_settings() where mandatory), 3::bigint,
  'received, closed and cancelled are mandatory for him (OPN-05)');
select lives_ok($$ select public.set_notification_preference('rep_status', false) $$, 'he may turn status updates off');
select is((select enabled from public.my_notification_settings() where code = 'rep_status'), false, 'and it shows off');
select throws_ok($$ select public.set_notification_preference('rep_received', false) $$, 'P0001', 'mandatory_notification',
  'a mandatory one cannot be turned off (N2)');
select throws_ok($$ select public.set_notification_preference('admin_new_ticket', false) $$, 'P0001', 'not_found',
  'nor another role''s type');

select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select public.advance_ticket(pg_temp.tid('t' || n), 'accepted') from generate_series(1, 3) n;
select pg_temp.as_owner();
select is(pg_temp.n('641', 'rep_status'), 3::bigint, 'with it off, "accepted" sends him nothing (N2)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select is((select count(*) from public.my_notification_settings()), 4::bigint, 'the technician sees his four types');
select is((select string_agg(code, ',' order by code) from public.my_notification_settings() where mandatory),
  'tech_new_assignment,tech_ticket_cancelled,tech_transfer_response', 'what needs his action is mandatory (IMP-04)');

-- ---------------------------------------------------------------------------
-- Reporter changes reach the technician only (OPN-17)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000641');
select public.add_ticket_clarification(pg_temp.tid('t1'), 'الجهاز في آخر القاعة');
select public.update_ticket_description(pg_temp.tid('t2'), 'الشاشة سوداء تمامًا بعد التشغيل');
select pg_temp.as_owner();
select is(pg_temp.n('631', 'tech_ticket_updates'), 2::bigint, 'the technician hears of the clarification and the new description');
select is((select count(*) from public.notifications where type_code = 'tech_ticket_updates' and user_id <> '00000000-0000-0000-0000-000000000631'
  and ticket_id in (pg_temp.tid('t1'), pg_temp.tid('t2'))),
  0::bigint, 'nobody else does');

-- ---------------------------------------------------------------------------
-- Transfer requests (§13.2, §13.4)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select public.request_transfer(pg_temp.tid('t3'), 'العطل يحتاج فني شبكات');
select pg_temp.as_owner();
select is(pg_temp.n('601', 'admin_transfer_request') + pg_temp.n('602', 'admin_transfer_request'), 2::bigint,
  'both admins hear of the transfer request');
select pg_temp.act_as('00000000-0000-0000-0000-000000000602');
select public.decide_transfer((select id from public.transfer_requests where ticket_id = pg_temp.tid('t3')), false, null, 'أكمل العمل عليه');
select pg_temp.as_owner();
select is(pg_temp.n('631', 'tech_transfer_response'), 1::bigint, 'the technician hears the answer');
select ok((select body from public.notifications where type_code = 'tech_transfer_response') like '%أكمل العمل عليه%',
  'with the admin''s reason');
select is((select title from public.notifications where type_code = 'tech_transfer_response'), 'رُفض طلب نقل البلاغ', 'and that it was refused');

select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select public.request_transfer(pg_temp.tid('t3'), 'مرة أخرى: يحتاج فني شبكات');
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.decide_transfer((select id from public.transfer_requests where ticket_id = pg_temp.tid('t3') and status = 'pending'),
  true, '00000000-0000-0000-0000-000000000632', 'فني الشبكات');
select pg_temp.as_owner();
select is(pg_temp.n('632', 'tech_new_assignment'), 1::bigint, 'an approved transfer: the new technician gets the ticket');
select is(pg_temp.n('631', 'tech_transfer_response'), 2::bigint, 'and the first one hears it was approved');

-- ---------------------------------------------------------------------------
-- Escalation and the helper engineer (§13.2, §13.3)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select public.advance_ticket(pg_temp.tid('t' || n), 'on_the_way') from generate_series(1, 2) n;
select public.advance_ticket(pg_temp.tid('t' || n), 'started') from generate_series(1, 2) n;
select pg_temp.as_owner();
select is(pg_temp.n('641', 'rep_status'), 3::bigint, 'still nothing for the reporter who turned updates off');
select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select public.escalate_ticket(pg_temp.tid('t' || n), 'السبورة لا تستجيب', 'أعدت التشغيل', 'لا تغيير') from generate_series(1, 2) n;
select pg_temp.as_owner();
select is(pg_temp.n('601', 'admin_new_escalation'), 2::bigint, 'the admin hears of each escalation');
select is(pg_temp.n('611', 'eng_new_escalation') + pg_temp.n('612', 'eng_new_escalation'), 4::bigint,
  'every engineer hears of the new escalation in the shared queue');
select is((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000641'
           and title like '%صع%'), 0::bigint, 'the reporter is never told about escalation');

update public.escalations set created_at = pg_temp.at('2031-01-06 10:00') where ticket_id = pg_temp.tid('t2');
select public.run_escalation_alerts(pg_temp.at('2031-01-06 10:15'));
select public.run_escalation_alerts(pg_temp.at('2031-01-06 10:30'));
select is((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000601'
  and type_code = 'admin_escalation_alert' and ticket_id = pg_temp.tid('t2')), 1::bigint, 'the late escalation alerts the admin, once');

select pg_temp.act_as('00000000-0000-0000-0000-000000000611');
select public.claim_escalation(pg_temp.tid('t1'));
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.admin_assign_engineer(pg_temp.tid('t2'), '00000000-0000-0000-0000-000000000612', null);
select pg_temp.as_owner();
select is(pg_temp.n('611', 'eng_assigned'), 0::bigint, 'claiming it yourself sends you nothing');
select is(pg_temp.n('612', 'eng_assigned'), 1::bigint, 'an engineer the admin chose hears of it');
select is((select link from public.notifications where type_code = 'eng_assigned'),
  '/engineer/tickets/' || (select ticket_number from public.tickets where id = pg_temp.tid('t2')),
  'opening the ticket in the engineer area');

select pg_temp.act_as('00000000-0000-0000-0000-000000000611');
select public.advance_ticket(pg_temp.tid('t1'), 'eng_on_the_way');
select public.advance_ticket(pg_temp.tid('t1'), 'eng_started');
select public.request_helper(pg_temp.tid('t1'), '00000000-0000-0000-0000-000000000612');
select pg_temp.as_owner();
select is(pg_temp.n('612', 'eng_support_request'), 1::bigint, 'the helper hears of the request (§13.3)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000612');
select public.respond_helper((select id from public.engineer_support_requests where ticket_id = pg_temp.tid('t1')), true);
select pg_temp.as_owner();
select is(pg_temp.n('611', 'eng_ticket_updates'), 1::bigint, 'the primary hears it was accepted');
select pg_temp.act_as('00000000-0000-0000-0000-000000000611');
select public.set_notification_preference('eng_ticket_updates', false);
select throws_ok($$ select public.set_notification_preference('eng_support_request', false) $$, 'P0001', 'mandatory_notification',
  'a help request cannot be turned off (IMP-04)');
select public.cancel_helper((select id from public.engineer_support_requests where ticket_id = pg_temp.tid('t1')), 'انتهت الحاجة');
select pg_temp.as_owner();
select is(pg_temp.n('612', 'eng_ticket_updates'), 1::bigint, 'the helper hears his part ended');
select ok((select body from public.notifications where user_id = '00000000-0000-0000-0000-000000000612' and type_code = 'eng_ticket_updates')
  like '%انتهت الحاجة%', 'with the reason');

-- ---------------------------------------------------------------------------
-- Closing and cancelling
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000611');
select public.advance_ticket(pg_temp.tid('t1'), 'closed');
select pg_temp.as_owner();
select is(pg_temp.n('641', 'rep_closed'), 1::bigint, 'the reporter is told it was solved, even with updates off (mandatory)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000642');
insert into results select 't4', public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000006d1' and name = 'اختبار قاعة 4'),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')]);
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.assign_ticket(pg_temp.tid('t4'), '00000000-0000-0000-0000-000000000632');
select public.cancel_ticket(pg_temp.tid('t4'), 'بلاغ مكرر');
select pg_temp.as_owner();
select is(pg_temp.n('632', 'tech_ticket_cancelled'), 1::bigint, 'the technician hears his ticket was cancelled');
select ok((select body from public.notifications where type_code = 'tech_ticket_cancelled') like '%بلاغ مكرر%', 'with the reason');
select is(pg_temp.n('642', 'rep_cancelled'), 1::bigint, 'and the reporter that it was cancelled');

-- ---------------------------------------------------------------------------
-- The 10-minute response alert and a ticket with no technician
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000642');
insert into results select 't5', public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000006d1' and name = 'اختبار قاعة 4'),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')]);
select pg_temp.as_owner();
select public.auto_assign_ticket(pg_temp.tid('t5'), pg_temp.at('2031-01-06 10:00'));
select is(pg_temp.n('601', 'admin_unassigned'), 1::bigint, 'in working time with nobody available, the admin hears it waits for him');
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.assign_ticket(pg_temp.tid('t5'), '00000000-0000-0000-0000-000000000632');
select pg_temp.as_owner();
update public.tickets set assigned_at = pg_temp.at('2031-01-06 10:00') where id = pg_temp.tid('t5');
select public.run_response_alerts(pg_temp.at('2031-01-06 10:12'));
select public.run_response_alerts(pg_temp.at('2031-01-06 10:20'));
select is((select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000602'
  and type_code = 'admin_response_alert' and ticket_id = pg_temp.tid('t5')), 1::bigint, 'after 10 minutes the admin is alerted, once (§11.5)');

-- ---------------------------------------------------------------------------
-- Privacy, reading, deleting (N5)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000642');
select is((select count(*) from public.notifications), pg_temp.total('642'), 'a user sees only his own notifications');
select ok((select count(*) from public.notifications) > 0, 'and he does see them');
select is(public.mark_notifications_read(array[(select id from public.notifications where user_id = '00000000-0000-0000-0000-000000000641' limit 1)]),
  0, 'he cannot mark someone else''s as read');
select ok(public.mark_notifications_read() > 0, 'he can mark all of his as read');
select is((select count(*) from public.notifications where not is_read), 0::bigint, 'and they are read');
select throws_ok($$ insert into public.notifications (user_id, type_code, title) values (auth.uid(), 'rep_status', 'مزيف') $$,
  '42501', null, 'nobody writes notifications directly');

select pg_temp.as_owner();
update public.notifications set read_at = now() - interval '31 days' where user_id = '00000000-0000-0000-0000-000000000642';
update public.notifications set created_at = now() - interval '90 days' where user_id = '00000000-0000-0000-0000-000000000641';
select public.cleanup_notifications();
select is(pg_temp.total('642'), 0::bigint, 'read notifications older than 30 days are deleted (§13.6)');
select ok(pg_temp.total('641') > 0, 'unread ones stay, however old');
select ok(exists (select 1 from cron.job where jobname = 'cleanup-notifications'), 'the cleanup runs every day');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications'),
  'new notifications reach the open browser at once (Realtime)');

-- ---------------------------------------------------------------------------
-- Push subscriptions and the outbox
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000632');
select throws_ok($$ select public.save_push_subscription('http://evil.test/x', repeat('k', 60), repeat('a', 16)) $$, 'P0001',
  'invalid_subscription', 'a push address must be https');
select lives_ok($$ select public.save_push_subscription('https://push.test/dev-1', repeat('k', 60), repeat('a', 16), 'Test browser') $$,
  'a technician subscribes his browser');
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select public.assign_ticket(pg_temp.tid('t5'), '00000000-0000-0000-0000-000000000631', 'إعادة توزيع للاختبار');
select pg_temp.as_owner();
select is((select count(*) from public.push_outbox o join public.notifications nn on nn.id = o.notification_id
           where nn.user_id = '00000000-0000-0000-0000-000000000632'), 1::bigint,
  'his next notification (the ticket moved away) is queued for push');
select is((select count(*) from public.push_outbox o join public.notifications nn on nn.id = o.notification_id
           where nn.user_id = '00000000-0000-0000-0000-000000000631'), 0::bigint, 'nothing is queued for a user with no device');
select pg_temp.act_as('00000000-0000-0000-0000-000000000632');
select throws_ok($$ select count(*) from public.push_outbox $$, '42501', null, 'users cannot read the push queue');
select pg_temp.act_as('00000000-0000-0000-0000-000000000631');
select lives_ok($$ select public.save_push_subscription('https://push.test/dev-1', repeat('k', 60), repeat('a', 16)) $$,
  'the same browser signed in by another user moves to him');
select pg_temp.as_owner();
select is((select user_id from public.push_subscriptions where endpoint = 'https://push.test/dev-1'),
  '00000000-0000-0000-0000-000000000631'::uuid, 'one browser, one owner: the last one signed in');

-- ---------------------------------------------------------------------------
-- The Super Admin dashboard (§15.1)
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000611');
select throws_ok($$ select public.admin_dashboard(30) $$, 'P0001', 'not_authorized', 'only the Super Admin opens the dashboard figures');
-- The fault comes back in the room whose ticket was closed.
select pg_temp.act_as('00000000-0000-0000-0000-000000000641');
insert into results select 't6', public.create_ticket(
  (select id from public.locations where floor_id = '00000000-0000-0000-0000-0000000006d1' and name = 'اختبار قاعة 1'),
  array[(select id from public.issue_categories where name = 'جهاز الكمبيوتر')]);
select pg_temp.act_as('00000000-0000-0000-0000-000000000601');
select is((public.admin_dashboard(30) -> 'counts' ->> 'total')::int, (select count(*)::int from public.tickets), 'the total counts every ticket');
select is(jsonb_array_length(public.admin_dashboard(7) -> 'by_day'), 7, 'one bar per day of the period');
select ok(exists (select 1 from jsonb_array_elements(public.admin_dashboard(30) -> 'recurring') r
                  where r ->> 'place' like 'اختبار مبنى الإشعارات%قاعة 1' and (r ->> 'count')::int >= 2),
  'the same fault in the same place twice shows as recurring');

select * from finish();
rollback;
