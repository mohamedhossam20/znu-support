# Shared helpers for the deploy scripts. Sourced, not run.
# deploy/.env is read line by line, never executed (it holds keys, and sourcing would run it).

# (pwd -W gives a Windows path under Git Bash, for the local trial; Linux uses plain pwd.)
DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && { pwd -W 2>/dev/null || pwd; })"
ENV_FILE="$DEPLOY_DIR/.env"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# env_get NAME: the value of NAME in deploy/.env (an exported variable of the same name wins).
env_get() {
  local name=$1 line value
  if [ -n "${!name:-}" ]; then printf '%s' "${!name}"; return; fi
  line=$(grep -E "^${name}=" "$ENV_FILE" | tail -n 1) || true
  value=${line#*=}
  value=$(printf '%s' "$value" | sed -E 's/[[:space:]]+#.*$//; s/^[[:space:]]+//; s/[[:space:]]+$//')
  value=${value#\"}; value=${value%\"}
  printf '%s' "$value"
}

check_env_file() {
  [ -f "$ENV_FILE" ] || die "deploy/.env is missing (deploy/scripts/new-env.sh makes it)"
  local mode
  mode=$(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo 600)
  [ "$mode" = 600 ] || [ "${ZNU_SKIP_MODE_CHECK:-}" = 1 ] || die "deploy/.env must be mode 600 (chmod 600 deploy/.env), it is $mode"
}

dc() {
  local extra=()
  [ -f "$DEPLOY_DIR/docker-compose.override.yml" ] && extra=(-f "$DEPLOY_DIR/docker-compose.override.yml")
  docker compose --project-directory "$DEPLOY_DIR" -f "$DEPLOY_DIR/docker-compose.yml" "${extra[@]}" "$@"
}

# psql in the database container, as the same role the Supabase CLI uses for migrations.
db_psql() { dc exec -T db psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

# alert "message": Telegram and email (DEP-02). Never fails the caller.
alert() {
  local text="[ZNU $(hostname)] $*" token chat to host port user pass from proto
  log "ALERT: $*" >&2
  token=$(env_get TELEGRAM_BOT_TOKEN); chat=$(env_get TELEGRAM_CHAT_ID)
  if [ -n "$token" ] && [ -n "$chat" ]; then
    curl -fsS -m 20 -o /dev/null "https://api.telegram.org/bot${token}/sendMessage" \
      --data-urlencode "chat_id=${chat}" --data-urlencode "text=${text}" || log "telegram alert failed" >&2
  fi
  to=$(env_get ALERT_EMAIL); host=$(env_get SMTP_HOST); port=$(env_get SMTP_PORT)
  user=$(env_get SMTP_USER); pass=$(env_get SMTP_PASSWORD); from=$(env_get MAIL_FROM)
  if [ -n "$to" ] && [ -n "$host" ]; then
    proto=smtp; [ "$(env_get SMTP_SECURE)" = true ] && proto=smtps
    local addr; addr=$(printf '%s' "$from" | sed -E 's/.*<([^>]+)>.*/\1/')
    printf 'From: %s\r\nTo: %s\r\nSubject: =?UTF-8?B?%s?=\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n' \
      "$from" "$to" "$(printf '%s' "ZNU alert: $*" | head -c 150 | base64 -w0)" "$text" |
      curl -fsS -m 30 --url "${proto}://${host}:${port:-587}" ${user:+--user "${user}:${pass}"} \
        $([ "$proto" = smtp ] && [ "${SMTP_REQUIRE_TLS:-true}" = true ] && printf -- '--ssl-reqd') \
        --mail-from "$addr" --mail-rcpt "$to" -T - || log "email alert failed" >&2
  fi
  return 0
}
