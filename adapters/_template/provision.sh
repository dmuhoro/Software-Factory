#!/usr/bin/env bash
# Template provision hook. Copy to adapters/<name>/provision.sh and implement.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
echo "provision ${SF_ADAPTER_NAME} unit=${SF_UNIT_ID} mode=${SF_ADAPTER_MODE}"
