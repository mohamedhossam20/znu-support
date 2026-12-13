-- Phase 7b: Excel import (Planning §16; IMP-05, IMP-06; OPN-19).
-- Upload -> preview (accepted / duplicate / rejected with the reason) -> explicit confirmation ->
-- insert the accepted rows only. Existing data is never updated or deleted; duplicates are ignored.
-- The file is read and its formats checked by the app; this file decides duplicates and references
-- against the live data, at preview and again at confirmation.

create type public.import_entity as enum ('users', 'places', 'org_units');
create type public.import_status as enum ('preview', 'confirmed', 'cancelled');
create type public.import_row_result as enum ('accepted', 'duplicate', 'rejected');
create type public.import_row_outcome as enum ('inserted', 'ignored', 'failed');

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  entity_type public.import_entity not null,
  file_name text not null check (length(file_name) between 1 and 200),
  uploaded_by uuid not null references public.profiles (id),
  status public.import_status not null default 'preview',
  total_rows integer not null default 0,
  inserted_count integer not null default 0,
  ignored_count integer not null default 0,
  rejected_count integer not null default 0,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index import_batches_uploader_idx on public.import_batches (uploaded_by, created_at desc);

create table public.import_rows (
  batch_id uuid not null references public.import_batches (id) on delete cascade,
  row_number integer not null,
  data jsonb not null,
  result public.import_row_result not null,
  reason text,
  outcome public.import_row_outcome,
  outcome_reason text,
  primary key (batch_id, row_number)
);

alter table public.import_batches enable row level security;
alter table public.import_rows enable row level security;
revoke all on public.import_batches, public.import_rows from anon, authenticated;
grant select on public.import_batches, public.import_rows to authenticated;
-- Super Admin: every batch. Engineer: his own (places only). Writes go through the functions below.
create policy import_batches_read on public.import_batches for select to authenticated
  using (public.is_admin() or (public.is_engineer() and uploaded_by = auth.uid()));
create policy import_rows_read on public.import_rows for select to authenticated
  using (exists (select 1 from public.import_batches b where b.id = batch_id
                 and (public.is_admin() or (public.is_engineer() and b.uploaded_by = auth.uid()))));

-- Who may import what (§16.1).
create function public.assert_can_import(p_entity public.import_entity) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_admin() or (p_entity = 'places' and public.is_engineer())) then
    perform public.raise_app_error('not_authorized');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Classification of one row against the live data and the rows before it in the batch.
