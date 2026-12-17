#!/usr/bin/env bash
# aws-local (LocalStack lab) healthcheck hook. Dry-run fallback when no endpoint is configured.
# A non-200 health response exits non-zero so the contract invokes rollback.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "aws-local healthcheck dry-run unit=$SF_UNIT_ID ok (LocalStack not contacted)"
  exit 0
fi
: "${LOCALSTACK_ENDPOINT:?LOCALSTACK_ENDPOINT required for live lab run}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID required for live lab run}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY required for live lab run}"
code="$(curl -s -o /dev/null -w '%{http_code}' -m 10 "${LOCALSTACK_ENDPOINT%/}/_localstack/health" || echo 000)"
if [ "$code" != "200" ]; then
  echo "aws-local healthcheck failed: HTTP $code" >&2
  exit 1
fi
echo "aws-local healthcheck ok"
