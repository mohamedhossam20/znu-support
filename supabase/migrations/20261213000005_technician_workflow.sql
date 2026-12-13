-- Phase 4: technician workflow (Planning §10, §11; ARCHITECTURE §6.3–§7; ARCH-1, ARCH-3, ARCH-6; IMP-02).
-- Round Robin over available technicians, the working schedule, manual assignment and
-- reassignment, transfer requests, the 10-minute response alert, internal notes, reopening.

create extension if not exists pg_cron;

create type public.request_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.assignment_method as enum (
  'round_robin', 'manual', 'transfer', 'reassignment', 'reopen', 'escalation_claim', 'escalation_manual'
);

-- ---------------------------------------------------------------------------
-- Working schedule (Planning §11.3, OPN-18). All times are Cairo time (TEC-05).
-- ---------------------------------------------------------------------------
-- weekday: 0 = Sunday … 6 = Saturday (PostgreSQL dow). The base schedule is fixed.
create table public.work_schedule (
  weekday smallint primary key check (weekday between 0 and 6),
  is_working boolean not null,
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);
insert into public.work_schedule (weekday, is_working, start_time, end_time) values
  (6, true, '09:00', '15:00'),  -- Saturday
  (0, true, '09:00', '15:00'),
  (1, true, '09:00', '15:00'),
  (2, true, '09:00', '15:00'),
  (3, true, '09:00', '15:00'),
  (4, true, '09:00', '15:00'),  -- Thursday
  (5, false, '09:00', '15:00'); -- Friday: off

-- Exceptional periods with other hours, e.g. Ramadan 10:00–14:00. They never overlap.
create table public.schedule_periods (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  start_date date not null,
  end_date date not null,
  start_time time not null,
  end_time time not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (end_time > start_time),
  constraint schedule_periods_no_overlap exclude using gist (daterange(start_date, end_date, '[]') with &&)
);

-- Holidays and university closures: no automatic assignment at all.
create table public.closures (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 100),
  start_date date not null,
  end_date date not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- Where the Round Robin stopped. One row.
create table public.round_robin_state (
  id boolean primary key default true check (id),
  last_technician_id uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.round_robin_state default values;

-- ---------------------------------------------------------------------------
-- Assignments, transfer requests, internal notes
-- ---------------------------------------------------------------------------
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  assignee_id uuid not null references public.profiles (id),
  assignee_role public.app_role not null,
  method public.assignment_method not null,
  assigned_by uuid references public.profiles (id),  -- null = the system (Round Robin)
  assigned_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  end_reason text
);
create index assignments_ticket_idx on public.assignments (ticket_id, assigned_at);
create index assignments_assignee_idx on public.assignments (assignee_id);
create unique index assignments_one_current on public.assignments (ticket_id, assignee_role) where ended_at is null;

create table public.transfer_requests (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  requested_by uuid not null references public.profiles (id),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  status public.request_status not null default 'pending',
  decided_by uuid references public.profiles (id),
  decision_reason text,
  new_technician_id uuid references public.profiles (id),
  created_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz
);
create unique index transfer_requests_one_pending on public.transfer_requests (ticket_id) where status = 'pending';
create index transfer_requests_status_idx on public.transfer_requests (status, created_at);

-- Never shown to the reporter (§14.4).
create table public.internal_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  author_id uuid not null references public.profiles (id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index internal_notes_ticket_idx on public.internal_notes (ticket_id, created_at);

-- ---------------------------------------------------------------------------
-- Schedule helpers
-- ---------------------------------------------------------------------------
-- Working hours of one day, or nulls when it is not a working day.
create function public.work_window(p_date date, out start_time time, out end_time time)
language sql stable security definer set search_path = ''
as $$
  select coalesce(p.start_time, w.start_time), coalesce(p.end_time, w.end_time)
  from public.work_schedule w
  left join public.schedule_periods p on p_date between p.start_date and p.end_date
  where w.weekday = extract(dow from p_date)::integer
    and w.is_working
    and not exists (select 1 from public.closures c where p_date between c.start_date and c.end_date)
$$;

create function public.is_working_time(p_at timestamptz) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select (p_at at time zone 'Africa/Cairo')::time >= w.start_time
       and (p_at at time zone 'Africa/Cairo')::time < w.end_time
    from public.work_window((p_at at time zone 'Africa/Cairo')::date) w
    where w.start_time is not null
  ), false)
