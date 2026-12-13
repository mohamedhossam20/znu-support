-- Phase 6: notifications (Planning §13; ARCHITECTURE §8; OPN-05, OPN-17, IMP-04).
-- Business events write in-app notifications through triggers, so no workflow function needs to
-- know about them. Optional types respect each user's preference; mandatory ones cannot be
-- turned off. Notifications for users with a push subscription also go to push_outbox, which
-- the push worker sends (Web Push, VAPID). Read notifications are deleted after 30 days.

create table public.notification_types (
  code text primary key,
  name_ar text not null,
  roles public.app_role[] not null,
  is_mandatory_for public.app_role[] not null default '{}',
  sort_order integer not null default 0
);

insert into public.notification_types (code, name_ar, roles, is_mandatory_for, sort_order) values
  -- Super Admin (§13.2, IMP-04: all mandatory)
  ('admin_new_ticket', 'بلاغ جديد', '{super_admin}', '{super_admin}', 10),
  ('admin_new_escalation', 'تصعيد جديد', '{super_admin}', '{super_admin}', 11),
  ('admin_transfer_request', 'طلب نقل من فني', '{super_admin}', '{super_admin}', 12),
  ('admin_unassigned', 'بلاغ بلا فني متاح', '{super_admin}', '{super_admin}', 13),
  ('admin_queued', 'بلاغ في قائمة الانتظار (خارج الدوام أو إجازة)', '{super_admin}', '{super_admin}', 14),
  ('admin_response_alert', 'تنبيه الـ 10 دقائق: فني لم يتحرك', '{super_admin}', '{super_admin}', 15),
  ('admin_escalation_alert', 'تصعيد لم يقبله مهندس خلال 10 دقائق', '{super_admin}', '{super_admin}', 16),
  -- Engineer (§13.3)
  ('eng_new_escalation', 'تصعيد جديد في القائمة المشتركة', '{engineer}', '{engineer}', 20),
  ('eng_assigned', 'بلاغ أُسند إليك', '{engineer}', '{engineer}', 21),
  ('eng_support_request', 'طلب مساعدة من مهندس', '{engineer}', '{engineer}', 22),
  ('eng_ticket_updates', 'تحديثات بلاغاتك (رد المساعد، انتهاء المشاركة)', '{engineer}', '{}', 23),
  -- Technician (§13.4)
  ('tech_new_assignment', 'بلاغ جديد مسند إليك', '{technician}', '{technician}', 30),
  ('tech_ticket_cancelled', 'إلغاء بلاغ مسند إليك', '{technician}', '{technician}', 31),
  ('tech_transfer_response', 'الرد على طلب النقل', '{technician}', '{technician}', 32),
  ('tech_ticket_updates', 'تحديثات بلاغاتك (توضيح، تعديل الوصف، نقل لفني آخر)', '{technician}', '{}', 33),
  -- Reporter (§13.5, OPN-05)
  ('rep_received', 'استلام البلاغ', '{reporter}', '{reporter}', 40),
  ('rep_closed', 'حل المشكلة وإغلاق البلاغ', '{reporter}', '{reporter}', 41),
  ('rep_cancelled', 'إلغاء البلاغ', '{reporter}', '{reporter}', 42),
  ('rep_status', 'تحديثات حالة البلاغ', '{reporter}', '{}', 43);

