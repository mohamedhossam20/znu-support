-- Phase 5: engineer escalation (Planning §12; PERMISSIONS_RLS §2.1, §3; ARCH-2; IMP-03).
-- The technician escalates after "started"; the shared queue; atomic claim; the engineer's steps;
-- one helper engineer; the admin's manual assignment and engineer reassignment; the 10-minute alert.

create type public.escalation_status as enum ('pending', 'claimed', 'manually_assigned');
create type public.helper_status as enum ('pending', 'accepted', 'rejected', 'cancelled');

alter table public.tickets
  add column escalated_at timestamptz,
  add column eng_assigned_at timestamptz,
  add column eng_on_the_way_at timestamptz,
  add column eng_started_at timestamptz;

create table public.escalations (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  escalated_by uuid not null references public.profiles (id),
  reason text not null check (length(btrim(reason)) between 3 and 1000),
  steps_attempted text not null check (length(btrim(steps_attempted)) between 3 and 2000),
  results text not null check (length(btrim(results)) between 3 and 2000),
  status public.escalation_status not null default 'pending',
  engineer_id uuid references public.profiles (id),
  claimed_at timestamptz,
  alert_sent_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
-- One escalation waiting per ticket. A ticket reopened later may be escalated again.
create unique index escalations_one_pending on public.escalations (ticket_id) where status = 'pending';
create index escalations_ticket_idx on public.escalations (ticket_id, created_at);
create index escalations_status_idx on public.escalations (status, created_at);

create table public.engineer_support_requests (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  primary_engineer_id uuid not null references public.profiles (id),
  helper_engineer_id uuid not null references public.profiles (id),
  status public.helper_status not null default 'pending',
  cancel_reason text,
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  cancelled_at timestamptz,
  check (helper_engineer_id <> primary_engineer_id),
  check (status <> 'cancelled' or length(btrim(coalesce(cancel_reason, ''))) >= 3)
);
-- At most one helper at a time: two engineers in total (§12.5). Rejected requests are kept.
create unique index support_requests_one_active on public.engineer_support_requests (ticket_id)
  where status in ('pending', 'accepted');
create index support_requests_helper_idx on public.engineer_support_requests (helper_engineer_id, status);

-- The accepted helper of a ticket, if any.
create function public.is_ticket_helper(p_ticket_id uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.engineer_support_requests r
                 where r.ticket_id = p_ticket_id and r.helper_engineer_id = p_user and r.status = 'accepted')
$$;

-- ---------------------------------------------------------------------------
-- Visibility (ARCH-2): engineers see open tickets (the shared escalation queue, and normal ones
-- for redistribution), and closed ones only where they were the primary or the accepted helper.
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
          or public.is_ticket_helper(t.id, auth.uid())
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
      or public.is_ticket_helper(id, (select auth.uid()))
    when 'technician' then assigned_technician_id = (select auth.uid())
      or exists (select 1 from public.assignments a where a.ticket_id = tickets.id and a.assignee_id = (select auth.uid()))
    else false
  end);

alter table public.escalations enable row level security;
alter table public.engineer_support_requests enable row level security;
revoke all on public.escalations, public.engineer_support_requests from anon, authenticated;
grant select on public.escalations, public.engineer_support_requests to authenticated;

create policy escalations_read on public.escalations for select to authenticated
  using (public.is_admin() or public.is_engineer() or escalated_by = (select auth.uid()));
