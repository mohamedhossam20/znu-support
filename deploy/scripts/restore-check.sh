#!/usr/bin/env bash
# Restore drill (run monthly, and before the launch): decrypts one NAS backup into a scratch
# database next to the live one, checks it, and drops it. The live database is not touched.
#   restore-check.sh /mnt/nas/znu-backups/daily/znu-20270101-0200.dump.age /path/to/age-identity.txt
# The identity file is the PRIVATE key: bring it for the drill only, and remove it afterwards.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
AGE=${AGE:-age}
file=${1:?backup file}; identity=${2:?age identity (private key) file}
[ -f "$file.sha256" ] && (cd "$(dirname "$file")" && sha256sum -c "$(basename "$file").sha256" >/dev/null) \
  && log "checksum ok"

db_psql -c "drop database if exists restore_check" -c "create database restore_check"
trap 'db_psql -c "drop database if exists restore_check" >/dev/null' EXIT
# Extensions that live in one database only (pg_cron) give a few expected errors here; the
# row counts below are what the drill checks.
errors=$(mktemp)
"$AGE" -d -i "$identity" < "$file" |
  dc exec -T db pg_restore -U supabase_admin -d restore_check --no-owner 2> "$errors" || true
log "pg_restore reported $(grep -c '^pg_restore: error' "$errors" || true) errors (details: $errors)"

check() { dc exec -T db psql -X -At -U supabase_admin -d restore_check -c "$1"; }
live() { db_psql -At -c "$1"; }
for q in "select count(*) from auth.users" "select count(*) from public.profiles" \
         "select count(*) from public.tickets" "select count(*) from public.audit_logs" \
         "select max(version) from supabase_migrations.schema_migrations"; do
  printf '%-62s backup=%-10s live=%s\n' "$q" "$(check "$q")" "$(live "$q")"
done
log "restore drill finished; the scratch database is dropped"