$$;

-- Why a ticket waits outside working time (TEC-06).
create function public.off_hours_reason(p_at timestamptz) returns public.queued_reason
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.closures c
                 where (p_at at time zone 'Africa/Cairo')::date between c.start_date and c.end_date)
    then 'closure' else 'outside_hours' end::public.queued_reason
$$;

-- Working minutes between two moments (ARCH-6: the response clock stops outside working hours).
create function public.working_minutes(p_from timestamptz, p_to timestamptz) returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from timestamp := p_from at time zone 'Africa/Cairo';
  v_to timestamp := p_to at time zone 'Africa/Cairo';
  v_day date;
  v_total numeric := 0;
  w record;
  v_start timestamp;
  v_end timestamp;
begin
  if p_from is null or p_to is null or p_to <= p_from then
    return 0;
  end if;
  v_day := v_from::date;
  -- 62 days is far more than any open assignment waits; the cap keeps the loop bounded.
  while v_day <= v_to::date and v_day <= v_from::date + 62 loop
    select * into w from public.work_window(v_day);
    if w.start_time is not null then
      v_start := greatest(v_from, v_day + w.start_time);
      v_end := least(v_to, v_day + w.end_time);
      if v_end > v_start then
        v_total := v_total + extract(epoch from v_end - v_start) / 60;
      end if;
    end if;
    v_day := v_day + 1;
  end loop;
  return v_total;
end $$;

-- ARCH-1: active technician, signed in (has a session), inside working hours. Ordered by id.
create function public.available_technicians(p_at timestamptz) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.role = 'technician' and p.is_active
    and public.is_working_time(p_at)
    and exists (select 1 from auth.sessions s where s.user_id = p.id and (s.not_after is null or s.not_after > p_at))
  order by p.id
$$;

-- ---------------------------------------------------------------------------
-- Status rules, extended
-- ---------------------------------------------------------------------------
-- Reassignment and transfer start the steps again for the new technician (back to "assigned").
create or replace function public.ticket_transition_allowed(p_from public.ticket_status, p_to public.ticket_status)
returns boolean
language sql immutable set search_path = ''
as $$
  select (p_from, p_to) in (
    ('new', 'assigned'),
    ('assigned', 'accepted'),
    ('accepted', 'on_the_way'),
    ('on_the_way', 'started'),
    ('started', 'closed'),
    ('started', 'escalated'),
    ('escalated', 'eng_assigned'),
    ('eng_assigned', 'eng_on_the_way'),
    ('eng_on_the_way', 'eng_started'),
    ('eng_started', 'closed'),
    ('accepted', 'assigned'),
    ('on_the_way', 'assigned'),
    ('started', 'assigned')
  )
  or (p_to = 'cancelled' and public.ticket_before_work(p_from))
$$;

-- Closing or cancelling also ends any pending transfer request.
create or replace function public.tickets_status_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.status_history (ticket_id, from_status, to_status, actor_id, is_override, reason)
    values (
      new.id,
      case when tg_op = 'UPDATE' then old.status end,
      new.status,
      -- Round Robin acts for the system: no person is the actor.
      case when coalesce(current_setting('app.system_actor', true), '') = 'on' then null else auth.uid() end,
      coalesce(current_setting('app.status_override', true), '') = 'on',
      nullif(current_setting('app.status_reason', true), '')
    );
  end if;
  if new.status in ('closed', 'cancelled') then
    update public.ticket_issue_items set is_open = false where ticket_id = new.id and is_open;
    update public.transfer_requests set status = 'cancelled', decided_at = now()
    where ticket_id = new.id and status = 'pending';
  end if;
  return null;
end $$;

-- The reporter's window closes for good once work has started, even if the ticket is later
-- transferred and goes back to "assigned" (Planning §8.7–§9).
create or replace function public.lock_ticket_for_change(p_ticket_id uuid) returns public.tickets
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found or not (
    public.is_admin() or (public.current_app_role() = 'reporter' and t.reporter_id = auth.uid())
  ) then
    perform public.raise_app_error('not_found');
  end if;
  if not public.is_admin() and (not public.ticket_before_work(t.status) or t.started_at is not null) then
    perform public.raise_app_error('ticket_locked');
  end if;
  return t;
