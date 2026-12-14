#!/usr/bin/env bash
# Runs every 10 minutes from cron (DEP-02). Uptime Kuma watches the site itself and the backup
# heartbeat; this checks what it cannot see from inside a container: disk space and the
# certificate. Each problem alerts once, then again every 6 hours while it lasts.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
state_dir=${STATE_DIR:-/var/lib/znu-monitor}
mkdir -p "$state_dir"

notify() { # notify KEY MESSAGE
  local f="$state_dir/$1"
  if [ ! -f "$f" ] || [ -n "$(find "$f" -mmin +360)" ]; then alert "$2"; touch "$f"; fi
}
clear_state() { rm -f "$state_dir/$1"; }

limit=$(env_get DISK_ALERT_PERCENT); limit=${limit:-80}
for mount in / /var/lib/docker; do
  [ -d "$mount" ] || continue
  used=$(df -P "$mount" | awk 'NR==2 {v=$(NF-1); gsub("%","",v); print v}')
  key="disk_$(echo "$mount" | tr '/' '_')"
  if [ "$used" -ge "$limit" ]; then notify "$key" "disk $mount is ${used}% full (limit ${limit}%)"; else clear_state "$key"; fi
done

domain=$(env_get DOMAIN)
cert="$(env_get CERTS_DIR)"; cert="${cert:-./certs}"; [[ $cert = /* ]] || cert="$DEPLOY_DIR/${cert#./}"
cert="$cert/live/$domain/fullchain.pem"
if [ -n "$domain" ] && [ -f "$cert" ]; then
  if ! openssl x509 -checkend $((14 * 86400)) -noout -in "$cert" >/dev/null; then
    notify cert "the TLS certificate for $domain ends in less than 14 days: renewal is failing"
  else clear_state cert; fi
fi

if ! dc ps --status running --services 2>/dev/null | grep -qx db; then
  notify db_down "the database container is not running"
else clear_state db_down; fi
