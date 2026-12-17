#!/usr/bin/env bash
# Railway healthcheck hook. Dry-run is the default; live requires operator-provided URL.
# A non-200 response exits non-zero so the contract invokes rollback.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "railway healthcheck dry-run unit=$SF_UNIT_ID ok"
  exit 0
fi
: "${RAILWAY_TOKEN:?RAILWAY_TOKEN required for live deploy}"
: "${RAILWAY_HEALTH_URL:?RAILWAY_HEALTH_URL required for live healthcheck}"
code="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "$RAILWAY_HEALTH_URL" || echo 000)"
if [ "$code" != "200" ]; then
  echo "healthcheck failed: HTTP $code" >&2
  exit 1
fi
echo "railway healthcheck ok"
