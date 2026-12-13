-- Phase 3: tickets (Planning §7–§10, DATABASE_ERD §3.3–3.4, PERMISSIONS_RLS §2.1, §3, §4).
-- Reporters never read the tickets table: they open one ticket at a time by its number
-- through get_my_ticket(), which checks ownership (Planning §8.9, §14.4).
-- Every write goes through the functions below. Status changes are checked by a trigger,
-- so no function (now or in later phases) can skip a step (Planning §10).

create type public.ticket_status as enum (
  'new', 'assigned', 'accepted', 'on_the_way', 'started',
  'escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started',
  'closed', 'cancelled'
);
create type public.ticket_priority as enum ('urgent', 'normal');
create type public.queued_reason as enum ('no_technician', 'outside_hours', 'closure');

-- ---------------------------------------------------------------------------
-- Issue categories (Planning §7, OPN-15)
-- ---------------------------------------------------------------------------
create table public.issue_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 2 and 100),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- The list approved on 2026-12-13 (DECISIONS_FINAL §6). No "other" category.
insert into public.issue_categories (name, sort_order) values
  ('جهاز الكمبيوتر', 1),
  ('الطابعة والماسح الضوئي', 2),
  ('الشبكة والإنترنت', 3),
  ('جهاز العرض (البروجيكتور) والشاشات', 4),
  ('السبورة الذكية', 5),
  ('الصوتيات والميكروفونات', 6);

-- ---------------------------------------------------------------------------
-- Tickets
-- ---------------------------------------------------------------------------
create table public.ticket_counters (
  year integer primary key,
  last_seq integer not null
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique,
  year integer not null,
  seq integer not null,
  reporter_id uuid not null references public.profiles (id),
  created_by_id uuid not null references public.profiles (id),
  location_id uuid not null references public.locations (id),
  building_name_snap text not null,
  floor_name_snap text not null,
  location_name_snap text not null,
  priority public.ticket_priority not null,
  priority_changed_by uuid references public.profiles (id),
  priority_reason text,
  description text check (description is null or length(description) between 1 and 2000),
  status public.ticket_status not null default 'new',
  queued_reason public.queued_reason,
  assigned_technician_id uuid references public.profiles (id),
  primary_engineer_id uuid references public.profiles (id),
  assigned_at timestamptz,
  response_alert_sent_at timestamptz,
  accepted_at timestamptz,
  on_the_way_at timestamptz,
  started_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles (id),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id),
  cancel_reason text,
  reopened_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (year, seq),
  constraint cancel_reason_required
    check (status <> 'cancelled' or length(btrim(coalesce(cancel_reason, ''))) >= 3)
);
create index tickets_status_idx on public.tickets (status);
create index tickets_technician_idx on public.tickets (assigned_technician_id, status);
create index tickets_engineer_idx on public.tickets (primary_engineer_id);
create index tickets_reporter_idx on public.tickets (reporter_id);
create index tickets_location_idx on public.tickets (location_id);
create index tickets_created_idx on public.tickets (created_at desc);

-- One row per issue in a ticket (Planning §8.4).
create table public.ticket_issue_items (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  category_id uuid not null references public.issue_categories (id),
  category_name_snap text not null,
  -- Copy of the ticket's location, for the duplicate index below.
  location_id uuid not null references public.locations (id),
  is_open boolean not null default true,
  unique (ticket_id, category_id)
);
-- The heart of duplicate prevention (Planning §8.5): one open issue per place and category.
create unique index ticket_issue_items_open_unique
  on public.ticket_issue_items (location_id, category_id) where is_open;

-- Every status change: who, when, from, to (Planning §10). Written by a trigger only.
create table public.status_history (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets (id),
  from_status public.ticket_status,
  to_status public.ticket_status not null,
  actor_id uuid references public.profiles (id),
  is_override boolean not null default false,
  reason text,
  created_at timestamptz not null default clock_timestamp()
);
create index status_history_ticket_idx on public.status_history (ticket_id, created_at);

