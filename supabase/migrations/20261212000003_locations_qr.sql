-- Phase 2: buildings, floors, locations and QR codes (Planning §6, DATABASE_ERD §3.2).
-- Reads: every active user (they pick locations when reporting). QR tokens: admin and
-- engineer only; everybody else resolves one token at a time through resolve_qr().
-- Writes: only through the functions below (admin and engineer, Planning §6.3).

create type public.building_type as enum ('administrative', 'educational');
create type public.location_type as enum ('lecture_hall', 'auditorium', 'lab', 'room', 'office', 'workstation');

create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  -- Printed inside every QR code of the building, so it never changes after creation.
  code text not null unique check (code ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null unique check (length(btrim(name)) between 2 and 200),
  type public.building_type not null,
  org_unit_id uuid references public.org_units (id),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.floors (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings (id),
  name text not null check (length(btrim(name)) between 1 and 100),
  level integer not null default 0 check (level between -10 and 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (building_id, name)
);
create index floors_building_idx on public.floors (building_id);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  floor_id uuid not null references public.floors (id),
  name text not null check (length(btrim(name)) between 1 and 200),
  type public.location_type not null,
  -- Administrative workstations only (Planning §6.1). Never printed on the label.
  workstation_user_id uuid references public.profiles (id),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workstation_user_only_for_workstations
    check (workstation_user_id is null or type = 'workstation')
);
create index locations_floor_idx on public.locations (floor_id);

create table public.qr_codes (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null unique references public.locations (id),
  -- Printed under the QR (DSN-06), e.g. ZNU-QR-ENG-204. Fixed once created.
  code text not null unique check (code ~ '^ZNU-QR-[A-Z][A-Z0-9]{1,9}-[A-Z0-9][A-Z0-9-]{0,15}$'),
  -- In the QR link /r/{token}. Random, so codes cannot be guessed or listed (SECURITY_PLAN T4).
  token text not null unique default translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create trigger buildings_touch before update on public.buildings
  for each row execute function public.touch_updated_at();
create trigger locations_touch before update on public.locations
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges and RLS
-- ---------------------------------------------------------------------------
alter table public.buildings enable row level security;
alter table public.floors enable row level security;
alter table public.locations enable row level security;
alter table public.qr_codes enable row level security;

revoke all on public.buildings, public.floors, public.locations, public.qr_codes from anon, authenticated;
grant select on public.buildings, public.floors, public.qr_codes to authenticated;
-- Column grant: the workstation user is visible to admin/engineer only, through admin_list_locations().
grant select (id, floor_id, name, type, is_active, created_at, updated_at) on public.locations to authenticated;

create policy buildings_read on public.buildings for select to authenticated
  using (public.current_app_role() is not null);
create policy floors_read on public.floors for select to authenticated
  using (public.current_app_role() is not null);
create policy locations_read on public.locations for select to authenticated
  using (public.current_app_role() is not null);
create policy qr_codes_read on public.qr_codes for select to authenticated
  using (public.current_app_role() in ('super_admin', 'engineer'));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.assert_location_manager() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.assert_writable();
  if public.current_app_role() not in ('super_admin', 'engineer') then
    perform public.raise_app_error('not_authorized');
  end if;
end $$;

-- Next free number for a building: 001, 002, ... skipping codes typed by hand.
create function public.next_location_suffix(p_building_id uuid, p_building_code text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
begin
  select coalesce(max(substring(q.code from '-([0-9]+)$')::integer), 0) + 1 into v_n
  from public.qr_codes q
  join public.locations l on l.id = q.location_id
  join public.floors f on f.id = l.floor_id
  where f.building_id = p_building_id
    and q.code ~ ('^ZNU-QR-' || p_building_code || '-[0-9]+$');
  return lpad(v_n::text, 3, '0');
end $$;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------
create function public.save_building(
  p_id uuid, p_code text, p_name text, p_type public.building_type, p_org_unit_id uuid, p_is_active boolean
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_location_manager();
  if p_org_unit_id is not null and not exists (select 1 from public.org_units where id = p_org_unit_id) then
    perform public.raise_app_error('invalid_org_unit');
  end if;
  if p_id is null then
    insert into public.buildings (code, name, type, org_unit_id, is_active, created_by)
    values (upper(btrim(p_code)), btrim(p_name), p_type, p_org_unit_id, p_is_active, auth.uid())
    returning id into v_id;
    perform public.write_audit(auth.uid(), 'building_created', 'building', v_id::text, null,
      jsonb_build_object('code', upper(btrim(p_code)), 'name', btrim(p_name), 'type', p_type));
  else
    -- The code is ignored on update: it is printed on every label of the building.
    update public.buildings
      set name = btrim(p_name), type = p_type, org_unit_id = p_org_unit_id, is_active = p_is_active
      where id = p_id returning id into v_id;
    if v_id is null then
      perform public.raise_app_error('not_found');
    end if;
    perform public.write_audit(auth.uid(), 'building_updated', 'building', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'type', p_type, 'is_active', p_is_active));
  end if;
  return v_id;
end $$;

create function public.save_floor(
  p_id uuid, p_building_id uuid, p_name text, p_level integer, p_is_active boolean
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_location_manager();
  if p_id is null then
    if not exists (select 1 from public.buildings where id = p_building_id) then
      perform public.raise_app_error('not_found');
    end if;
    insert into public.floors (building_id, name, level, is_active)
    values (p_building_id, btrim(p_name), p_level, p_is_active)
    returning id into v_id;
    perform public.write_audit(auth.uid(), 'floor_created', 'floor', v_id::text, null,
      jsonb_build_object('building_id', p_building_id, 'name', btrim(p_name), 'level', p_level));
  else
    update public.floors set name = btrim(p_name), level = p_level, is_active = p_is_active
      where id = p_id returning id into v_id;
    if v_id is null then
      perform public.raise_app_error('not_found');
    end if;
    perform public.write_audit(auth.uid(), 'floor_updated', 'floor', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'level', p_level, 'is_active', p_is_active));
  end if;
  return v_id;
end $$;

-- Single or bulk creation (Planning §6.4). p_items: [{"name": "...", "code": "204"}, ...].
-- An empty code gets the next number. All or nothing: a duplicate code stops the batch.
create function public.create_locations(p_floor_id uuid, p_type public.location_type, p_items jsonb)
returns table (location_id uuid, code text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_building_id uuid;
  v_building_code text;
  v_item jsonb;
  v_name text;
  v_suffix text;
  v_code text;
  v_loc uuid;
begin
  perform public.assert_location_manager();
  select b.id, b.code into v_building_id, v_building_code
  from public.floors f join public.buildings b on b.id = f.building_id
  where f.id = p_floor_id;
  if v_building_id is null then
    perform public.raise_app_error('not_found');
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    perform public.raise_app_error('invalid_items');
  end if;

  -- One writer per building at a time, so automatic numbers never collide.
  perform pg_advisory_xact_lock(hashtext('location_codes:' || v_building_id::text));

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_name := btrim(coalesce(v_item ->> 'name', ''));
    v_suffix := upper(btrim(coalesce(v_item ->> 'code', '')));
    if v_name = '' then
      perform public.raise_app_error('invalid_items');
    end if;
    if v_suffix = '' then
      v_suffix := public.next_location_suffix(v_building_id, v_building_code);
    elsif v_suffix !~ '^[A-Z0-9][A-Z0-9-]{0,15}$' then
      raise exception using errcode = 'P0001', message = 'invalid_code', detail = v_suffix;
    end if;
    v_code := 'ZNU-QR-' || v_building_code || '-' || v_suffix;
    if exists (select 1 from public.qr_codes q where q.code = v_code) then
      raise exception using errcode = 'P0001', message = 'code_taken', detail = v_code;
    end if;

    insert into public.locations (floor_id, name, type, created_by)
    values (p_floor_id, v_name, p_type, auth.uid()) returning id into v_loc;
    insert into public.qr_codes (location_id, code) values (v_loc, v_code);
    perform public.write_audit(auth.uid(), 'location_created', 'location', v_loc::text, null,
      jsonb_build_object('name', v_name, 'type', p_type, 'code', v_code));

    location_id := v_loc;
    code := v_code;
    return next;
  end loop;
end $$;

-- Renaming or moving a location keeps its QR code and link (Planning §6.4).
-- Archive instead of delete: tickets keep pointing at it.
create function public.update_location(
  p_id uuid, p_name text, p_type public.location_type, p_floor_id uuid,
  p_workstation_user_id uuid, p_is_active boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.locations;
begin
  perform public.assert_location_manager();
  select * into v_old from public.locations where id = p_id;
  if v_old.id is null then
    perform public.raise_app_error('not_found');
  end if;
  -- A location may move between floors of its own building only: its code names the building.
  if p_floor_id <> v_old.floor_id and (select building_id from public.floors where id = p_floor_id)
       is distinct from (select building_id from public.floors where id = v_old.floor_id) then
    perform public.raise_app_error('invalid_floor');
  end if;
  if p_workstation_user_id is not null and (p_type <> 'workstation'
       or not exists (select 1 from public.profiles where id = p_workstation_user_id and is_active)) then
    perform public.raise_app_error('invalid_workstation_user');
  end if;

  update public.locations
    set name = btrim(p_name), type = p_type, floor_id = p_floor_id,
        workstation_user_id = p_workstation_user_id, is_active = p_is_active
    where id = p_id;
  perform public.write_audit(auth.uid(), 'location_updated', 'location', p_id::text,
    jsonb_build_object('name', v_old.name, 'type', v_old.type, 'floor_id', v_old.floor_id,
      'workstation_user_id', v_old.workstation_user_id, 'is_active', v_old.is_active),
    jsonb_build_object('name', btrim(p_name), 'type', p_type, 'floor_id', p_floor_id,
      'workstation_user_id', p_workstation_user_id, 'is_active', p_is_active));
end $$;

-- ---------------------------------------------------------------------------
-- Reads that need more than RLS
-- ---------------------------------------------------------------------------

-- Admin/engineer list with QR data and the workstation user.
create function public.admin_list_locations(p_building_id uuid)
returns table (
  id uuid, floor_id uuid, floor_name text, floor_level integer, name text, type public.location_type,
  is_active boolean, code text, token text, workstation_user_id uuid, workstation_user_name text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.current_app_role() not in ('super_admin', 'engineer') then
    perform public.raise_app_error('not_authorized');
  end if;
  return query
    select l.id, f.id, f.name, f.level, l.name, l.type, l.is_active, q.code, q.token,
           l.workstation_user_id, p.full_name
    from public.locations l
    join public.floors f on f.id = l.floor_id
    join public.qr_codes q on q.location_id = l.id
    left join public.profiles p on p.id = l.workstation_user_id
    where f.building_id = p_building_id
    order by f.level, f.name, q.code;
end $$;

-- The QR link: one token in, one location out. Archived locations, floors or buildings
-- resolve to nothing, and an unknown token looks exactly the same (no enumeration).
create function public.resolve_qr(p_token text)
returns table (
  location_id uuid, location_name text, location_type public.location_type, code text,
  floor_id uuid, floor_name text, building_id uuid, building_name text, building_type public.building_type
)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.name, l.type, q.code, f.id, f.name, b.id, b.name, b.type
  from public.qr_codes q
  join public.locations l on l.id = q.location_id
  join public.floors f on f.id = l.floor_id
  join public.buildings b on b.id = f.building_id
  where public.current_app_role() is not null
    and q.token = p_token and q.is_active and l.is_active and f.is_active and b.is_active
$$;

revoke execute on function public.assert_location_manager, public.next_location_suffix from public, anon, authenticated;
revoke execute on function public.save_building, public.save_floor, public.create_locations, public.update_location,
  public.admin_list_locations, public.resolve_qr from public, anon;
grant execute on function public.save_building, public.save_floor, public.create_locations, public.update_location,
  public.admin_list_locations, public.resolve_qr to authenticated;
