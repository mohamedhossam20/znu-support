#!/usr/bin/env bash
# Applies the migrations in supabase/migrations that the database does not have yet, in order,
# each in one transaction, and records them where the Supabase CLI does
# (supabase_migrations.schema_migrations; backup_schema_version() reads it).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
MIGRATIONS_DIR="$DEPLOY_DIR/../supabase/migrations"

db_psql <<'SQL'
set client_min_messages = warning;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key, statements text[], name text);
SQL

applied=$(db_psql -At -c "select version from supabase_migrations.schema_migrations")
count=0
for file in "$MIGRATIONS_DIR"/*.sql; do
  base=$(basename "$file" .sql); version=${base%%_*}; name=${base#*_}
  grep -qx "$version" <<<"$applied" && continue
  log "applying migration $base"
  { echo "set client_min_messages = warning;"; cat "$file"
    printf "\ninsert into supabase_migrations.schema_migrations (version, name) values ('%s', '%s');\n" "$version" "$name"
  } | db_psql -1 -f - || die "migration $base failed; nothing of it was applied"
  count=$((count + 1))
done
log "migrations: $count applied, database at $(db_psql -At -c 'select max(version) from supabase_migrations.schema_migrations')"