-- Reporter clarifications (Planning §8.8): separate messages, never replace the description.
create table public.reporter_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  author_id uuid not null references public.profiles (id),
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp()
);
create index reporter_messages_ticket_idx on public.reporter_messages (ticket_id, created_at);

-- Description edits (CON-09): shown in the timeline.
create table public.description_revisions (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets (id),
  old_description text,
  new_description text,
  edited_by uuid not null references public.profiles (id),
  created_at timestamptz not null default clock_timestamp()
);
create index description_revisions_ticket_idx on public.description_revisions (ticket_id, created_at);

-- ---------------------------------------------------------------------------
-- Status rules
-- ---------------------------------------------------------------------------
-- Before "started work" the reporter may still edit, clarify and cancel (Planning §8.7–§9).
create function public.ticket_before_work(p_status public.ticket_status) returns boolean
language sql immutable set search_path = ''
as $$ select p_status in ('new', 'assigned', 'accepted', 'on_the_way') $$;

-- One step at a time (Planning §10, §12). Later phases may add steps here (create or replace).
create function public.ticket_transition_allowed(p_from public.ticket_status, p_to public.ticket_status)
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
    ('eng_started', 'closed')
  )
  or (p_to = 'cancelled' and public.ticket_before_work(p_from))
$$;

-- Guards every update, whoever makes it. Only the admin functions may override, by setting
-- app.status_override for their own transaction (Planning §10: "Super Admin Override").
create function public.tickets_guard() returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_override boolean := coalesce(current_setting('app.status_override', true), '') = 'on';
begin
  if (new.ticket_number, new.year, new.seq, new.reporter_id, new.created_by_id, new.created_at)
     is distinct from (old.ticket_number, old.year, old.seq, old.reporter_id, old.created_by_id, old.created_at) then
    perform public.raise_app_error('not_authorized');
  end if;
  if old.status in ('closed', 'cancelled') and not v_override then
    perform public.raise_app_error('ticket_locked');
  end if;
  if new.status is distinct from old.status and not v_override
     and not public.ticket_transition_allowed(old.status, new.status) then
    perform public.raise_app_error('invalid_transition');
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger tickets_guard before update on public.tickets
  for each row execute function public.tickets_guard();

-- Writes the status history and closes the issue items with the ticket (Planning §8.4).
create function public.tickets_status_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.status_history (ticket_id, from_status, to_status, actor_id, is_override, reason)
    values (
      new.id,
      case when tg_op = 'UPDATE' then old.status end,
      new.status,
      auth.uid(),
      coalesce(current_setting('app.status_override', true), '') = 'on',
      nullif(current_setting('app.status_reason', true), '')
    );
  end if;
  if new.status in ('closed', 'cancelled') then
    update public.ticket_issue_items set is_open = false where ticket_id = new.id and is_open;
  end if;
  return null;
end $$;

create trigger tickets_status_changed after insert or update of status on public.tickets
  for each row execute function public.tickets_status_changed();

-- ---------------------------------------------------------------------------
-- Visibility (PERMISSIONS_RLS §3). Reporters: none here, see get_my_ticket().
-- Later phases widen it (technician history, escalations) with create or replace.
-- ---------------------------------------------------------------------------
create function public.can_view_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tickets t
    where t.id = p_ticket_id
      and case public.current_app_role()
        when 'super_admin' then true
        when 'engineer' then t.status not in ('closed', 'cancelled') or t.primary_engineer_id = auth.uid()
        when 'technician' then t.assigned_technician_id = auth.uid()
        else false
      end
  )
$$;

alter table public.issue_categories enable row level security;
alter table public.ticket_counters enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_issue_items enable row level security;
alter table public.status_history enable row level security;
alter table public.reporter_messages enable row level security;
alter table public.description_revisions enable row level security;

revoke all on public.issue_categories, public.ticket_counters, public.tickets, public.ticket_issue_items,
  public.status_history, public.reporter_messages, public.description_revisions from anon, authenticated;