-- Returns (result, reason). Reasons are shown to the user as they are.
-- ---------------------------------------------------------------------------
create function public.import_classify(p_batch uuid, p_entity public.import_entity, d jsonb)
returns table (result public.import_row_result, reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_bld public.buildings;
  v_code text;
  v_floor uuid;
  v_role public.app_role;
begin
  if p_entity = 'org_units' then
    if exists (select 1 from public.org_units where lower(name) = lower(d ->> 'name')) then
      return query select 'duplicate'::public.import_row_result, 'الكلية أو الإدارة موجودة بالفعل.';
      return;
    end if;
    if exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
               and lower(r.data ->> 'name') = lower(d ->> 'name')) then
      return query select 'duplicate'::public.import_row_result, 'مكرر في نفس الملف.';
      return;
    end if;

  elsif p_entity = 'users' then
    if exists (select 1 from public.profiles where email = (d ->> 'email')::extensions.citext)
       or exists (select 1 from auth.users where lower(email) = lower(d ->> 'email')) then
      return query select 'duplicate'::public.import_row_result, 'يوجد حساب بنفس البريد الإلكتروني.';
      return;
    end if;
    if exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
               and lower(r.data ->> 'email') = lower(d ->> 'email')) then
      return query select 'duplicate'::public.import_row_result, 'البريد مكرر في نفس الملف.';
      return;
    end if;
    v_role := (d ->> 'role')::public.app_role;
    if not public.can_manage_role(public.current_app_role(), v_role) then
      return query select 'rejected'::public.import_row_result, 'لا تملك صلاحية إنشاء هذا الدور.';
      return;
    end if;
    if d ->> 'org_unit' is not null and not exists (
      select 1 from public.org_units where lower(name) = lower(d ->> 'org_unit') and is_active) then
      return query select 'rejected'::public.import_row_result, format('الكلية أو الإدارة «%s» غير موجودة في النظام.', d ->> 'org_unit');
      return;
    end if;

  else -- places
    select * into v_bld from public.buildings where code = d ->> 'building_code';
    if v_bld.id is null then
      if exists (select 1 from public.buildings where lower(name) = lower(d ->> 'building_name'))
         or exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
                    and lower(r.data ->> 'building_name') = lower(d ->> 'building_name')
                    and r.data ->> 'building_code' <> d ->> 'building_code') then
        return query select 'rejected'::public.import_row_result,
          format('اسم المبنى «%s» مستخدم لمبنى آخر بكود مختلف.', d ->> 'building_name');
        return;
      end if;
      if d ->> 'building_type' is null
         and not exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
                         and r.data ->> 'building_code' = d ->> 'building_code') then
        return query select 'rejected'::public.import_row_result, 'نوع المبنى مطلوب لأن المبنى جديد.';
        return;
      end if;
    end if;
    if d ->> 'org_unit' is not null and not exists (
      select 1 from public.org_units where lower(name) = lower(d ->> 'org_unit')) then
      return query select 'rejected'::public.import_row_result, format('الكلية أو الإدارة «%s» غير موجودة في النظام.', d ->> 'org_unit');
      return;
    end if;

    -- Same name on the same floor: already there.
    select f.id into v_floor from public.floors f
    where f.building_id = v_bld.id and lower(f.name) = lower(d ->> 'floor');
    if v_floor is not null and exists (select 1 from public.locations l where l.floor_id = v_floor and lower(l.name) = lower(d ->> 'name')) then
      return query select 'duplicate'::public.import_row_result, 'الموقع موجود بالفعل في نفس الدور.';
      return;
    end if;
    if exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
               and r.data ->> 'building_code' = d ->> 'building_code'
               and lower(r.data ->> 'floor') = lower(d ->> 'floor')
               and lower(r.data ->> 'name') = lower(d ->> 'name')) then
      return query select 'duplicate'::public.import_row_result, 'مكرر في نفس الملف.';
      return;
    end if;
    -- A number already printed on another location's QR code.
    if d ->> 'number' is not null then
      v_code := 'ZNU-QR-' || (d ->> 'building_code') || '-' || (d ->> 'number');
      if exists (select 1 from public.qr_codes where code = v_code)
         or exists (select 1 from public.import_rows r where r.batch_id = p_batch and r.result = 'accepted'
                    and r.data ->> 'building_code' = d ->> 'building_code' and r.data ->> 'number' = d ->> 'number') then
        return query select 'rejected'::public.import_row_result, format('الرقم %s مستخدم لموقع آخر في نفس المبنى.', d ->> 'number');
        return;
      end if;
    end if;
  end if;

  return query select 'accepted'::public.import_row_result, null::text;
end $$;

-- ---------------------------------------------------------------------------
-- Preview. p_rows: [{"row": 2, "data": {...}, "error": null | "سبب"}, ...] as the app read the file.
-- ---------------------------------------------------------------------------
create function public.import_preview(p_entity public.import_entity, p_file_name text, p_rows jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch uuid;
  v_item jsonb;
  v_result public.import_row_result;
  v_reason text;
  v_max integer := case when p_entity = 'users' then 300 else 1000 end;
begin
  perform public.assert_writable();
  perform public.assert_can_import(p_entity);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > v_max
     or length(btrim(coalesce(p_file_name, ''))) not between 1 and 200 then
    perform public.raise_app_error('invalid_import');
  end if;

  insert into public.import_batches (entity_type, file_name, uploaded_by, total_rows)
  values (p_entity, btrim(p_file_name), auth.uid(), jsonb_array_length(p_rows)) returning id into v_batch;

  for v_item in select * from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_item -> 'data') <> 'object' or (v_item ->> 'row') !~ '^[0-9]{1,6}$' then
      perform public.raise_app_error('invalid_import');
    end if;
    if nullif(v_item ->> 'error', '') is not null then
      v_result := 'rejected';
      v_reason := left(v_item ->> 'error', 300);
    else
      select c.result, c.reason into v_result, v_reason from public.import_classify(v_batch, p_entity, v_item -> 'data') c;
    end if;
    insert into public.import_rows (batch_id, row_number, data, result, reason)
    values (v_batch, (v_item ->> 'row')::integer, v_item -> 'data', v_result, v_reason);
  end loop;
  return v_batch;