end $$;

-- ---------------------------------------------------------------------------
-- Visibility: a technician also reads, without changing, every ticket once assigned to them (ARCH-3).
-- ---------------------------------------------------------------------------
create or replace function public.can_view_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tickets t
    where t.id = p_ticket_id
      and case public.current_app_role()
        when 'super_admin' then true
        when 'engineer' then t.status not in ('closed', 'cancelled') or t.primary_engineer_id = auth.uid()
        when 'technician' then t.assigned_technician_id = auth.uid()
          or exists (select 1 from public.assignments a where a.ticket_id = t.id and a.assignee_id = auth.uid())
        else false
      end
  )
$$;

drop policy tickets_read on public.tickets;
create policy tickets_read on public.tickets for select to authenticated
  using (case (select public.current_app_role())
    when 'super_admin' then true
    when 'engineer' then status not in ('closed', 'cancelled') or primary_engineer_id = (select auth.uid())
    when 'technician' then assigned_technician_id = (select auth.uid())
      or exists (select 1 from public.assignments a where a.ticket_id = tickets.id and a.assignee_id = (select auth.uid()))
    else false
  end);

alter table public.work_schedule enable row level security;
alter table public.schedule_periods enable row level security;
alter table public.closures enable row level security;
alter table public.round_robin_state enable row level security;
alter table public.assignments enable row level security;
alter table public.transfer_requests enable row level security;
alter table public.internal_notes enable row level security;

revoke all on public.work_schedule, public.schedule_periods, public.closures, public.round_robin_state,
  public.assignments, public.transfer_requests, public.internal_notes from anon, authenticated;
grant select on public.work_schedule, public.schedule_periods, public.closures,
  public.assignments, public.transfer_requests, public.internal_notes to authenticated;

create policy work_schedule_read on public.work_schedule for select to authenticated
  using (public.current_app_role() is not null);
create policy schedule_periods_read on public.schedule_periods for select to authenticated
  using (public.current_app_role() is not null);
create policy closures_read on public.closures for select to authenticated
  using (public.current_app_role() is not null);
create policy assignments_read on public.assignments for select to authenticated
  using (public.can_view_ticket(ticket_id));
create policy transfer_requests_read on public.transfer_requests for select to authenticated
  using (public.is_admin() or requested_by = (select auth.uid())
         or (public.is_engineer() and public.can_view_ticket(ticket_id)));
create policy internal_notes_read on public.internal_notes for select to authenticated
  using (public.can_view_ticket(ticket_id));