grant select on public.issue_categories, public.tickets, public.ticket_issue_items,
  public.status_history, public.reporter_messages, public.description_revisions to authenticated;

create policy issue_categories_read on public.issue_categories for select to authenticated
  using (public.current_app_role() is not null);

create policy tickets_read on public.tickets for select to authenticated
  using (case (select public.current_app_role())
    when 'super_admin' then true
    when 'engineer' then status not in ('closed', 'cancelled') or primary_engineer_id = (select auth.uid())
    when 'technician' then assigned_technician_id = (select auth.uid())
    else false
  end);
create policy ticket_issue_items_read on public.ticket_issue_items for select to authenticated
  using (public.can_view_ticket(ticket_id));
create policy status_history_read on public.status_history for select to authenticated
  using (public.can_view_ticket(ticket_id));
create policy reporter_messages_read on public.reporter_messages for select to authenticated
  using (public.can_view_ticket(ticket_id));
create policy description_revisions_read on public.description_revisions for select to authenticated
  using (public.can_view_ticket(ticket_id));

-- ---------------------------------------------------------------------------
-- Create (Planning §8.1–§8.6, OPN-01, OPN-03)
-- ---------------------------------------------------------------------------
-- Returns {ticket_id, ticket_number, duplicates: [{category_id, category_name, ticket_number}]}.
-- ticket_number is null when every chosen issue is already open at this place.
create function public.create_ticket(
  p_location_id uuid, p_category_ids uuid[], p_description text default null, p_reporter_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.app_role := public.current_app_role();
  v_reporter uuid;
  v_loc record;
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_cats uuid[];
  v_new uuid[];
  v_dups jsonb;
  v_year integer;
  v_seq integer;
  v_number text;
  v_id uuid;
begin
  perform public.assert_writable();

  -- Reporter: only for themself. Admin: on behalf of an active reporter (OPN-03). Nobody else.
  if v_role = 'reporter' then
    if p_reporter_id is not null and p_reporter_id <> auth.uid() then
      perform public.raise_app_error('not_authorized');
    end if;
    v_reporter := auth.uid();
  elsif v_role = 'super_admin' then
    if not exists (select 1 from public.profiles p where p.id = p_reporter_id and p.role = 'reporter' and p.is_active) then
      perform public.raise_app_error('invalid_reporter');
    end if;
    v_reporter := p_reporter_id;
  else
    perform public.raise_app_error('not_authorized');
  end if;

  select l.id, l.name, l.type, f.name as floor_name, b.name as building_name into v_loc
  from public.locations l
  join public.floors f on f.id = l.floor_id
  join public.buildings b on b.id = f.building_id
  where l.id = p_location_id and l.is_active and f.is_active and b.is_active;
  if not found then
    perform public.raise_app_error('invalid_location');
  end if;

  if v_desc is not null and length(v_desc) > 2000 then
    perform public.raise_app_error('invalid_description');
  end if;

  -- At least one category, all active (Planning §6.2: the category is mandatory).
  select array_agg(distinct c) into v_cats from unnest(coalesce(p_category_ids, '{}')) as c where c is not null;
  if v_cats is null
     or (select count(*) from public.issue_categories ic where ic.id = any (v_cats) and ic.is_active) <> cardinality(v_cats) then
    perform public.raise_app_error('invalid_categories');
  end if;

  -- One creator per place at a time: a second request waits, then sees the first one's issues.
  -- The unique index on open issues is the last line of defence.
  perform pg_advisory_xact_lock(hashtext('ticket_location:' || p_location_id::text));

  select coalesce(jsonb_agg(jsonb_build_object(
           'category_id', i.category_id, 'category_name', ic.name, 'ticket_number', t.ticket_number)
           order by ic.sort_order), '[]'::jsonb)
  into v_dups
  from public.ticket_issue_items i
  join public.tickets t on t.id = i.ticket_id
  join public.issue_categories ic on ic.id = i.category_id
  where i.location_id = p_location_id and i.is_open and i.category_id = any (v_cats);

  select array_agg(c) into v_new
  from unnest(v_cats) as c
  where not exists (
    select 1 from public.ticket_issue_items i where i.location_id = p_location_id and i.is_open and i.category_id = c
  );

  if v_new is null then
    return jsonb_build_object('ticket_id', null, 'ticket_number', null, 'duplicates', v_dups);
  end if;

  -- ZNU-YYYY-000001, restarting every year (Cairo time). The row lock makes it atomic (Planning §8.3).
  v_year := extract(year from now() at time zone 'Africa/Cairo')::integer;
  insert into public.ticket_counters as tc (year, last_seq) values (v_year, 1)
  on conflict (year) do update set last_seq = tc.last_seq + 1
  returning last_seq into v_seq;
  v_number := 'ZNU-' || v_year || '-' || case when v_seq < 1000000 then lpad(v_seq::text, 6, '0') else v_seq::text end;

  insert into public.tickets (
    ticket_number, year, seq, reporter_id, created_by_id, location_id,
    building_name_snap, floor_name_snap, location_name_snap, priority, description
  ) values (
    v_number, v_year, v_seq, v_reporter, auth.uid(), p_location_id,
    v_loc.building_name, v_loc.floor_name, v_loc.name,
    -- Halls, auditoriums and labs are urgent by default (Planning §8.6, OPN-01).
    case when v_loc.type in ('lecture_hall', 'auditorium', 'lab') then 'urgent' else 'normal' end::public.ticket_priority,
    v_desc
  ) returning id into v_id;

  insert into public.ticket_issue_items (ticket_id, category_id, category_name_snap, location_id)
  select v_id, ic.id, ic.name, p_location_id from public.issue_categories ic where ic.id = any (v_new);

  perform public.write_audit(auth.uid(), 'ticket_created', 'ticket', v_id::text, null, jsonb_build_object(
    'ticket_number', v_number, 'reporter_id', v_reporter, 'location_id', p_location_id,
    'categories', to_jsonb(v_new), 'on_behalf', v_reporter <> auth.uid()));

  return jsonb_build_object('ticket_id', v_id, 'ticket_number', v_number, 'duplicates', v_dups);
end $$;

-- ---------------------------------------------------------------------------
-- Changes by the reporter (before work starts) or the admin
-- ---------------------------------------------------------------------------
-- Locks the ticket and checks the caller may change it. Unknown and foreign tickets look the same.
create function public.lock_ticket_for_change(p_ticket_id uuid) returns public.tickets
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
  if not public.is_admin() and not public.ticket_before_work(t.status) then
    perform public.raise_app_error('ticket_locked');
  end if;
  return t;
end $$;

-- Planning §8.7, CON-09. The admin may also edit a closed ticket (Planning §10), with audit.
create function public.update_ticket_description(p_ticket_id uuid, p_description text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets := public.lock_ticket_for_change(p_ticket_id);
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if v_desc is not null and length(v_desc) > 2000 then
    perform public.raise_app_error('invalid_description');
  end if;
  if v_desc is not distinct from t.description then
    return;
  end if;
  if t.status in ('closed', 'cancelled') then
    perform set_config('app.status_override', 'on', true);
  end if;
  update public.tickets set description = v_desc where id = t.id;
  perform set_config('app.status_override', '', true);
  insert into public.description_revisions (ticket_id, old_description, new_description, edited_by)
  values (t.id, t.description, v_desc, auth.uid());
  perform public.write_audit(auth.uid(), 'ticket_description_updated', 'ticket', t.id::text,
    jsonb_build_object('description', t.description), jsonb_build_object('description', v_desc));
end $$;

-- Planning §8.8: never after work starts or after closing.
create function public.add_ticket_clarification(p_ticket_id uuid, p_body text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets := public.lock_ticket_for_change(p_ticket_id);
  v_body text := btrim(coalesce(p_body, ''));
begin
  if t.status in ('closed', 'cancelled') then
    perform public.raise_app_error('ticket_locked');
  end if;
  if length(v_body) not between 1 and 1000 then
    perform public.raise_app_error('invalid_message');
  end if;
  insert into public.reporter_messages (ticket_id, author_id, body) values (t.id, auth.uid(), v_body);
  perform public.write_audit(auth.uid(), 'ticket_clarification_added', 'ticket', t.id::text, null,
    jsonb_build_object('body', v_body));
end $$;

-- Planning §9. The whole ticket and all its issues; kept, never deleted.
-- The admin may cancel at any open stage (PERMISSIONS_RLS §2.1), as an override after work starts.
create function public.cancel_ticket(p_ticket_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets := public.lock_ticket_for_change(p_ticket_id);
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if t.status in ('closed', 'cancelled') then
    perform public.raise_app_error('ticket_locked');
  end if;
  if length(v_reason) not between 3 and 500 then
    perform public.raise_app_error('invalid_reason');
  end if;
  if not public.ticket_before_work(t.status) then
    perform set_config('app.status_override', 'on', true);
  end if;
  perform set_config('app.status_reason', v_reason, true);
  update public.tickets
  set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = t.id;
  perform set_config('app.status_override', '', true);
  perform set_config('app.status_reason', '', true);
  perform public.write_audit(auth.uid(), 'ticket_cancelled', 'ticket', t.id::text,
    jsonb_build_object('status', t.status), jsonb_build_object('status', 'cancelled', 'reason', v_reason));
end $$;

-- OPN-02: the admin changes the priority with a reason.
create function public.admin_set_ticket_priority(p_ticket_id uuid, p_priority public.ticket_priority, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tickets;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  select * into t from public.tickets where id = p_ticket_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  if t.status in ('closed', 'cancelled') then
    perform public.raise_app_error('ticket_locked');
  end if;
  if length(v_reason) not between 3 and 500 then
    perform public.raise_app_error('invalid_reason');
  end if;
  if p_priority is null or p_priority = t.priority then
    return;
  end if;
  update public.tickets
  set priority = p_priority, priority_changed_by = auth.uid(), priority_reason = v_reason
  where id = t.id;
  perform public.write_audit(auth.uid(), 'ticket_priority_changed', 'ticket', t.id::text,
    jsonb_build_object('priority', t.priority), jsonb_build_object('priority', p_priority, 'reason', v_reason));
end $$;

-- ---------------------------------------------------------------------------
-- Reporter tracking (Planning §14.4, DSN-04)
-- ---------------------------------------------------------------------------
-- Status as the reporter sees it: escalation never shows, it stays "started".
create function public.reporter_status(p_status public.ticket_status) returns text
language sql immutable set search_path = ''
as $$
  select case when p_status in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started')
    then 'started' else p_status::text end
$$;

-- One ticket by its number, only for its reporter. Anything else returns null, exactly like
-- a number that does not exist. No phones, emails, internal notes or escalation details.
create function public.get_my_ticket(p_number text) returns jsonb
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
    'can_change', public.ticket_before_work(t.status),
    'technician', (select p.full_name from public.profiles p where p.id = t.assigned_technician_id),
    'categories', (select coalesce(jsonb_agg(i.category_name_snap order by i.category_name_snap), '[]'::jsonb)
                   from public.ticket_issue_items i where i.ticket_id = t.id),
    'timeline', (
      select coalesce(jsonb_agg(e.item order by e.at), '[]'::jsonb) from (
        -- Status steps, without the escalation steps (they happen after "started").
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
revoke execute on function public.ticket_before_work, public.ticket_transition_allowed, public.tickets_guard,
  public.tickets_status_changed, public.lock_ticket_for_change, public.reporter_status from public, anon, authenticated;
revoke execute on function public.can_view_ticket, public.create_ticket, public.update_ticket_description,
  public.add_ticket_clarification, public.cancel_ticket, public.admin_set_ticket_priority, public.get_my_ticket
  from public, anon;
grant execute on function public.can_view_ticket, public.create_ticket, public.update_ticket_description,
  public.add_ticket_clarification, public.cancel_ticket, public.admin_set_ticket_priority, public.get_my_ticket
  to authenticated;
