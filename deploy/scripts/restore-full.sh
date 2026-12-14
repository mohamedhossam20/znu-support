#!/usr/bin/env bash
# Puts a NAS backup back as THE database (disaster recovery, or undoing a bad release).
# Everything written since that backup is lost, so it asks for the domain name to go on.
#   restore-full.sh /mnt/nas/znu-backups/daily/znu-20270101-0230.dump.age /path/to/age-identity.txt
# On a new server: new-env.sh, fill .env, then run this before deploy.sh.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
check_env_file
AGE=${AGE:-age}
file=${1:?backup file}; identity=${2:?age identity (private key) file}
domain=$(env_get DOMAIN)

[ -f "$file.sha256" ] && (cd "$(dirname "$file")" && sha256sum -c "$(basename "$file").sha256" >/dev/null) && log "checksum ok"
if [ "${ZNU_CONFIRM:-}" != "$domain" ]; then
  read -r -p "This REPLACES the database of $domain with $(basename "$file"). Type the domain to go on: " answer
  [ "$answer" = "$domain" ] || die "not confirmed"
fi

# The app stops writing. The login service and Realtime start once (they create their own roles
# and tables on a new database), then stop so nothing holds the tables during the restore.
dc stop web worker nginx 2>/dev/null || true
dc up -d --wait db auth realtime
dc stop auth realtime

# Decrypted into the database container only for the restore (pg_restore needs to read it in
# its own order), and removed whatever happens. Realtime's own schemas are left out: Realtime
# rebuilds them (older backups still hold them).
dump=/tmp/znu-restore.dump
trap 'dc exec -T db rm -f "$dump" "$dump.list" >/dev/null 2>&1 || true' EXIT
"$AGE" -d -i "$identity" < "$file" | dc exec -T db sh -c "umask 077; cat > $dump"
dc exec -T db sh -c "pg_restore -l $dump | grep -vE \
  '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - _?realtime |ACL - SCHEMA _?realtime |[A-Z][A-Z ]* _?realtime |PUBLICATION - supabase_realtime_messages_publication )' \
  > $dump.list"
errors=$(mktemp)
dc exec -T db pg_restore -U supabase_admin -d postgres --clean --if-exists --single-transaction \
  -L "$dump.list" "$dump" 2> "$errors" ||
  { cat "$errors" >&2; die "restore failed; the database is as it was before (one transaction)"; }
log "database restored from $(basename "$file")"

dc up -d
log "services started. Check the site, then run deploy.sh for the release you want live."
