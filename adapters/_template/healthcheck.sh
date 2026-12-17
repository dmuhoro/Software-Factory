#!/usr/bin/env bash
# Template healthcheck hook. Copy to adapters/<name>/healthcheck.sh and implement.
# Exit non-zero on an unhealthy target; deployWithHealthcheck will invoke rollback.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
echo "healthcheck ${SF_ADAPTER_NAME} unit=${SF_UNIT_ID} mode=${SF_ADAPTER_MODE} ok"
