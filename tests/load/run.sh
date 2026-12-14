#!/usr/bin/env bash
# Light load test against a production build on :3100 (start it first: `npm run build && PORT=3100 npm run start`).
# k6 runs from its official Docker image, so nothing is installed on the machine.
# Pace: THINK_MIN/THINK_MAX seconds between pages (default 1–3, a stress pace).
# Note: on Windows, Docker Desktop's port proxy drops some new connections when users pause
# longer than ~5 s between pages (keep-alive ends, each page dials again): "dial: i/o timeout".
# That is the test machine, not the app; on Linux (the server, CI) it does not happen.
set -euo pipefail
cd "$(dirname "$0")/../.."
node --env-file=.env.local tests/load/prepare.mts --seed
ROOT="$(pwd)"
trap 'cd "$ROOT" && node --env-file=.env.local tests/load/prepare.mts --cleanup' EXIT
cd tests/load
MSYS_NO_PATHCONV=1 docker run --rm --add-host=host.docker.internal:host-gateway -v "$(pwd -W 2>/dev/null || pwd):/work" -e BASE_URL="${BASE_URL:-http://host.docker.internal:3100}" \
  -e THINK_MIN="${THINK_MIN:-1}" -e THINK_MAX="${THINK_MAX:-3}" \
  grafana/k6:latest run --summary-trend-stats "avg,med,p(90),p(95),max" /work/pages.js
