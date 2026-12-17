#!/usr/bin/env bash
# Railway push-artifact hook. Dry-run is the default; live requires operator credentials.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "railway push-artifact dry-run unit=$SF_UNIT_ID"
  exit 0
fi
: "${RAILWAY_TOKEN:?RAILWAY_TOKEN required for live deploy}"
railway up --detach
