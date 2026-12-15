#!/usr/bin/env bash
# Daily backup to the NAS (DEP-01): the whole database (auth included) is dumped, compressed and
# encrypted with age on the fly. Nothing unencrypted touches a disk. Realtime's own schemas
# (live messages, kept a few days) are left out: Realtime rebuilds them. The server has the PUBLIC
# key only; decrypting needs the private key kept off the server (docs/DEPLOYMENT.md).
# Keeps 14 daily, 8 weekly (Fridays), 12 monthly (1st). Alerts on any failure.
#   backup.sh            daily run (cron)
#   backup.sh pre-deploy one more copy before a release, kept with the daily ones
set -euo pipefail
source "$(dirname "$0")/lib.sh"
check_env_file

AGE=${AGE:-age}
kind=${1:-daily}
recipient=$(env_get BACKUP_AGE_RECIPIENT)
nas=$(env_get NAS_DIR)
trap 'rm -f -- "${tmp:-}"; alert "backup FAILED ($kind) at line $LINENO"' ERR

[[ $recipient == age1* ]] || die "BACKUP_AGE_RECIPIENT must be an age public key (age1...)"
[ -n "$nas" ] && [ -d "$nas" ] || die "NAS_DIR ($nas) is not mounted"
mkdir -p "$nas/daily" "$nas/weekly" "$nas/monthly"

stamp=$(date +%Y%m%d-%H%M)
suffix=""; [ "$kind" = daily ] || suffix="-$kind"
out="$nas/daily/znu-$stamp$suffix.dump.age"
tmp="$out.part"

log "backup ($kind) -> $out"
dc exec -T db pg_dump -U supabase_admin -d postgres --format=custom --compress=6 \
  --exclude-schema=_realtime --exclude-schema=realtime --exclude-table-data='cron.job_run_details' |
  "$AGE" -r "$recipient" > "$tmp"
size=$(stat -c %s "$tmp")
[ "$size" -gt 10000 ] || die "backup is only $size bytes"
mv "$tmp" "$out"
sha256sum "$out" | sed "s#  .*/#  #" > "$out.sha256"
log "backup done: $((size / 1024)) KB"

if [ "$kind" = daily ]; then
  [ "$(date +%u)" = 5 ] && cp "$out" "$out.sha256" "$nas/weekly/"
  [ "$(date +%d)" = 01 ] && cp "$out" "$out.sha256" "$nas/monthly/"
fi

prune() { # prune DIR KEEP: newest KEEP copies stay
  { ls -1t "$1"/*.dump.age 2>/dev/null || true; } | tail -n +"$(( $2 + 1 ))" | while read -r old; do
    rm -f -- "$old" "$old.sha256"; log "removed old backup $(basename "$old")"
  done
}
prune "$nas/daily" "$(env_get KEEP_DAILY)"
prune "$nas/weekly" "$(env_get KEEP_WEEKLY)"
prune "$nas/monthly" "$(env_get KEEP_MONTHLY)"

# Tell the monitor a backup arrived; if none comes for 26 hours it alerts (DEP-02).
hb=$(env_get BACKUP_HEARTBEAT_URL)
[ -z "$hb" ] || curl -fsS -m 20 -o /dev/null "$hb?status=up&msg=$((size / 1024))KB" || log "heartbeat failed" >&2
