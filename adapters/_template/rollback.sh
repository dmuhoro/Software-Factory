#!/usr/bin/env bash
# Template rollback hook. Copy to adapters/<name>/rollback.sh and implement.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
echo "rollback ${SF_ADAPTER_NAME} unit=${SF_UNIT_ID} mode=${SF_ADAPTER_MODE}"
