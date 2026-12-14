#!/usr/bin/env bash
# Installs the server's scheduled jobs (run once, as root): auto-update every 2 minutes (DEP-04),
# daily backup at 02:30, monitor every 10 minutes, nginx reload every 6 hours (renewed certificates).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
user=${1:-$(stat -c %U "$ENV_FILE")}
cat > /etc/cron.d/znu <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/2 * * * * $user $DEPLOY_DIR/scripts/auto-update.sh >> /var/log/znu/deploy.log 2>&1
30 2 * * * $user $DEPLOY_DIR/scripts/backup.sh >> /var/log/znu/backup.log 2>&1
*/10 * * * * $user STATE_DIR=/var/lib/znu-monitor $DEPLOY_DIR/scripts/monitor.sh >> /var/log/znu/monitor.log 2>&1
0 */6 * * * $user docker compose --project-directory $DEPLOY_DIR exec -T nginx nginx -s reload >/dev/null 2>&1
CRON
mkdir -p /var/log/znu /var/lib/znu-monitor
chown "$user" /var/log/znu /var/lib/znu-monitor
cat > /etc/logrotate.d/znu <<ROTATE
/var/log/znu/*.log {
  weekly
  rotate 12
  compress
  missingok
  notifempty
}
ROTATE
log "cron jobs installed for user $user"
