-- Sets the database password (POSTGRES_PASSWORD) on the Supabase service roles, on the first
-- start of an empty database. Our version of the official volumes/db/roles.sql: it skips roles
-- this database image does not create (supabase_functions_admin), which stop the official file.
\set pgpass `echo "$POSTGRES_PASSWORD"`

select format('alter user %I with password %L', rolname, :'pgpass')
from pg_roles
where rolname in ('authenticator', 'pgbouncer', 'supabase_auth_admin',
                  'supabase_functions_admin', 'supabase_storage_admin')
\gexec
