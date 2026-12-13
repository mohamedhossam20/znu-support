-- Phase 7c database tests: backup and restore (Planning §20.2–§20.4, TESTING_PLAN M6; IMP-07,
-- IMP-08; TEC-04 at the database level: password hashes come back and still verify).
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

create function pg_temp.make_user(p_id uuid, p_email text, p_password text default '') returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email,
          case when p_password = '' then '' else extensions.crypt(p_password, extensions.gen_salt('bf')) end,
          now(), '{}', '{}', now(), now())
$$;
create function pg_temp.act_as(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
end $$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create temp table v (name text primary key, val text);
grant all on v to authenticated, service_role;
create function pg_temp.val(p_name text) returns text language sql as $$ select val from v where name = p_name $$;

-- Two admins (one disabled), a technician, a location and a ticket-free baseline.
select pg_temp.make_user('00000000-0000-0000-0000-000000000901', 'b901@test.local', 'Old#Secret1');
select pg_temp.make_user('00000000-0000-0000-0000-000000000902', 'b902@test.local');
select pg_temp.make_user('00000000-0000-0000-0000-000000000931', 'b931@test.local', 'Tech#Secret1');
insert into public.profiles (id, full_name, username, email, role, is_active) values
  ('00000000-0000-0000-0000-000000000901', 'مشرف النسخ', 'b.admin', 'b901@test.local', 'super_admin', true),
  ('00000000-0000-0000-0000-000000000902', 'مشرف معطل', 'b.off', 'b902@test.local', 'super_admin', false),
  ('00000000-0000-0000-0000-000000000931', 'فني النسخ', 'b.tech', 'b931@test.local', 'technician', true);
insert into public.buildings (id, code, name, type) values ('00000000-0000-0000-0000-0000000009c1', 'BAKX', 'مبنى النسخ', 'educational');
insert into public.floors (id, building_id, name) values ('00000000-0000-0000-0000-0000000009d1', '00000000-0000-0000-0000-0000000009c1', 'الأرضي');
insert into public.locations (id, floor_id, name, type) values ('00000000-0000-0000-0000-0000000009e1', '00000000-0000-0000-0000-0000000009d1', 'قاعة قبل النسخة', 'lecture_hall');

-- ---------------------------------------------------------------------------
-- Permissions: the browser never reaches these functions, and only an active Super Admin acts.
-- ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000901');
select throws_ok($$ select public.backup_export('00000000-0000-0000-0000-000000000901') $$, '42501', null,
  'a signed-in admin cannot call backup_export from the browser');
select throws_ok($$ select public.backup_apply('00000000-0000-0000-0000-000000000901', gen_random_uuid()) $$, '42501', null,
  'nor backup_apply');
select throws_ok($$ insert into public.backup_metadata (file_name, checksum, size_bytes, schema_version, app_version) values ('x', 'x', 1, 'x', 'x') $$,
  '42501', null, 'no direct writes to backup_metadata');
select throws_ok($$ select * from public.backup_staging $$, '42501', null, 'backup_staging is not readable at all');

select pg_temp.as_service();
select throws_ok($$ select public.backup_export('00000000-0000-0000-0000-000000000931') $$, 'P0001', 'not_authorized',
  'a technician cannot take a backup');
select throws_ok($$ select public.backup_export('00000000-0000-0000-0000-000000000902') $$, 'P0001', 'not_authorized',
  'a disabled admin cannot take a backup');

-- ---------------------------------------------------------------------------
-- Export (§20.2): everything, accounts included, parents first, no one-time links.
-- ---------------------------------------------------------------------------
insert into v select 'dump', public.backup_export('00000000-0000-0000-0000-000000000901')::text;
create function pg_temp.dump() returns jsonb language sql as $$ select val::jsonb from v where name = 'dump' $$;
create function pg_temp.pos(p_table text) returns bigint language sql as $$
  select o from jsonb_array_elements(pg_temp.dump() -> 'tables') with ordinality t(d, o) where d ->> 'name' = p_table
$$;

select is(pg_temp.dump() ->> 'schema_version', public.backup_schema_version(), 'the dump carries the schema version');
select ok(pg_temp.pos('auth.users') is not null and pg_temp.pos('auth.identities') is not null, 'auth users and identities are in the backup');
select ok(pg_temp.pos('auth.users') < pg_temp.pos('public.profiles') and pg_temp.pos('public.profiles') < pg_temp.pos('public.tickets')
  and pg_temp.pos('public.tickets') < pg_temp.pos('public.status_history'), 'parents come before children');
select ok(pg_temp.pos('public.auth_tokens') is null and pg_temp.pos('public.push_outbox') is null
  and pg_temp.pos('public.backup_metadata') is null and pg_temp.pos('public.backup_staging') is null,
  'one-time links, unsent pushes and the backup tables are left out');
select is((select count(*)::int from jsonb_array_elements(pg_temp.dump() -> 'tables')),
  (select count(*)::int from pg_tables where schemaname = 'public') - 5 + 2, 'every other table is in the backup');
select pg_temp.as_owner();
select ok((select d -> 'rows' from jsonb_array_elements(pg_temp.dump() -> 'tables') d where d ->> 'name' = 'auth.users')
  @> jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-000000000901',
       'encrypted_password', (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-000000000901'))),
  'password hashes are in the backup (IMP-08)');
select pg_temp.as_service();
select ok(not ((select d -> 'columns' from jsonb_array_elements(pg_temp.dump() -> 'tables') d where d ->> 'name' = 'auth.users') ? 'confirmed_at'),
  'generated columns are not restored');

-- ---------------------------------------------------------------------------
-- The list of backups (IMP-07): record, read, download, delete; all audited.
-- ---------------------------------------------------------------------------
insert into v select 'b1', public.backup_record('00000000-0000-0000-0000-000000000901', 'znu-backup-2026-12-13-080000.zip',
  'sum-one', 1000, public.backup_schema_version(), '0.7.0', '{"public.tickets": 0}')::text;
insert into v select 'b2', public.backup_record('00000000-0000-0000-0000-000000000901', 'znu-backup-2026-12-13-090000.zip',
  'sum-two', 2000, public.backup_schema_version(), '0.7.0', '{}')::text;
select is((select created_by_name from public.backup_metadata where id = pg_temp.val('b1')::uuid), 'مشرف النسخ', 'the backup is recorded with its author');
select ok(exists (select 1 from public.audit_logs where action = 'backup_created' and entity_id = pg_temp.val('b1')), 'creating a backup is audited');

select pg_temp.act_as('00000000-0000-0000-0000-000000000901');
select is((select count(*)::int from public.backup_metadata where file_name like 'znu-backup-2026-12-13-0%'), 2, 'the admin sees the list');
select pg_temp.act_as('00000000-0000-0000-0000-000000000931');
select is((select count(*)::int from public.backup_metadata), 0, 'a technician sees no backups');

select pg_temp.as_service();
select is(public.backup_log_download('00000000-0000-0000-0000-000000000901', pg_temp.val('b1')::uuid), 'znu-backup-2026-12-13-080000.zip',
  'a download gives the file name');
select ok(exists (select 1 from public.audit_logs where action = 'backup_downloaded' and entity_id = pg_temp.val('b1')), 'a download is audited');
select is(public.backup_delete('00000000-0000-0000-0000-000000000901', pg_temp.val('b1')::uuid), 'znu-backup-2026-12-13-080000.zip',
  'delete gives the file name to remove');
select ok(not exists (select 1 from public.backup_metadata where id = pg_temp.val('b1')::uuid)
  and exists (select 1 from public.audit_logs where action = 'backup_deleted' and entity_id = pg_temp.val('b1')),
  'the backup is gone, and the delete is audited');
select throws_ok($$ select public.backup_delete('00000000-0000-0000-0000-000000000901', pg_temp.val('b1')::uuid) $$,
  'P0001', 'not_found', 'a deleted backup cannot be deleted again');

-- ---------------------------------------------------------------------------
-- Restore steps (§20.3): preview, cancel, compatibility, claim once.
-- ---------------------------------------------------------------------------
create function pg_temp.manifest(p_schema text) returns jsonb language sql as $$
  select jsonb_build_object('created_at', now(), 'created_by', 'مشرف النسخ', 'schema_version', p_schema,
    'tables', (select jsonb_agg(d - 'rows') from jsonb_array_elements(pg_temp.dump() -> 'tables') d))
$$;
insert into v select 'r0', public.backup_restore_begin('00000000-0000-0000-0000-000000000901', 'a.zip', 'sum-x', 10, pg_temp.manifest('old'))::text;
insert into v select 'r1', public.backup_restore_begin('00000000-0000-0000-0000-000000000901', 'b.zip', 'sum-y', 10, pg_temp.manifest('old'))::text;
select is((select status from public.backup_restores where id = pg_temp.val('r0')::uuid), 'cancelled', 'a new upload closes the older preview');
select throws_ok($$ select public.backup_restore_claim('00000000-0000-0000-0000-000000000901', pg_temp.val('r1')::uuid) $$,
  'P0001', 'backup_incompatible', 'a backup of another schema version is refused');
select is((select status from public.backup_restores where id = pg_temp.val('r1')::uuid), 'preview', 'and nothing changed');
select lives_ok($$ select public.backup_restore_cancel('00000000-0000-0000-0000-000000000901', pg_temp.val('r1')::uuid) $$, 'a preview can be cancelled');
select throws_ok($$ select public.backup_restore_cancel('00000000-0000-0000-0000-000000000901', pg_temp.val('r1')::uuid) $$,
  'P0001', 'restore_closed', 'only once');

insert into v select 'r2', public.backup_restore_begin('00000000-0000-0000-0000-000000000901', 'znu-backup-2026-12-13-090000.zip', 'sum-two', 10,
  pg_temp.manifest(public.backup_schema_version()))::text;
select throws_ok($$ select public.backup_stage('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid, 'public.tickets', 0, '[]') $$,
  'P0001', 'restore_closed', 'no data is accepted before the confirmation');
select throws_ok($$ select public.backup_restore_claim('00000000-0000-0000-0000-000000000931', pg_temp.val('r2')::uuid) $$,
  'P0001', 'not_authorized', 'a technician cannot confirm a restore');
select lives_ok($$ select public.backup_restore_claim('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid) $$, 'the admin confirms');
select ok(public.is_maintenance(), 'maintenance mode is on before any data is touched');
select throws_ok($$ select public.backup_restore_claim('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid) $$,
  'P0001', 'restore_closed', 'a restore is confirmed once only');
select throws_ok($$ select public.backup_restore_begin('00000000-0000-0000-0000-000000000901', 'c.zip', 'z', 1, '{}') $$,
  'P0001', 'restore_running', 'no second restore while one runs');
select throws_ok($$ select public.backup_stage('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid, 'public.backup_metadata', 0, '[]') $$,
  'P0001', 'backup_invalid', 'a table outside the backup is refused');

select lives_ok($$
  select count(public.backup_stage('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid, d ->> 'name', 0, d -> 'rows'))
  from jsonb_array_elements(pg_temp.dump() -> 'tables') d
$$, 'every table is staged');

-- Changes made after the backup, which the restore must undo (or keep, for the audit log).
select pg_temp.as_owner();
update auth.users set encrypted_password = extensions.crypt('New#Secret2', extensions.gen_salt('bf'))
where id = '00000000-0000-0000-0000-000000000901';
select pg_temp.make_user('00000000-0000-0000-0000-000000000941', 'b941@test.local', 'Late#Secret1');
insert into public.profiles (id, full_name, username, email, role) values
  ('00000000-0000-0000-0000-000000000941', 'حساب بعد النسخة', 'b.late', 'b941@test.local', 'technician');
update public.locations set name = 'قاعة بعد النسخة' where id = '00000000-0000-0000-0000-0000000009e1';
select public.write_audit('00000000-0000-0000-0000-000000000941', 'after_backup_test', 'test', 'late', null, null);
select public.write_audit('00000000-0000-0000-0000-000000000901', 'after_backup_admin', 'test', 'kept', null, null);
insert into auth.sessions (id, user_id, created_at) values (gen_random_uuid(), '00000000-0000-0000-0000-000000000931', now());
insert into public.auth_tokens (user_id, purpose, token_hash, expires_at)
values ('00000000-0000-0000-0000-000000000931', 'reset_password', 'old-token', now() + interval '15 minutes');

select pg_temp.as_service();
select lives_ok($$ select public.backup_apply('00000000-0000-0000-0000-000000000901', pg_temp.val('r2')::uuid) $$, 'the restore runs');

-- ---------------------------------------------------------------------------
-- After the restore (TEC-04 at the database level)
-- ---------------------------------------------------------------------------
select pg_temp.as_owner();
select ok((select encrypted_password = extensions.crypt('Old#Secret1', encrypted_password) from auth.users
  where id = '00000000-0000-0000-0000-000000000901'), 'the password of the backup time works again');
select ok((select encrypted_password <> extensions.crypt('New#Secret2', encrypted_password) from auth.users
  where id = '00000000-0000-0000-0000-000000000901'), 'the later password no longer does');
select ok((select encrypted_password = extensions.crypt('Tech#Secret1', encrypted_password) from auth.users
  where id = '00000000-0000-0000-0000-000000000931'), 'other accounts keep their passwords');
select ok(not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-000000000941')
  and not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-000000000941'),
  'an account created after the backup is gone');
select is((select name from public.locations where id = '00000000-0000-0000-0000-0000000009e1'), 'قاعة قبل النسخة', 'data is back to the backup');
select is((select count(*)::int from auth.sessions) + (select count(*)::int from public.auth_tokens), 0,
  'everyone is signed out and no old link works');
select ok(exists (select 1 from public.audit_logs where action = 'after_backup_test' and actor_id is null)
  and exists (select 1 from public.audit_logs where action = 'after_backup_admin' and actor_id = '00000000-0000-0000-0000-000000000901'),
  'audit entries written after the backup are kept');
select ok(exists (select 1 from public.audit_logs where action = 'backup_restored' and entity_id = pg_temp.val('r2')),
  'the restore is audited');
select ok(public.is_maintenance(), 'maintenance stays on for a review');
select throws_ok($$ update public.audit_logs set action = 'x' where action = 'backup_restored' $$, 'P0001', null,
  'the audit log is append-only again (triggers back on)');
select ok((select restored_at is not null from public.backup_metadata where id = pg_temp.val('b2')::uuid)
  and (select status from public.backup_restores where id = pg_temp.val('r2')::uuid) = 'restored'
  and not exists (select 1 from public.backup_staging where restore_id = pg_temp.val('r2')::uuid),
  'the backup list survives, the backup is marked restored, and the staged data is cleared');

select * from finish();
rollback;