create table public.notification_preferences (
  user_id uuid not null references public.profiles (id) on delete cascade,
  type_code text not null references public.notification_types (code),
  enabled boolean not null,
  primary key (user_id, type_code)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type_code text not null references public.notification_types (code),
  title text not null,
  body text,
  ticket_id uuid references public.tickets (id) on delete cascade,
  -- Where a click goes, chosen for the receiver's role (ticket page of their area).
  link text,
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
create index notifications_user_idx on public.notifications (user_id, is_read, created_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table public.push_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id) on delete cascade,
  attempts integer not null default 0,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index push_outbox_pending_idx on public.push_outbox (created_at) where sent_at is null;

alter table public.notification_types enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_outbox enable row level security;
revoke all on public.notification_types, public.notification_preferences, public.notifications,
  public.push_subscriptions, public.push_outbox from anon, authenticated;
grant select on public.notification_types, public.notification_preferences, public.notifications,
  public.push_subscriptions to authenticated;

create policy notification_types_read on public.notification_types for select to authenticated using (true);
create policy notification_preferences_read on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_subscriptions_read on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

-- The browser hears its own new notifications at once (Realtime applies the RLS above).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Writing notifications (internal)
-- ---------------------------------------------------------------------------
-- The ticket page of the receiver's area.
create function public.ticket_link(p_role public.app_role, p_ticket_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case p_role
    when 'super_admin' then '/admin/tickets/' || t.ticket_number
    when 'engineer' then '/engineer/tickets/' || t.ticket_number
    when 'technician' then '/technician/tickets/' || t.ticket_number
    else '/track?number=' || t.ticket_number
  end
  from public.tickets t where t.id = p_ticket_id
$$;

-- "ZNU-2026-000001 · building · location", for notification bodies.
create function public.ticket_place(p_ticket_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select t.ticket_number || ' · ' || t.building_name_snap || ' · ' || t.location_name_snap
  from public.tickets t where t.id = p_ticket_id
$$;

-- One notification for one user. Skipped when: the user is the one who acted (unless asked),
-- the account is off, the type is not for their role, or it is optional and they turned it off.
create function public.notify(
  p_user uuid, p_type text, p_title text, p_ticket_id uuid default null, p_body text default null, p_allow_self boolean default false
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.app_role;
  t public.notification_types;
begin
  if p_user is null or (p_user = auth.uid() and not p_allow_self) then
    return;
  end if;
  select role into v_role from public.profiles where id = p_user and is_active;
  select * into t from public.notification_types where code = p_type;
  if v_role is null or t.code is null or not (v_role = any (t.roles)) then
    return;
  end if;
  if not (v_role = any (t.is_mandatory_for))
     and exists (select 1 from public.notification_preferences np
                 where np.user_id = p_user and np.type_code = p_type and not np.enabled) then
    return;
  end if;
  insert into public.notifications (user_id, type_code, title, body, ticket_id, link)
  values (p_user, p_type, p_title, coalesce(p_body, case when p_ticket_id is not null then public.ticket_place(p_ticket_id) end),
          p_ticket_id, case when p_ticket_id is not null then public.ticket_link(v_role, p_ticket_id) end);
end $$;

create function public.notify_role(p_role public.app_role, p_type text, p_title text, p_ticket_id uuid default null) returns void
language sql security definer set search_path = ''
as $$
  select public.notify(p.id, p_type, p_title, p_ticket_id)
  from public.profiles p where p.role = p_role and p.is_active
$$;

-- ---------------------------------------------------------------------------
-- Events
-- ---------------------------------------------------------------------------
-- Status steps: new ticket, cancellation, closing, the reporter's public steps.
create function public.notify_on_status() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
begin
  select * into t from public.tickets where id = new.ticket_id;
  if new.from_status is null then
    perform public.notify_role('super_admin', 'admin_new_ticket', 'بلاغ جديد', t.id);
    perform public.notify(t.reporter_id, 'rep_received', 'تم استلام بلاغك ' || t.ticket_number, t.id, null, true);
    return null;
  end if;
  if new.to_status = 'cancelled' then
    perform public.notify(t.assigned_technician_id, 'tech_ticket_cancelled', 'أُلغي البلاغ المسند إليك', t.id,
      public.ticket_place(t.id) || ' — السبب: ' || coalesce(t.cancel_reason, ''));
    perform public.notify(t.reporter_id, 'rep_cancelled', 'تم إلغاء بلاغك ' || t.ticket_number, t.id);
  elsif new.to_status = 'closed' then
    perform public.notify(t.reporter_id, 'rep_closed', 'تم حل المشكلة وإغلاق بلاغك ' || t.ticket_number, t.id);
  elsif new.to_status in ('assigned', 'accepted', 'on_the_way', 'started')
        and new.from_status not in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started') then
    -- The reporter's words for the step (DESIGN.md §6); escalation steps are never sent.
    perform public.notify(t.reporter_id, 'rep_status',
      case new.to_status
        when 'assigned' then 'تم إسناد بلاغك لفني'
        when 'accepted' then 'تم قبول بلاغك'
        when 'on_the_way' then 'الفني في الطريق إليك'
        else 'بدأ العمل على بلاغك'
      end || ' — ' || t.ticket_number, t.id);
  end if;
  return null;
end $$;
create trigger status_history_notify after insert on public.status_history
  for each row execute function public.notify_on_status();

-- A ticket for a technician or an engineer; the technician who lost it hears about it.
create function public.notify_on_assignment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_previous uuid;
begin
  if new.assignee_role = 'technician' then
    perform public.notify(new.assignee_id, 'tech_new_assignment', 'بلاغ جديد مسند إليك', new.ticket_id);
    if new.method = 'reassignment' then
      select a.assignee_id into v_previous from public.assignments a
      where a.ticket_id = new.ticket_id and a.assignee_role = 'technician' and a.id <> new.id
      order by a.assigned_at desc limit 1;
      if v_previous is distinct from new.assignee_id then
        perform public.notify(v_previous, 'tech_ticket_updates', 'نُقل البلاغ لفني آخر', new.ticket_id);
      end if;
    end if;
  elsif new.assignee_role = 'engineer' and new.method = 'escalation_manual' then
    perform public.notify(new.assignee_id, 'eng_assigned', 'أسند إليك المشرف العام بلاغًا مُصعّدًا', new.ticket_id);
  end if;
  return null;
end $$;
create trigger assignments_notify after insert on public.assignments
  for each row execute function public.notify_on_assignment();

-- The queue (§11.4) and the 10-minute response alert (§11.5).
create function public.notify_on_ticket_flags() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.queued_reason is not null and new.queued_reason is distinct from old.queued_reason then
    if new.queued_reason = 'no_technician' then
      perform public.notify_role('super_admin', 'admin_unassigned', 'بلاغ بلا فني متاح، ينتظر الإسناد', new.id);
    else
      perform public.notify_role('super_admin', 'admin_queued',
        case new.queued_reason when 'closure' then 'بلاغ في قائمة الانتظار (إجازة)' else 'بلاغ في قائمة الانتظار (خارج الدوام)' end, new.id);
    end if;
  end if;
  if new.response_alert_sent_at is not null and old.response_alert_sent_at is null then
    perform public.notify_role('super_admin', 'admin_response_alert', 'مرت 10 دقائق ولم يتحرك الفني', new.id);
  end if;
  return null;
end $$;
create trigger tickets_notify_flags after update of queued_reason, response_alert_sent_at on public.tickets
  for each row execute function public.notify_on_ticket_flags();

create function public.notify_on_transfer() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_role('super_admin', 'admin_transfer_request', 'طلب نقل بلاغ من فني', new.ticket_id);
  elsif new.status in ('approved', 'rejected') and old.status = 'pending' then
    perform public.notify(new.requested_by, 'tech_transfer_response',
      case new.status when 'approved' then 'تمت الموافقة على نقل البلاغ' else 'رُفض طلب نقل البلاغ' end,
      new.ticket_id,
      public.ticket_place(new.ticket_id) || coalesce(' — ' || new.decision_reason, ''));
  end if;
  return null;
end $$;
create trigger transfer_requests_notify after insert or update of status on public.transfer_requests
  for each row execute function public.notify_on_transfer();

create function public.notify_on_escalation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_role('super_admin', 'admin_new_escalation', 'تصعيد جديد للمهندسين', new.ticket_id);
    perform public.notify_role('engineer', 'eng_new_escalation', 'تصعيد جديد في القائمة المشتركة', new.ticket_id);
  elsif new.alert_sent_at is not null and old.alert_sent_at is null then
    perform public.notify_role('super_admin', 'admin_escalation_alert', 'تصعيد لم يقبله مهندس خلال 10 دقائق', new.ticket_id);
  end if;
  return null;
end $$;
create trigger escalations_notify after insert or update of alert_sent_at on public.escalations
  for each row execute function public.notify_on_escalation();

create function public.notify_on_helper() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.helper_engineer_id, 'eng_support_request', 'طلب مساعدة من مهندس', new.ticket_id);
  elsif new.status in ('accepted', 'rejected') and old.status = 'pending' then
    perform public.notify(new.primary_engineer_id, 'eng_ticket_updates',
      case new.status when 'accepted' then 'قَبِل المهندس طلب المساعدة' else 'رفض المهندس طلب المساعدة' end, new.ticket_id);
  elsif new.status = 'cancelled' and old.status = 'accepted' then
    perform public.notify(new.helper_engineer_id, 'eng_ticket_updates', 'انتهت مشاركتك كمهندس مساعد', new.ticket_id,
      public.ticket_place(new.ticket_id) || ' — ' || coalesce(new.cancel_reason, ''));
  end if;
  return null;
end $$;
create trigger support_requests_notify after insert or update of status on public.engineer_support_requests
  for each row execute function public.notify_on_helper();

-- OPN-17: a clarification goes to the assigned technician only; the same for a new description.
create function public.notify_on_reporter_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_tech uuid;
begin
  select assigned_technician_id into v_tech from public.tickets where id = new.ticket_id;
  perform public.notify(v_tech, 'tech_ticket_updates',
    case tg_table_name when 'reporter_messages' then 'توضيح جديد على البلاغ' else 'تعديل وصف البلاغ' end, new.ticket_id);
  return null;
end $$;
create trigger reporter_messages_notify after insert on public.reporter_messages
  for each row execute function public.notify_on_reporter_change();
create trigger description_revisions_notify after insert on public.description_revisions
  for each row execute function public.notify_on_reporter_change();

-- Push only for users who subscribed a device.
create function public.queue_push() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id) then
    insert into public.push_outbox (notification_id) values (new.id);
  end if;
  return null;
end $$;
create trigger notifications_queue_push after insert on public.notifications
  for each row execute function public.queue_push();

-- ---------------------------------------------------------------------------
-- What users call
-- ---------------------------------------------------------------------------
-- p_ids null: everything of mine.
create function public.mark_notifications_read(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    perform public.raise_app_error('not_authorized');
  end if;
  update public.notifications set is_read = true, read_at = now()
  where user_id = auth.uid() and not is_read and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create function public.my_notification_settings()
returns table (code text, name_ar text, mandatory boolean, enabled boolean)
language sql stable security definer set search_path = ''
as $$
  select t.code, t.name_ar, r.role = any (t.is_mandatory_for),
         r.role = any (t.is_mandatory_for) or coalesce(np.enabled, true)
  from public.profiles r
  join public.notification_types t on r.role = any (t.roles)
  left join public.notification_preferences np on np.user_id = r.id and np.type_code = t.code
  where r.id = auth.uid() and r.is_active
  order by t.sort_order
$$;

create function public.set_notification_preference(p_code text, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.app_role := public.current_app_role();
  t public.notification_types;
begin
  select * into t from public.notification_types where code = p_code;
  if v_role is null or t.code is null or not (v_role = any (t.roles)) then
    perform public.raise_app_error('not_found');
  end if;
  if v_role = any (t.is_mandatory_for) then
    perform public.raise_app_error('mandatory_notification');
  end if;
  insert into public.notification_preferences (user_id, type_code, enabled) values (auth.uid(), p_code, p_enabled)
  on conflict (user_id, type_code) do update set enabled = excluded.enabled;
end $$;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_app_role() is null then
    perform public.raise_app_error('not_authorized');
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 1000
     or length(coalesce(p_p256dh, '')) not between 20 and 200 or length(coalesce(p_auth, '')) not between 8 and 100 then
    perform public.raise_app_error('invalid_subscription');
  end if;
  -- One endpoint is one browser: it belongs to whoever signed in on it last.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

create function public.delete_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- §13.6: read ones go after 30 days; unread ones stay until read.
create function public.cleanup_notifications() returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.notifications where is_read and read_at < now() - interval '30 days';
  get diagnostics v_count = row_count;
  delete from public.push_outbox where sent_at < now() - interval '7 days' or attempts >= 5;
  return v_count;
end $$;

-- 03:00 Cairo (01:00 UTC in winter; Egypt's summer time moves it to 04:00, which is fine).
select cron.schedule('cleanup-notifications', '0 1 * * *', $$select public.cleanup_notifications()$$);

revoke execute on function public.ticket_link, public.ticket_place, public.notify, public.notify_role,
  public.notify_on_status, public.notify_on_assignment, public.notify_on_ticket_flags, public.notify_on_transfer,
  public.notify_on_escalation, public.notify_on_helper, public.notify_on_reporter_change, public.queue_push,
  public.cleanup_notifications from public, anon, authenticated;
revoke execute on function public.mark_notifications_read, public.my_notification_settings, public.set_notification_preference,
  public.save_push_subscription, public.delete_push_subscription from public, anon;
grant execute on function public.mark_notifications_read, public.my_notification_settings, public.set_notification_preference,
  public.save_push_subscription, public.delete_push_subscription to authenticated;
