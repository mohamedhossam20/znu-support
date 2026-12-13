-- ---------------------------------------------------------------------------
-- Phase 7c: backup and restore from the Super Admin screen (Planning §20.2, §20.3;
-- ARCHITECTURE §11; IMP-07, IMP-08; TEC-04).
--
-- The app builds the backup file (ZIP, encrypted with a server-side key) from backup_export()
-- and keeps it on the server's disk. A restore is uploaded, checked, previewed, confirmed, then
-- sent in chunks to backup_staging and applied in ONE transaction by backup_apply().
--
-- Every function here is service_role only: the app checks the session first and passes the
-- acting Super Admin, who is checked again here. The browser can never read the dump (it holds
-- password hashes) nor start a restore.
-- ---------------------------------------------------------------------------

-- No foreign keys to profiles or auth.users on purpose: a restore truncates those, and the list of
-- backups (and of restores) must survive it.
create table public.backup_metadata (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'manual' check (kind in ('manual', 'auto')),
  file_name text not null unique,
  checksum text not null,
  size_bytes bigint not null,
  schema_version text not null,
  app_version text not null,
  row_counts jsonb not null default '{}',
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  restored_at timestamptz
);

create table public.backup_restores (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  checksum text not null,
  size_bytes bigint not null,
  manifest jsonb not null,
  status text not null default 'preview' check (status in ('preview', 'staging', 'restored', 'cancelled', 'failed')),
  failure text,
  uploaded_by uuid,
  uploaded_by_name text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.backup_staging (
  restore_id uuid not null references public.backup_restores (id) on delete cascade,
  table_name text not null,
  chunk integer not null,
  rows jsonb not null,
  primary key (restore_id, table_name, chunk)
);

alter table public.backup_metadata enable row level security;
alter table public.backup_restores enable row level security;
alter table public.backup_staging enable row level security;
revoke all on public.backup_metadata, public.backup_restores, public.backup_staging from anon, authenticated;
grant select on public.backup_metadata, public.backup_restores to authenticated;
create policy backup_metadata_read on public.backup_metadata for select to authenticated using (public.is_admin());
create policy backup_restores_read on public.backup_restores for select to authenticated using (public.is_admin());
-- backup_staging: no policy at all (password hashes pass through it).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.backup_assert_admin(p_actor uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare v_name text;
begin
  select full_name into v_name from public.profiles
  where id = p_actor and role = 'super_admin' and is_active;
  if v_name is null then
    perform public.raise_app_error('not_authorized');
  end if;
  return v_name;
end $$;

-- The database schema version a backup belongs to: the newest migration applied.
create function public.backup_schema_version() returns text
language sql stable security definer set search_path = ''
as $$ select coalesce(max(version), '') from supabase_migrations.schema_migrations $$;

-- Tables a backup holds, parents before children (so inserts never break a foreign key).
-- Left out: the backup tables themselves, one-time links (auth_tokens) and unsent pushes
-- (push_outbox): an old reset link or an old push must never come back.
create function public.backup_tables() returns regclass[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_all oid[];
  v_done oid[] := '{}';
  v_moved boolean;
  t oid;
begin
  select array_agg(c.oid order by c.relname) into v_all
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and c.relname not in ('backup_metadata', 'backup_restores', 'backup_staging', 'auth_tokens', 'push_outbox');
  v_all := array['auth.users'::regclass::oid, 'auth.identities'::regclass::oid] || v_all;

  loop
    v_moved := false;
    foreach t in array v_all loop
      continue when t = any (v_done);
      if not exists (
        select 1 from pg_constraint k
        where k.contype = 'f' and k.conrelid = t and k.confrelid <> t
          and k.confrelid = any (v_all) and not (k.confrelid = any (v_done))
      ) then
        v_done := v_done || t;
        v_moved := true;
      end if;
    end loop;
    exit when not v_moved;
  end loop;

  if cardinality(v_done) <> cardinality(v_all) then
    raise exception 'backup_tables: circular foreign keys';
  end if;
  return v_done::regclass[];
end $$;

-- Columns that can be written (generated columns are rebuilt by the database).
create function public.backup_columns(p_table regclass) returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(attname::text order by attnum), '{}')
  from pg_attribute
  where attrelid = p_table and attnum > 0 and not attisdropped and attgenerated = ''
$$;

-- ---------------------------------------------------------------------------
-- Backup
-- ---------------------------------------------------------------------------

-- All the data, in one snapshot (one statement), with the columns of every table. Built as json
-- text (not jsonb) in one pass: appending to a growing jsonb copies it every time.
create function public.backup_export(p_actor uuid) returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_parts text[] := '{}';
  v_rows text;
  t regclass;
begin
  perform public.backup_assert_admin(p_actor);
  foreach t in array public.backup_tables() loop
    execute format('select coalesce(json_agg(x), ''[]'')::text from %s x', t) into v_rows;
    v_parts := v_parts || format('{"name":%s,"columns":%s,"rows":%s}',
      to_json(t::text), to_json(public.backup_columns(t)), v_rows);
  end loop;
  return format('{"schema_version":%s,"auth_version":%s,"tables":[%s]}',
    to_json(public.backup_schema_version()),
    to_json((select coalesce(max(version), '') from auth.schema_migrations)),
    array_to_string(v_parts, ','))::json;
end $$;

create function public.backup_record(
  p_actor uuid, p_file_name text, p_checksum text, p_size bigint,
  p_schema_version text, p_app_version text, p_counts jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := public.backup_assert_admin(p_actor);
  v_id uuid;
begin
  insert into public.backup_metadata (file_name, checksum, size_bytes, schema_version, app_version, row_counts,
    created_by, created_by_name)
  values (p_file_name, p_checksum, p_size, p_schema_version, p_app_version, coalesce(p_counts, '{}'), p_actor, v_name)
  returning id into v_id;
  perform public.write_audit(p_actor, 'backup_created', 'backup', v_id::text, null,
    jsonb_build_object('file_name', p_file_name, 'size_bytes', p_size, 'checksum', p_checksum));
  return v_id;
end $$;

-- Returns the file name, so the app removes the file after the row.
create function public.backup_delete(p_actor uuid, p_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_old public.backup_metadata;
begin
  perform public.backup_assert_admin(p_actor);
  delete from public.backup_metadata where id = p_id returning * into v_old;
  if v_old.id is null then
    perform public.raise_app_error('not_found');
  end if;
  perform public.write_audit(p_actor, 'backup_deleted', 'backup', p_id::text,
    jsonb_build_object('file_name', v_old.file_name, 'created_at', v_old.created_at, 'checksum', v_old.checksum), null);
  return v_old.file_name;
end $$;

create function public.backup_log_download(p_actor uuid, p_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_file text;
begin
  perform public.backup_assert_admin(p_actor);
  select file_name into v_file from public.backup_metadata where id = p_id;
  if v_file is null then
    perform public.raise_app_error('not_found');
  end if;
  perform public.write_audit(p_actor, 'backup_downloaded', 'backup', p_id::text, null,
    jsonb_build_object('file_name', v_file));
  return v_file;
end $$;

-- ---------------------------------------------------------------------------
-- Restore: upload (preview) -> claim (maintenance on) -> stage chunks -> apply, or cancel/fail.
-- ---------------------------------------------------------------------------
create function public.backup_restore_begin(
  p_actor uuid, p_file_name text, p_checksum text, p_size bigint, p_manifest jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := public.backup_assert_admin(p_actor);
  v_id uuid;
begin
  -- Only one restore open at a time: an older preview is simply closed.
  update public.backup_restores set status = 'cancelled', finished_at = now()
  where status = 'preview';
  if exists (select 1 from public.backup_restores where status = 'staging') then
    perform public.raise_app_error('restore_running');
  end if;
  insert into public.backup_restores (file_name, checksum, size_bytes, manifest, uploaded_by, uploaded_by_name)
  values (left(coalesce(p_file_name, ''), 200), p_checksum, p_size, p_manifest, p_actor, v_name)
  returning id into v_id;
  return v_id;
end $$;

create function public.backup_restore_cancel(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.backup_assert_admin(p_actor);
  update public.backup_restores set status = 'cancelled', finished_at = now()
  where id = p_id and status = 'preview';
  if not found then
    perform public.raise_app_error('restore_closed');
  end if;
end $$;

-- preview -> staging, once only. Turns maintenance mode on before any data is touched.
create function public.backup_restore_claim(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare r public.backup_restores;
begin
  perform public.backup_assert_admin(p_actor);
  update public.backup_restores set status = 'staging'
  where id = p_id and status = 'preview'
  returning * into r;
  if r.id is null then
    perform public.raise_app_error('restore_closed');
  end if;
  if r.manifest ->> 'schema_version' is distinct from public.backup_schema_version() then
    perform public.raise_app_error('backup_incompatible');
  end if;
  update public.system_settings set value = 'true', updated_by = p_actor, updated_at = now()
  where key = 'maintenance_mode';
  update public.system_settings set value = to_jsonb('جارٍ استعادة نسخة احتياطية. سيعود النظام قريبًا.'::text),
    updated_by = p_actor, updated_at = now()
  where key = 'maintenance_message';
  perform public.write_audit(p_actor, 'maintenance_on', 'system_settings', 'maintenance_mode', null,
    jsonb_build_object('reason', 'backup_restore', 'restore_id', p_id));
end $$;

create function public.backup_stage(p_actor uuid, p_id uuid, p_table text, p_chunk integer, p_rows jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.backup_assert_admin(p_actor);
  if not exists (select 1 from public.backup_restores where id = p_id and status = 'staging') then
    perform public.raise_app_error('restore_closed');
  end if;
  if jsonb_typeof(p_rows) <> 'array' or not (p_table = any (select t::text from unnest(public.backup_tables()) t)) then
    perform public.raise_app_error('backup_invalid');
  end if;
  insert into public.backup_staging (restore_id, table_name, chunk, rows) values (p_id, p_table, p_chunk, p_rows);
end $$;

-- The restore itself, in one transaction: any error leaves the current data exactly as it was.
-- The audit log is never lost: entries written after the backup are kept and put back.
-- Everyone is signed out (sessions are not restored) and maintenance stays on for a review.
create function public.backup_apply(p_actor uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r public.backup_restores;
  v_actor_name text := public.backup_assert_admin(p_actor);
  v_tables regclass[] := public.backup_tables();
  v_def jsonb;
  v_backup_cols text[];
  v_cols text[];
  v_list text;
  v_chunk record;
  v_counts jsonb := '{}';
  v_n bigint;
  v_seq text;
  v_max bigint;
  v_actor_kept uuid;
  t regclass;
  c record;
begin
  select * into r from public.backup_restores where id = p_id for update;
  if r.id is null or r.status <> 'staging' then
    perform public.raise_app_error('restore_closed');
  end if;
  if r.manifest ->> 'schema_version' is distinct from public.backup_schema_version() then
    perform public.raise_app_error('backup_incompatible');
  end if;
  -- Every table of this database must be in the backup, with no unknown column.
  foreach t in array v_tables loop
    select d into v_def from jsonb_array_elements(r.manifest -> 'tables') d where d ->> 'name' = t::text;
    if v_def is null then
      perform public.raise_app_error('backup_incompatible');
    end if;
    if t::text like 'public.%' and exists (
      select 1 from jsonb_array_elements_text(v_def -> 'columns') col
      where col <> all (public.backup_columns(t))) then
      perform public.raise_app_error('backup_incompatible');
    end if;
  end loop;

  drop table if exists pg_temp.backup_audit_keep;
  create temp table backup_audit_keep on commit drop as select * from public.audit_logs;

  foreach t in array v_tables loop
    if t::text like 'public.%' then
      execute format('alter table %s disable trigger user', t);
    end if;
  end loop;

  execute 'truncate ' || array_to_string(v_tables::text[], ', ')
    || ', public.auth_tokens, public.push_outbox, auth.sessions, auth.refresh_tokens, auth.one_time_tokens,'
    || ' auth.mfa_factors, auth.flow_state cascade';

  foreach t in array v_tables loop
    select d into v_def from jsonb_array_elements(r.manifest -> 'tables') d where d ->> 'name' = t::text;
    select array_agg(col) into v_backup_cols from jsonb_array_elements_text(v_def -> 'columns') col;
    -- Auth may have gained columns since the backup: write only those both sides know.
    select coalesce(array_agg(x order by o), '{}') into v_cols
    from unnest(public.backup_columns(t)) with ordinality u(x, o) where x = any (v_backup_cols);
    select string_agg(format('%I', x), ', ') into v_list from unnest(v_cols) x;
    v_n := 0;
    for v_chunk in
      select s.rows from public.backup_staging s where s.restore_id = p_id and s.table_name = t::text order by s.chunk
    loop
      execute format('insert into %s (%s) overriding system value select %s from jsonb_populate_recordset(null::%s, $1)',
        t, v_list, v_list, t) using v_chunk.rows;
      v_n := v_n + jsonb_array_length(v_chunk.rows);
    end loop;
    v_counts := v_counts || jsonb_build_object(t::text, v_n);
  end loop;

  -- Audit entries written after the backup come back (their author may no longer exist).
  insert into public.audit_logs (id, actor_id, action, entity_type, entity_id, old_values, new_values, ip, created_at)
  overriding system value
  select k.id, (select p.id from public.profiles p where p.id = k.actor_id), k.action, k.entity_type, k.entity_id,
    k.old_values, k.new_values, k.ip, k.created_at
  from pg_temp.backup_audit_keep k
  where not exists (select 1 from public.audit_logs a where a.id = k.id);

  foreach t in array v_tables loop
    if t::text like 'public.%' then
      execute format('alter table %s enable trigger user', t);
      for c in select attname from pg_attribute where attrelid = t and attidentity <> '' and not attisdropped loop
        v_seq := pg_get_serial_sequence(t::text, c.attname);
        execute format('select max(%I) from %s', c.attname, t) into v_max;
        if v_max is null then
          perform setval(v_seq, 1, false);
        else
          perform setval(v_seq, v_max, true);
        end if;
      end loop;
    end if;
  end loop;

  -- Maintenance stays on whatever the backup said, so the admin checks the data first.
  v_actor_kept := (select id from public.profiles where id = p_actor);
  update public.system_settings set value = 'true', updated_by = v_actor_kept, updated_at = now()
  where key = 'maintenance_mode';
  update public.system_settings set value = to_jsonb('تمت استعادة نسخة احتياطية، والنظام قيد المراجعة.'::text),
    updated_by = v_actor_kept, updated_at = now()
  where key = 'maintenance_message';

  update public.backup_restores set status = 'restored', finished_at = now() where id = p_id;
  update public.backup_metadata set restored_at = now() where checksum = r.checksum;
  delete from public.backup_staging where restore_id = p_id;

  perform public.write_audit(v_actor_kept, 'backup_restored', 'backup', p_id::text, null,
    jsonb_build_object('file_name', r.file_name, 'backup_created_at', r.manifest ->> 'created_at',
      'actor_name', v_actor_name, 'rows', v_counts));
  return v_counts;
end $$;

create function public.backup_restore_fail(p_actor uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.backup_restores set status = 'failed', failure = left(coalesce(p_reason, ''), 200), finished_at = now()
  where id = p_id and status = 'staging';
  delete from public.backup_staging where restore_id = p_id;
  perform public.write_audit((select id from public.profiles where id = p_actor), 'backup_restore_failed',
    'backup', p_id::text, null, jsonb_build_object('reason', left(coalesce(p_reason, ''), 200)));
end $$;

revoke execute on function public.backup_assert_admin, public.backup_schema_version, public.backup_tables,
  public.backup_columns, public.backup_export, public.backup_record, public.backup_delete, public.backup_log_download,
  public.backup_restore_begin, public.backup_restore_cancel, public.backup_restore_claim, public.backup_stage,
  public.backup_apply, public.backup_restore_fail
  from public, anon, authenticated;
grant execute on function public.backup_schema_version, public.backup_export, public.backup_record,
  public.backup_delete, public.backup_log_download, public.backup_restore_begin, public.backup_restore_cancel,
  public.backup_restore_claim, public.backup_stage, public.backup_apply, public.backup_restore_fail
  to service_role;

-- Server-side calls (service_role, never the browser) may run up to 5 minutes, instead of the
-- API's 8 seconds: a backup or a restore of a few years of data takes longer than 8 seconds.
-- Measured locally: 200,000 audit rows (81 MB) export in 2.5 s and restore in 4.4 s.
alter role service_role set statement_timeout = '5min';
