#!/usr/bin/env bash
# Template push-artifact hook. Copy to adapters/<name>/push-artifact.sh and implement.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
echo "push-artifact ${SF_ADAPTER_NAME} unit=${SF_UNIT_ID} mode=${SF_ADAPTER_MODE}"
