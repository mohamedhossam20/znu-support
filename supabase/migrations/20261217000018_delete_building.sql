-- LOC-01: the Super Admin deletes a building for good, with its floors, places and QR codes.
-- Old tickets stay and keep the names they were written with (building_name_snap and friends).
-- A place that has tickets keeps its row for them, without a floor: every read of places goes
-- through the floor, so it shows up nowhere. The building's code and name can be used again.

alter table public.locations
  alter column floor_id drop not null,
  add constraint no_floor_is_archived check (floor_id is not null or not is_active);

alter policy locations_read on public.locations
  using ((select public.current_app_role()) is not null and floor_id is not null);

-- What is left of a deleted building is never edited or moved into another one.
create function public.locations_deleted_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform public.raise_app_error('not_found');
  return null;
end $$;
create trigger locations_deleted_guard before update on public.locations
  for each row when (old.floor_id is null and old is distinct from new)
  execute function public.locations_deleted_guard();

-- Nobody can be sent to a place that is gone.
create function public.tickets_reopen_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.locations where id = new.location_id and floor_id is null) then
    perform public.raise_app_error('building_deleted');
  end if;
  return new;
end $$;
create trigger tickets_reopen_guard before update on public.tickets
  for each row when (old.status = 'closed' and (new.status <> 'closed' or new.closed_at is null))
  execute function public.tickets_reopen_guard();

create function public.admin_delete_building(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b public.buildings;
  v_places uuid[];
  v_floors integer;
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  -- The same lock as create_locations(): no place is added while the building goes.
  perform pg_advisory_xact_lock(hashtext('location_codes:' || p_id::text));
  select * into b from public.buildings where id = p_id for update;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  -- Locked, so a ticket being written right now is waited for and counted below.
  perform 1 from public.locations l join public.floors f on f.id = l.floor_id
  where f.building_id = p_id for update of l, f;
  select coalesce(array_agg(l.id), '{}') into v_places
  from public.locations l join public.floors f on f.id = l.floor_id where f.building_id = p_id;
  if exists (select 1 from public.tickets t
             where t.location_id = any (v_places) and t.status not in ('closed', 'cancelled')) then
    perform public.raise_app_error('building_has_open_tickets');
  end if;

  delete from public.qr_codes where location_id = any (v_places);
  delete from public.locations l where l.id = any (v_places)
    and not exists (select 1 from public.tickets t where t.location_id = l.id);
  update public.locations set floor_id = null, is_active = false, workstation_user_id = null
  where id = any (v_places);
  delete from public.floors where building_id = p_id;
  get diagnostics v_floors = row_count;
  delete from public.buildings where id = p_id;

  perform public.write_audit(auth.uid(), 'building_deleted', 'building', p_id::text,
    jsonb_build_object('code', b.code, 'name', b.name, 'type', b.type,
      'floors', v_floors, 'locations', cardinality(v_places)));
end $$;

revoke execute on function public.admin_delete_building, public.locations_deleted_guard, public.tickets_reopen_guard
  from public, anon, authenticated;
grant execute on function public.admin_delete_building to authenticated;
