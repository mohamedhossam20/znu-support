#!/usr/bin/env bash
# Puts a release live (ARCHITECTURE §11). Run on the server from the git checkout of that release:
#   cd /opt/znu/app && git fetch && git checkout <commit> && deploy/scripts/deploy.sh <commit>
# Steps: backup -> pull images -> migrations -> restart app -> health check -> record release.
# If the new app fails its health check, the previous images come back. Migrations are not
# undone automatically: if one must be, restore the pre-deploy backup (docs/DEPLOYMENT.md).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
check_env_file

tag=${1:?usage: deploy.sh <commit sha or image tag>}
registry=${REGISTRY:-ghcr.io/mohamedhossam20}
export WEB_IMAGE="$registry/znu-support-web:$tag"
export WORKER_IMAGE="$registry/znu-support-worker:$tag"
release_file="$DEPLOY_DIR/.release"
previous=$(cat "$release_file" 2>/dev/null || true)
domain=$(env_get DOMAIN)
[ -n "$domain" ] || die "DOMAIN is empty in deploy/.env"

log "deploying $tag (previous: ${previous:-none})"
trap 'alert "deploy of $tag FAILED at line $LINENO"' ERR

[ "${SKIP_PULL:-}" = 1 ] || dc pull --quiet web worker

# The login service creates its own tables (auth.*) on start; our migrations use them.
dc up -d --wait db auth
if [ -n "$previous" ] && [ "${SKIP_BACKUP:-}" != 1 ]; then
  "$DEPLOY_DIR/scripts/backup.sh" pre-deploy
fi
"$DEPLOY_DIR/scripts/migrate.sh"

dc up -d --remove-orphans
# The nginx settings are mounted files: reload them in case the release changed them.
dc exec -T nginx nginx -s reload >/dev/null 2>&1 || true
healthy=0
for _ in $(seq 1 30); do
  if curl -fsS -m 5 -o /dev/null --resolve "$domain:443:127.0.0.1" ${INSECURE_TLS:+-k} "https://$domain/api/health"; then
    healthy=1; break
  fi
  sleep 4
done

if [ "$healthy" != 1 ]; then
  if [ -n "$previous" ]; then
    log "health check failed: going back to $previous"
    WEB_IMAGE="$registry/znu-support-web:$previous" WORKER_IMAGE="$registry/znu-support-worker:$previous" \
      dc up -d web worker
  fi
  die "the new release did not pass its health check"
fi

echo "$tag" > "$release_file"
# Remember which images are live, so a plain `docker compose up -d` keeps them.
sed -i -E "s#^WEB_IMAGE=.*#WEB_IMAGE=$WEB_IMAGE#; s#^WORKER_IMAGE=.*#WORKER_IMAGE=$WORKER_IMAGE#" "$ENV_FILE"
version=$(dc exec -T web node -p "require('./package.json').version")
db_psql -v v="$version" -v t="$tag" <<'SQL'
insert into public.release_versions (version, released_at, changes, notes)
select :'v', current_date, 'نشر الإصدار ' || :'v', 'commit ' || :'t'
where not exists (select 1 from public.release_versions where version = :'v');
SQL
docker image prune -f --filter "until=168h" >/dev/null || true
log "release $tag (version $version) is live"