create policy support_requests_read on public.engineer_support_requests for select to authenticated
  using (public.is_admin() or primary_engineer_id = (select auth.uid()) or helper_engineer_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Closing or cancelling also ends pending transfer and helper requests.
-- ---------------------------------------------------------------------------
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
    update public.engineer_support_requests
    set status = 'cancelled', cancelled_at = now(), cancel_reason = 'أُغلق البلاغ'
    where ticket_id = new.id and status = 'pending';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Steps: the technician up to "started" and closing; the primary engineer after an escalation.
-- The helper never changes the status (§12.5).
-- ---------------------------------------------------------------------------
create or replace function public.advance_ticket(p_ticket_id uuid, p_to public.ticket_status) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_role public.app_role := public.current_app_role();
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;

  if v_role = 'technician' and t.assigned_technician_id = auth.uid()
     and t.status in ('assigned', 'accepted', 'on_the_way', 'started') then
    if p_to not in ('accepted', 'on_the_way', 'started', 'closed') then
      perform public.raise_app_error('invalid_transition');
    end if;
  elsif v_role = 'engineer' and t.primary_engineer_id = auth.uid()
     and t.status in ('eng_assigned', 'eng_on_the_way', 'eng_started') then
    if p_to not in ('eng_on_the_way', 'eng_started', 'closed') then
      perform public.raise_app_error('invalid_transition');
    end if;
  elsif t.status in ('closed', 'cancelled') and (t.assigned_technician_id = auth.uid() or t.primary_engineer_id = auth.uid()) then
    perform public.raise_app_error('ticket_locked');
  else
    perform public.raise_app_error('not_found');
  end if;

  update public.tickets
  set status = p_to,
      accepted_at = case when p_to = 'accepted' then now() else accepted_at end,
      on_the_way_at = case when p_to = 'on_the_way' then now() else on_the_way_at end,
      started_at = case when p_to = 'started' then coalesce(started_at, now()) else started_at end,
      eng_on_the_way_at = case when p_to = 'eng_on_the_way' then now() else eng_on_the_way_at end,
      eng_started_at = case when p_to = 'eng_started' then now() else eng_started_at end,
      closed_at = case when p_to = 'closed' then now() else closed_at end,
      closed_by = case when p_to = 'closed' then auth.uid() else closed_by end
  where id = t.id;

  perform public.write_audit(auth.uid(), 'ticket_status_changed', 'ticket', t.id::text,
    jsonb_build_object('status', t.status), jsonb_build_object('status', p_to));
end $$;

-- ---------------------------------------------------------------------------
-- Escalation (§12.1–§12.2)
-- ---------------------------------------------------------------------------
create function public.escalate_ticket(p_ticket_id uuid, p_reason text, p_steps text, p_results text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_steps text := btrim(coalesce(p_steps, ''));
  v_results text := btrim(coalesce(p_results, ''));
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found or public.current_app_role() is distinct from 'technician' or t.assigned_technician_id is distinct from auth.uid() then
    perform public.raise_app_error('not_found');
  end if;
  if t.status <> 'started' then
    perform public.raise_app_error('escalation_not_allowed');
  end if;
  if length(v_reason) not between 3 and 1000 or length(v_steps) not between 3 and 2000 or length(v_results) not between 3 and 2000 then
    perform public.raise_app_error('invalid_escalation');
  end if;

  insert into public.escalations (ticket_id, escalated_by, reason, steps_attempted, results)
  values (t.id, auth.uid(), v_reason, v_steps, v_results);
  -- A transfer makes no sense any more: the ticket goes to the engineers.
  update public.transfer_requests set status = 'cancelled', decided_at = now()
  where ticket_id = t.id and status = 'pending';

  perform set_config('app.status_reason', v_reason, true);
  update public.tickets set status = 'escalated', escalated_at = now() where id = t.id;
  perform set_config('app.status_reason', '', true);

  perform public.write_audit(auth.uid(), 'ticket_escalated', 'ticket', t.id::text, null,
    jsonb_build_object('reason', v_reason));
end $$;

-- Gives the escalated ticket to an engineer: the ticket's primary engineer and an assignment row.
create function public.assign_engineer_internal(
  p_ticket_id uuid, p_engineer_id uuid, p_method public.assignment_method, p_by uuid, p_reason text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.assignments
  set ended_at = clock_timestamp(), end_reason = coalesce(p_reason, p_method::text)
  where ticket_id = p_ticket_id and assignee_role = 'engineer' and ended_at is null;
  insert into public.assignments (ticket_id, assignee_id, assignee_role, method, assigned_by)
  values (p_ticket_id, p_engineer_id, 'engineer', p_method, p_by);
  -- The new primary cannot also be the helper.
  update public.engineer_support_requests
  set status = 'cancelled', cancelled_at = now(), cancel_reason = 'أصبح المهندس الأساسي'
  where ticket_id = p_ticket_id and helper_engineer_id = p_engineer_id and status in ('pending', 'accepted');
end $$;

-- The first engineer to accept wins (§12.2). The conditional update is the atomic claim:
-- a second engineer waits for the first, then finds the escalation no longer pending.
create function public.claim_escalation(p_ticket_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_writable();
  if public.current_app_role() is distinct from 'engineer' then
    perform public.raise_app_error('not_authorized');
  end if;
  update public.escalations
  set status = 'claimed', engineer_id = auth.uid(), claimed_at = now()
  where ticket_id = p_ticket_id and status = 'pending'
  returning id into v_id;
  if v_id is null then
    perform public.raise_app_error('escalation_taken');
  end if;

  perform public.assign_engineer_internal(p_ticket_id, auth.uid(), 'escalation_claim', auth.uid(), null);
  update public.tickets
  set status = 'eng_assigned', primary_engineer_id = auth.uid(), eng_assigned_at = now()
  where id = p_ticket_id;
  perform public.write_audit(auth.uid(), 'escalation_claimed', 'ticket', p_ticket_id::text, null,
    jsonb_build_object('escalation_id', v_id));
end $$;

-- The admin assigns a waiting escalation by hand (§12.3), or moves an accepted one to another
-- engineer (§12.4, §12.6): the stage and the history stay as they are. Moving needs a reason.
create function public.admin_assign_engineer(p_ticket_id uuid, p_engineer_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_engineer_id and p.role = 'engineer' and p.is_active)
     or p_engineer_id = t.primary_engineer_id then
    perform public.raise_app_error('invalid_engineer');
  end if;

  if t.status = 'escalated' then
    update public.escalations
    set status = 'manually_assigned', engineer_id = p_engineer_id, claimed_at = now()
    where ticket_id = t.id and status = 'pending';
    perform public.assign_engineer_internal(t.id, p_engineer_id, 'escalation_manual', auth.uid(), v_reason);
    perform set_config('app.status_reason', coalesce(v_reason, ''), true);
    update public.tickets
    set status = 'eng_assigned', primary_engineer_id = p_engineer_id, eng_assigned_at = now()
    where id = t.id;
    perform set_config('app.status_reason', '', true);
  elsif t.status in ('eng_assigned', 'eng_on_the_way', 'eng_started') then
    if length(coalesce(v_reason, '')) < 3 then
      perform public.raise_app_error('invalid_reason');
    end if;
    perform public.assign_engineer_internal(t.id, p_engineer_id, 'escalation_manual', auth.uid(), v_reason);
    update public.tickets set primary_engineer_id = p_engineer_id where id = t.id;
  else
    perform public.raise_app_error('invalid_transition');
  end if;

  perform public.write_audit(auth.uid(), 'engineer_assigned', 'ticket', t.id::text,
    jsonb_build_object('engineer_id', t.primary_engineer_id, 'status', t.status),
    jsonb_build_object('engineer_id', p_engineer_id, 'reason', v_reason));
end $$;

-- ---------------------------------------------------------------------------
-- Helper engineer (§12.5)
-- ---------------------------------------------------------------------------
create function public.request_helper(p_ticket_id uuid, p_helper_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
begin
  perform public.assert_writable();
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found or public.current_app_role() is distinct from 'engineer' or t.primary_engineer_id is distinct from auth.uid() then
    perform public.raise_app_error('not_found');
  end if;
  if t.status <> 'eng_started' then
    perform public.raise_app_error('helper_not_allowed');
  end if;
  if p_helper_id = auth.uid()
     or not exists (select 1 from public.profiles p where p.id = p_helper_id and p.role = 'engineer' and p.is_active) then
    perform public.raise_app_error('invalid_engineer');
  end if;
  begin
    insert into public.engineer_support_requests (ticket_id, primary_engineer_id, helper_engineer_id)
    values (t.id, auth.uid(), p_helper_id);
  exception when unique_violation then
    perform public.raise_app_error('helper_exists');
  end;
  perform public.write_audit(auth.uid(), 'helper_requested', 'ticket', t.id::text, null,
    jsonb_build_object('helper_id', p_helper_id));
end $$;

create function public.respond_helper(p_request_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.engineer_support_requests;
begin
  perform public.assert_writable();
  select * into r from public.engineer_support_requests where id = p_request_id for update;
  if not found or r.helper_engineer_id is distinct from auth.uid() or r.status <> 'pending' then
    perform public.raise_app_error('not_found');
  end if;
  update public.engineer_support_requests
  set status = case when p_accept then 'accepted' else 'rejected' end::public.helper_status, responded_at = now()
  where id = r.id;
  perform public.write_audit(auth.uid(), case when p_accept then 'helper_accepted' else 'helper_rejected' end,
    'ticket', r.ticket_id::text, null, jsonb_build_object('request_id', r.id));
end $$;

-- The primary withdraws a request or ends the help, always with a reason.
create function public.cancel_helper(p_request_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.engineer_support_requests;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_writable();
  select * into r from public.engineer_support_requests where id = p_request_id for update;
  if not found or r.status not in ('pending', 'accepted')
     or not exists (select 1 from public.tickets t where t.id = r.ticket_id and t.primary_engineer_id = auth.uid()) then
    perform public.raise_app_error('not_found');
  end if;
  if length(v_reason) not between 3 and 500 then
    perform public.raise_app_error('invalid_reason');
  end if;
  update public.engineer_support_requests
  set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason
  where id = r.id;
  perform public.write_audit(auth.uid(), 'helper_cancelled', 'ticket', r.ticket_id::text, null,
    jsonb_build_object('request_id', r.id, 'reason', v_reason));
end $$;

-- ---------------------------------------------------------------------------
-- Contact (OPN-09, PERMISSIONS_RLS §2.1): whoever works on the ticket now.
-- ---------------------------------------------------------------------------
create or replace function public.get_ticket_contact(p_ticket_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name', p.full_name, 'phone', p.phone)
  from public.tickets t
  join public.profiles p on p.id = t.reporter_id
  where t.id = p_ticket_id
    and (public.is_admin()
         or (public.current_app_role() = 'technician' and t.assigned_technician_id = auth.uid()
             and t.status in ('assigned', 'accepted', 'on_the_way', 'started'))
         or (public.current_app_role() = 'engineer'
             and t.status in ('eng_assigned', 'eng_on_the_way', 'eng_started')
             and (t.primary_engineer_id = auth.uid() or public.is_ticket_helper(t.id, auth.uid()))))
$$;

-- Engineers for the admin's assign form and the primary's helper form.
create function public.list_engineers()
returns table (id uuid, full_name text, active_escalations integer)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.full_name,
         (select count(*)::integer from public.tickets t
          where t.primary_engineer_id = p.id and t.status in ('eng_assigned', 'eng_on_the_way', 'eng_started'))
  from public.profiles p
  where p.role = 'engineer' and p.is_active and public.current_app_role() in ('super_admin', 'engineer')
  order by p.full_name
$$;

-- ---------------------------------------------------------------------------
-- Reopen (IMP-02): back to the same technician, also after an escalation.
-- ---------------------------------------------------------------------------
create or replace function public.reopen_ticket(p_ticket_id uuid, p_reason text) returns void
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

  -- The engineers' part ends with the closing; a new escalation starts afresh.
  update public.assignments set ended_at = clock_timestamp(), end_reason = 'reopen'
  where ticket_id = t.id and assignee_role = 'engineer' and ended_at is null;
  update public.engineer_support_requests set status = 'cancelled', cancelled_at = now(), cancel_reason = 'أُعيد فتح البلاغ'
  where ticket_id = t.id and status in ('pending', 'accepted');

  v_tech_active := exists (select 1 from public.profiles p
                           where p.id = t.assigned_technician_id and p.role = 'technician' and p.is_active);
  perform set_config('app.status_override', 'on', true);
  update public.tickets
  set closed_at = null, closed_by = null, reopened_count = reopened_count + 1,
      primary_engineer_id = null, escalated_at = null, eng_assigned_at = null,
      eng_on_the_way_at = null, eng_started_at = null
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

-- ---------------------------------------------------------------------------
-- Escalation alert (§12.3, IMP-03): 10 working minutes waiting, flagged once. No engineer is
-- assigned automatically. The notification itself comes with Phase 6.
-- ---------------------------------------------------------------------------
create function public.run_escalation_alerts(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  with late as (
    update public.escalations
    set alert_sent_at = p_now
    where status = 'pending' and alert_sent_at is null
      and public.working_minutes(created_at, p_now) >= 10
    returning id, ticket_id
  ), audited as (
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
    select null, 'escalation_alert', 'ticket', ticket_id::text, jsonb_build_object('escalation_id', id)
    from late
    returning 1
  )
  select count(*) into v_count from audited;
  return v_count;
end $$;

select cron.schedule('escalation-alerts', '* * * * *', $$select public.run_escalation_alerts()$$);

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.is_ticket_helper, public.assign_engineer_internal, public.run_escalation_alerts
  from public, anon, authenticated;
grant execute on function public.is_ticket_helper to authenticated;
revoke execute on function public.escalate_ticket, public.claim_escalation, public.admin_assign_engineer,
  public.request_helper, public.respond_helper, public.cancel_helper, public.list_engineers from public, anon;
grant execute on function public.escalate_ticket, public.claim_escalation, public.admin_assign_engineer,
  public.request_helper, public.respond_helper, public.cancel_helper, public.list_engineers to authenticated;