end $$;

create function public.import_cancel(p_batch uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.import_batches;
begin
  select * into v from public.import_batches where id = p_batch for update;
  if v.id is null or not (public.is_admin() or v.uploaded_by = auth.uid()) then
    perform public.raise_app_error('not_found');
  end if;
  if v.status <> 'preview' then
    perform public.raise_app_error('import_closed');
  end if;
  update public.import_batches set status = 'cancelled' where id = p_batch;
  perform public.write_audit(auth.uid(), 'import_cancelled', 'import_batch', p_batch::text, null,
    jsonb_build_object('entity', v.entity_type, 'file', v.file_name, 'rows', v.total_rows));
end $$;

-- Closes the batch: counts from preview plus the outcome of each accepted row, and the audit entry.
create function public.import_finish(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.import_batches;
begin
  update public.import_batches b set
    inserted_count = (select count(*) from public.import_rows r where r.batch_id = b.id and r.outcome = 'inserted'),
    ignored_count = (select count(*) from public.import_rows r where r.batch_id = b.id
                     and (r.result = 'duplicate' or r.outcome = 'ignored')),
    rejected_count = (select count(*) from public.import_rows r where r.batch_id = b.id
                      and (r.result = 'rejected' or r.outcome = 'failed' or (r.result = 'accepted' and r.outcome is null)))
  where b.id = p_batch returning * into v;
  perform public.write_audit(auth.uid(), 'import_confirmed', 'import_batch', p_batch::text, null,
    jsonb_build_object('entity', v.entity_type, 'file', v.file_name, 'rows', v.total_rows,
      'inserted', v.inserted_count, 'ignored', v.ignored_count, 'rejected', v.rejected_count));
  return jsonb_build_object('inserted', v.inserted_count, 'ignored', v.ignored_count, 'rejected', v.rejected_count);
end $$;

-- Moves a preview to confirmed exactly once (a double click cannot import twice).
create function public.import_claim(p_batch uuid) returns public.import_batches
language plpgsql security definer set search_path = ''
as $$
declare
  v public.import_batches;
begin
  perform public.assert_writable();
  select * into v from public.import_batches where id = p_batch for update;
  if v.id is null or not (public.is_admin() or v.uploaded_by = auth.uid()) then
    perform public.raise_app_error('not_found');
  end if;
  perform public.assert_can_import(v.entity_type);
  if v.status <> 'preview' then
    perform public.raise_app_error('import_closed');
  end if;
  update public.import_batches set status = 'confirmed', confirmed_at = now() where id = p_batch returning * into v;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- Confirmation for places and org units: everything happens here, row by row. A row that fails
-- (or became a duplicate since the preview) does not stop the others.
-- ---------------------------------------------------------------------------
create function public.import_confirm(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v public.import_batches;
  r public.import_rows;
  d jsonb;
  v_check record;
  v_bld uuid;
  v_floor uuid;
  v_org uuid;
begin
  v := public.import_claim(p_batch);
  if v.entity_type = 'users' then
    perform public.raise_app_error('invalid_import');
  end if;

  for r in select * from public.import_rows where batch_id = p_batch and result = 'accepted' order by row_number loop
    d := r.data;
    begin
      if v.entity_type = 'org_units' then
        if exists (select 1 from public.org_units where lower(name) = lower(d ->> 'name')) then
          update public.import_rows set outcome = 'ignored', outcome_reason = 'أُضيفت بعد المعاينة.'
          where batch_id = p_batch and row_number = r.row_number;
          continue;
        end if;
        perform public.admin_save_org_unit(null, d ->> 'name', (d ->> 'type')::public.org_unit_type, true);

      else -- places
        select id into v_bld from public.buildings where code = d ->> 'building_code';
        if v_bld is null then
          select id into v_org from public.org_units where lower(name) = lower(d ->> 'org_unit');
          v_bld := public.save_building(null, d ->> 'building_code', d ->> 'building_name',
            coalesce((d ->> 'building_type'),
              (select x.data ->> 'building_type' from public.import_rows x where x.batch_id = p_batch
               and x.data ->> 'building_code' = d ->> 'building_code' and x.data ->> 'building_type' is not null
               order by x.row_number limit 1))::public.building_type,
            v_org, true);
        end if;
        select id into v_floor from public.floors where building_id = v_bld and lower(name) = lower(d ->> 'floor');
        if v_floor is null then
          v_floor := public.save_floor(null, v_bld, d ->> 'floor', coalesce((d ->> 'level')::integer, 0), true);
        elsif exists (select 1 from public.locations where floor_id = v_floor and lower(name) = lower(d ->> 'name')) then
          update public.import_rows set outcome = 'ignored', outcome_reason = 'أُضيف بعد المعاينة.'
          where batch_id = p_batch and row_number = r.row_number;
          continue;
        end if;
        perform public.create_locations(v_floor, (d ->> 'type')::public.location_type,
          jsonb_build_array(jsonb_build_object('name', d ->> 'name', 'code', coalesce(d ->> 'number', ''))));
      end if;
      update public.import_rows set outcome = 'inserted' where batch_id = p_batch and row_number = r.row_number;
    exception when others then
      update public.import_rows set outcome = 'failed',
        outcome_reason = case sqlerrm when 'code_taken' then 'الرقم أصبح مستخدمًا لموقع آخر.'
                                     else 'تعذر الحفظ: البيانات تعارضت مع بيانات موجودة.' end
      where batch_id = p_batch and row_number = r.row_number;
    end;
  end loop;
  return public.import_finish(p_batch);
end $$;

-- ---------------------------------------------------------------------------
-- Users: the app creates each Auth account (Admin API), then records it here row by row.
-- ---------------------------------------------------------------------------
create function public.import_users_take(p_batch uuid)
returns table (row_number integer, full_name text, email text, phone text, role public.app_role, org_unit_id uuid, department text)
language plpgsql security definer set search_path = ''
as $$
declare
  v public.import_batches;
begin
  v := public.import_claim(p_batch);
  if v.entity_type <> 'users' then
    perform public.raise_app_error('invalid_import');
  end if;
  return query
  select r.row_number, r.data ->> 'full_name', r.data ->> 'email', r.data ->> 'phone', (r.data ->> 'role')::public.app_role,
    (select o.id from public.org_units o where lower(o.name) = lower(r.data ->> 'org_unit') and o.is_active),
    r.data ->> 'department'
  from public.import_rows r
  where r.batch_id = p_batch and r.result = 'accepted'
  order by r.row_number;
end $$;

create function public.import_users_row(p_batch uuid, p_row integer, p_outcome public.import_row_outcome, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.import_batches where id = p_batch and status = 'confirmed' and entity_type = 'users'
                 and (public.is_admin() or uploaded_by = auth.uid())) then
    perform public.raise_app_error('not_found');
  end if;
  update public.import_rows set outcome = p_outcome, outcome_reason = left(p_reason, 300)
  where batch_id = p_batch and row_number = p_row and result = 'accepted' and outcome is null;
end $$;

create function public.import_users_finish(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.import_batches where id = p_batch and status = 'confirmed' and entity_type = 'users'
                 and public.is_admin()) then
    perform public.raise_app_error('not_found');
  end if;
  return public.import_finish(p_batch);
end $$;

revoke execute on function public.assert_can_import, public.import_classify, public.import_finish, public.import_claim
  from public, anon, authenticated;
revoke execute on function public.import_preview, public.import_cancel, public.import_confirm, public.import_users_take,
  public.import_users_row, public.import_users_finish from public, anon;
grant execute on function public.import_preview, public.import_cancel, public.import_confirm, public.import_users_take,
  public.import_users_row, public.import_users_finish to authenticated;
