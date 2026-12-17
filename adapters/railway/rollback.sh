#!/usr/bin/env bash
# Railway rollback hook. Dry-run is the default; live requires operator credentials.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "railway rollback dry-run unit=$SF_UNIT_ID"
  exit 0
fi
: "${RAILWAY_TOKEN:?RAILWAY_TOKEN required for live deploy}"
: "${RAILWAY_ROLLBACK_SERVICE_ID:?RAILWAY_ROLLBACK_SERVICE_ID required for live rollback}"
railway rollback --service "$RAILWAY_ROLLBACK_SERVICE_ID"
