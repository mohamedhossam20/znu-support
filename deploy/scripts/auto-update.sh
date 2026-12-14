#!/usr/bin/env bash
# Auto-update (DEP-04), every 2 minutes from cron. Puts the newest commit of main live, but only
# once GitHub Actions has passed every test for it: its images exist on GHCR only then. Nothing
# reaches in from outside; the server only reads the public repository and public images.
# A release that fails its health check is not tried again (deploy.sh has already gone back to
# the previous one and alerted); the next commit is.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
REPO_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
registry=${REGISTRY:-ghcr.io/mohamedhossam20}
branch=${BRANCH:-main}

# One run at a time (a release takes longer than 2 minutes).
exec 9> "${LOCK_FILE:-/tmp/znu-auto-update.lock}"
flock -n 9 || exit 0

cd "$REPO_DIR"
git fetch --quiet origin "$branch"
target=$(git rev-parse "origin/$branch")
current=$(cat "$DEPLOY_DIR/.release" 2>/dev/null || true)
[ "$target" = "$current" ] && exit 0
[ "$target" = "$(cat "$DEPLOY_DIR/.failed-release" 2>/dev/null || true)" ] && exit 0

# Not built yet (tests still running) or never built (tests failed): wait for the next commit.
for image in web worker; do
  docker manifest inspect "$registry/znu-support-$image:$target" >/dev/null 2>&1 || exit 0
done

log "new release on $branch: $target (live: ${current:-none})"
git checkout --quiet --detach "$target"
# Run the deploy script of the release being installed (it may have changed).
if "$DEPLOY_DIR/scripts/deploy.sh" "$target"; then
  rm -f "$DEPLOY_DIR/.failed-release"
else
  echo "$target" > "$DEPLOY_DIR/.failed-release"
  [ -n "$current" ] && git checkout --quiet --detach "$current"
  exit 1
fi