-- ---------------------------------------------------------------------------
-- Assignment core (internal)
-- ---------------------------------------------------------------------------
-- Gives the ticket to a technician: ends the current assignment, starts the steps again and the
-- 10-minute clock from now (Planning §11.5). The caller has locked the ticket and checked rights.
create function public.assign_internal(
  p_ticket_id uuid, p_technician_id uuid, p_method public.assignment_method, p_by uuid, p_reason text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.assignments
  set ended_at = clock_timestamp(), end_reason = coalesce(p_reason, p_method::text)
  where ticket_id = p_ticket_id and assignee_role = 'technician' and ended_at is null;

  insert into public.assignments (ticket_id, assignee_id, assignee_role, method, assigned_by)
  values (p_ticket_id, p_technician_id, 'technician', p_method, p_by);

  if p_method <> 'transfer' then
    update public.transfer_requests set status = 'cancelled', decided_at = now()
    where ticket_id = p_ticket_id and status = 'pending';
  end if;

  perform set_config('app.status_reason', coalesce(p_reason, ''), true);
  update public.tickets
  set assigned_technician_id = p_technician_id,
      status = 'assigned',
      queued_reason = null,
      assigned_at = now(),
      response_alert_sent_at = null,
      accepted_at = null,
      on_the_way_at = null
  where id = p_ticket_id;
  perform set_config('app.status_reason', '', true);
end $$;

-- Round Robin (ARCHITECTURE §6.3). Outside working time, or with nobody available, the ticket
-- waits in the unassigned queue with its reason. Queued tickets are never picked up later by
-- the system: the admin assigns them (Planning §11.4).
create function public.auto_assign_ticket(p_ticket_id uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_last uuid;
  v_tech uuid;
begin
  if not public.is_working_time(p_at) then
    update public.tickets set queued_reason = public.off_hours_reason(p_at) where id = p_ticket_id;
    return null;
  end if;

  -- One assignment at a time, so two tickets never take the same turn.
  select last_technician_id into v_last from public.round_robin_state where id for update;

  select t into v_tech from public.available_technicians(p_at) t
  where v_last is null or t > v_last order by t limit 1;
  if v_tech is null then
    select t into v_tech from public.available_technicians(p_at) t order by t limit 1;
  end if;
  if v_tech is null then
    update public.tickets set queued_reason = 'no_technician' where id = p_ticket_id;
    return null;
  end if;

  update public.round_robin_state set last_technician_id = v_tech, updated_at = now() where id;
  perform set_config('app.system_actor', 'on', true);
  perform public.assign_internal(p_ticket_id, v_tech, 'round_robin', null, null);
  perform set_config('app.system_actor', '', true);
  return v_tech;
end $$;

-- Every new ticket goes to Round Robin right after it is created (after its first history row).
create function public.tickets_then_auto_assign() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.auto_assign_ticket(new.id, now());
  return null;
end $$;

create trigger tickets_then_auto_assign after insert on public.tickets
  for each row execute function public.tickets_then_auto_assign();

-- ---------------------------------------------------------------------------
-- Technician actions (Planning §10)
-- ---------------------------------------------------------------------------
-- One step forward: accepted → on the way → started → closed. There is no "reject" (§11.6).
create function public.advance_ticket(p_ticket_id uuid, p_to public.ticket_status) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found or public.current_app_role() is distinct from 'technician' or t.assigned_technician_id is distinct from auth.uid() then
    perform public.raise_app_error('not_found');
  end if;
  if p_to not in ('accepted', 'on_the_way', 'started', 'closed') then
    perform public.raise_app_error('invalid_transition');
  end if;

  update public.tickets
  set status = p_to,
      accepted_at = case when p_to = 'accepted' then now() else accepted_at end,
      on_the_way_at = case when p_to = 'on_the_way' then now() else on_the_way_at end,
      started_at = case when p_to = 'started' then coalesce(started_at, now()) else started_at end,
      closed_at = case when p_to = 'closed' then now() else closed_at end,
      closed_by = case when p_to = 'closed' then auth.uid() else closed_by end
  where id = t.id;

  perform public.write_audit(auth.uid(), 'ticket_status_changed', 'ticket', t.id::text,
    jsonb_build_object('status', t.status), jsonb_build_object('status', p_to));
end $$;

create function public.request_transfer(p_ticket_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found or public.current_app_role() is distinct from 'technician' or t.assigned_technician_id is distinct from auth.uid() then
    perform public.raise_app_error('not_found');
  end if;
  if t.status not in ('assigned', 'accepted', 'on_the_way', 'started') then
    perform public.raise_app_error('ticket_locked');
  end if;
  if length(v_reason) not between 3 and 500 then
    perform public.raise_app_error('invalid_reason');
  end if;
  if exists (select 1 from public.transfer_requests r where r.ticket_id = t.id and r.status = 'pending') then
    perform public.raise_app_error('transfer_pending');
  end if;
  -- The response clock goes on (Planning §11.5): assigned_at is not touched.
  insert into public.transfer_requests (ticket_id, requested_by, reason) values (t.id, auth.uid(), v_reason);
  perform public.write_audit(auth.uid(), 'transfer_requested', 'ticket', t.id::text, null,
    jsonb_build_object('reason', v_reason));
end $$;

-- Planning §10: notes for the team, never for the reporter. Closed tickets are read-only.
create function public.add_internal_note(p_ticket_id uuid, p_body text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id;
  if not found or not (
    public.is_admin()
    or (public.current_app_role() = 'technician' and t.assigned_technician_id = auth.uid())
    or (public.is_engineer() and public.can_view_ticket(t.id))
  ) then
    perform public.raise_app_error('not_found');
  end if;
  if t.status in ('closed', 'cancelled') and not public.is_admin() then
    perform public.raise_app_error('ticket_locked');
  end if;
  if length(v_body) not between 1 and 2000 then
    perform public.raise_app_error('invalid_note');
  end if;
  insert into public.internal_notes (ticket_id, author_id, body) values (t.id, auth.uid(), v_body);
end $$;

-- OPN-09: the reporter's phone, for the technician working on the ticket now, and the admin.
create function public.get_ticket_contact(p_ticket_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name', p.full_name, 'phone', p.phone)
  from public.tickets t
  join public.profiles p on p.id = t.reporter_id
  where t.id = p_ticket_id
    and (public.is_admin()
         or (public.current_app_role() = 'technician' and t.assigned_technician_id = auth.uid()
             and t.status not in ('closed', 'cancelled'))
         or (public.is_engineer() and t.primary_engineer_id = auth.uid()))
$$;

-- ---------------------------------------------------------------------------
-- Admin and engineer actions
-- ---------------------------------------------------------------------------
create function public.assert_active_technician(p_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = p_id and p.role = 'technician' and p.is_active) then
    perform public.raise_app_error('invalid_technician');
  end if;
end $$;

-- Manual assignment of a queued ticket (admin), or reassignment of an open normal ticket
-- between technicians (admin and engineer, Planning §11.6). Reassignment needs a reason.
create function public.assign_ticket(p_ticket_id uuid, p_technician_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_writable();
  if public.current_app_role() not in ('super_admin', 'engineer') then
    perform public.raise_app_error('not_authorized');
  end if;
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  if t.status in ('closed', 'cancelled') then
    perform public.raise_app_error('ticket_locked');
  end if;
  if t.status in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started') then
    perform public.raise_app_error('ticket_escalated');
  end if;
  -- The unassigned queue is the admin's (PERMISSIONS_RLS §2.1).
  if t.assigned_technician_id is null and not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  perform public.assert_active_technician(p_technician_id);
  if p_technician_id = t.assigned_technician_id then
    return;
  end if;
  if t.assigned_technician_id is not null and length(coalesce(v_reason, '')) < 3 then
    perform public.raise_app_error('invalid_reason');
  end if;

  perform public.assign_internal(t.id, p_technician_id,
    case when t.assigned_technician_id is null then 'manual' else 'reassignment' end::public.assignment_method,
    auth.uid(), v_reason);
  perform public.write_audit(auth.uid(), 'ticket_assigned', 'ticket', t.id::text,
    jsonb_build_object('technician_id', t.assigned_technician_id, 'status', t.status),
    jsonb_build_object('technician_id', p_technician_id, 'reason', v_reason));
end $$;

-- Planning §10: the admin approves (choosing the new technician) or rejects (with a reason).
create function public.decide_transfer(p_request_id uuid, p_approve boolean, p_technician_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.transfer_requests;
  t public.tickets;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  select * into r from public.transfer_requests where id = p_request_id for update;
  if not found or r.status <> 'pending' then
    perform public.raise_app_error('not_found');
  end if;
  select * into t from public.tickets where id = r.ticket_id for update;

  if p_approve then
    perform public.assert_active_technician(p_technician_id);
    if p_technician_id = t.assigned_technician_id then
      perform public.raise_app_error('invalid_technician');
    end if;
    update public.transfer_requests
    set status = 'approved', decided_by = auth.uid(), decided_at = now(),
        decision_reason = v_reason, new_technician_id = p_technician_id
    where id = r.id;
    -- A new assignment: the response clock starts again (Planning §11.5).
    perform public.assign_internal(t.id, p_technician_id, 'transfer', auth.uid(), coalesce(v_reason, r.reason));
  else
    if length(coalesce(v_reason, '')) < 3 then
      perform public.raise_app_error('invalid_reason');
    end if;
    update public.transfer_requests
    set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_reason = v_reason
    where id = r.id;
  end if;
  perform public.write_audit(auth.uid(), case when p_approve then 'transfer_approved' else 'transfer_rejected' end,
    'ticket', t.id::text, null, jsonb_build_object('request_id', r.id, 'technician_id', p_technician_id, 'reason', v_reason));
end $$;

-- IMP-02: back to the same technician, steps from the start; to the queue if they left.
create function public.reopen_ticket(p_ticket_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_tech_active boolean;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  if t.status <> 'closed' then
    perform public.raise_app_error('invalid_transition');
  end if;
  if length(v_reason) not between 3 and 500 then
    perform public.raise_app_error('invalid_reason');
  end if;

  begin
    update public.ticket_issue_items set is_open = true where ticket_id = t.id;
  exception when unique_violation then
    perform public.raise_app_error('reopen_conflict');
  end;

  v_tech_active := exists (select 1 from public.profiles p
                           where p.id = t.assigned_technician_id and p.role = 'technician' and p.is_active);
  perform set_config('app.status_override', 'on', true);
  update public.tickets
  set closed_at = null, closed_by = null, reopened_count = reopened_count + 1
  where id = t.id;
  if v_tech_active then
    perform public.assign_internal(t.id, t.assigned_technician_id, 'reopen', auth.uid(), v_reason);
  else
    update public.assignments set ended_at = clock_timestamp(), end_reason = 'reopen'
    where ticket_id = t.id and assignee_role = 'technician' and ended_at is null;
    perform set_config('app.status_reason', v_reason, true);
    update public.tickets
    set status = 'new', assigned_technician_id = null, assigned_at = null, queued_reason = 'no_technician',
        accepted_at = null, on_the_way_at = null, response_alert_sent_at = null
    where id = t.id;
    perform set_config('app.status_reason', '', true);
  end if;
  perform set_config('app.status_override', '', true);
  perform public.write_audit(auth.uid(), 'ticket_reopened', 'ticket', t.id::text,
    jsonb_build_object('status', 'closed'), jsonb_build_object('reason', v_reason, 'same_technician', v_tech_active));
end $$;

-- Technicians for the assign forms: who is available now, and how busy (OPN-08: info only).
create function public.list_technicians()
returns table (id uuid, full_name text, is_available boolean, open_tickets integer, on_mission boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.full_name,
         p.id in (select public.available_technicians(now())),
         (select count(*)::integer from public.tickets t
          where t.assigned_technician_id = p.id and t.status in ('assigned', 'accepted', 'on_the_way', 'started')),
         exists (select 1 from public.tickets t where t.assigned_technician_id = p.id and t.status in ('on_the_way', 'started'))
  from public.profiles p
  where p.role = 'technician' and p.is_active and public.current_app_role() in ('super_admin', 'engineer')
  order by p.full_name
$$;

-- ---------------------------------------------------------------------------
-- Schedule management (admin, OPN-18)
-- ---------------------------------------------------------------------------
create function public.admin_add_period(p_name text, p_start_date date, p_end_date date, p_start_time time, p_end_time time)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date
     or p_start_time is null or p_end_time is null or p_end_time <= p_start_time
     or length(btrim(coalesce(p_name, ''))) not between 2 and 100 then
    perform public.raise_app_error('invalid_period');
  end if;
  begin
    insert into public.schedule_periods (name, start_date, end_date, start_time, end_time, created_by)
    values (btrim(p_name), p_start_date, p_end_date, p_start_time, p_end_time, auth.uid()) returning id into v_id;
  exception when exclusion_violation then
    perform public.raise_app_error('period_overlap');
  end;
  perform public.write_audit(auth.uid(), 'schedule_period_added', 'schedule_period', v_id::text, null,
    jsonb_build_object('name', btrim(p_name), 'from', p_start_date, 'to', p_end_date, 'start', p_start_time, 'end', p_end_time));
  return v_id;
end $$;

create function public.admin_add_closure(p_name text, p_start_date date, p_end_date date) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date
     or length(btrim(coalesce(p_name, ''))) not between 2 and 100 then
    perform public.raise_app_error('invalid_period');
  end if;
  insert into public.closures (name, start_date, end_date, created_by)
  values (btrim(p_name), p_start_date, p_end_date, auth.uid()) returning id into v_id;
  perform public.write_audit(auth.uid(), 'closure_added', 'closure', v_id::text, null,
    jsonb_build_object('name', btrim(p_name), 'from', p_start_date, 'to', p_end_date));
  return v_id;
end $$;

-- p_kind: 'period' or 'closure'.
create function public.admin_delete_schedule_item(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_kind = 'period' then
    delete from public.schedule_periods where id = p_id returning to_jsonb(schedule_periods.*) into v_old;
  elsif p_kind = 'closure' then
    delete from public.closures where id = p_id returning to_jsonb(closures.*) into v_old;
  end if;
  if v_old is null then
    perform public.raise_app_error('not_found');
  end if;
  perform public.write_audit(auth.uid(), p_kind || '_deleted', p_kind, p_id::text, v_old, null);
end $$;

-- ---------------------------------------------------------------------------
-- Response alert (Planning §11.5, ARCH-6). pg_cron runs it every minute.
-- ---------------------------------------------------------------------------
-- Assigned 10 working minutes ago and the technician is not on the way yet: flag it once.
-- The admin sees the "late" badge now; the notification itself comes with Phase 6.
create function public.run_response_alerts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  with late as (
    update public.tickets
    set response_alert_sent_at = p_now
    where status in ('assigned', 'accepted')
      and response_alert_sent_at is null
      and assigned_at is not null
      and public.working_minutes(assigned_at, p_now) >= 10
    returning id, assigned_technician_id
  ), audited as (
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
    select null, 'response_alert', 'ticket', id::text, jsonb_build_object('technician_id', assigned_technician_id)
    from late
    returning 1
  )
  select count(*) into v_count from audited;
  return v_count;
end $$;

select cron.schedule('response-alerts', '* * * * *', $$select public.run_response_alerts()$$);

-- ---------------------------------------------------------------------------
-- Reporter view: can_change follows the same rule as lock_ticket_for_change.
-- ---------------------------------------------------------------------------
create or replace function public.get_my_ticket(p_number text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.tickets;
begin
  if public.current_app_role() is distinct from 'reporter' then
    return null;
  end if;
  select * into t from public.tickets
  where ticket_number = upper(btrim(coalesce(p_number, ''))) and reporter_id = auth.uid();
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', t.id,
    'ticket_number', t.ticket_number,
    'status', public.reporter_status(t.status),
    'priority', t.priority,
    'building', t.building_name_snap,
    'floor', t.floor_name_snap,
    'location', t.location_name_snap,
    'description', t.description,
    'created_at', t.created_at,
    'cancel_reason', t.cancel_reason,
    'can_change', public.ticket_before_work(t.status) and t.started_at is null,
    'technician', (select p.full_name from public.profiles p where p.id = t.assigned_technician_id),
    'categories', (select coalesce(jsonb_agg(i.category_name_snap order by i.category_name_snap), '[]'::jsonb)
                   from public.ticket_issue_items i where i.ticket_id = t.id),
    'timeline', (
      select coalesce(jsonb_agg(e.item order by e.at), '[]'::jsonb) from (
        select h.created_at as at, jsonb_build_object(
          'kind', case when h.from_status is null then 'created' else 'status' end,
          'status', h.to_status, 'at', h.created_at,
          'reason', case when h.to_status = 'cancelled' then h.reason end,
          'by_admin', h.actor_id is distinct from t.reporter_id
                      and exists (select 1 from public.profiles p where p.id = h.actor_id and p.role = 'super_admin')) as item
        from public.status_history h
        where h.ticket_id = t.id and h.to_status not in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started')
        union all
        select m.created_at, jsonb_build_object(
          'kind', 'clarification', 'body', m.body, 'at', m.created_at, 'by_admin', m.author_id <> t.reporter_id)
        from public.reporter_messages m where m.ticket_id = t.id
        union all
        select d.created_at, jsonb_build_object(
          'kind', 'description', 'body', d.new_description, 'at', d.created_at, 'by_admin', d.edited_by <> t.reporter_id)
        from public.description_revisions d where d.ticket_id = t.id
      ) e
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.work_window, public.is_working_time, public.off_hours_reason, public.working_minutes,
  public.available_technicians, public.assign_internal, public.auto_assign_ticket, public.tickets_then_auto_assign,
  public.assert_active_technician, public.run_response_alerts from public, anon, authenticated;
revoke execute on function public.advance_ticket, public.request_transfer, public.add_internal_note, public.get_ticket_contact,
  public.assign_ticket, public.decide_transfer, public.reopen_ticket, public.list_technicians,
  public.admin_add_period, public.admin_add_closure, public.admin_delete_schedule_item from public, anon;
grant execute on function public.advance_ticket, public.request_transfer, public.add_internal_note, public.get_ticket_contact,
  public.assign_ticket, public.decide_transfer, public.reopen_ticket, public.list_technicians,
  public.admin_add_period, public.admin_add_closure, public.admin_delete_schedule_item to authenticated;
