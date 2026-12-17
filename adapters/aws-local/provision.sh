#!/usr/bin/env bash
# aws-local (LocalStack lab) provision hook. Dry-run fallback when no endpoint is configured.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "aws-local provision dry-run unit=$SF_UNIT_ID (LocalStack not contacted)"
  exit 0
fi
: "${LOCALSTACK_ENDPOINT:?LOCALSTACK_ENDPOINT required for live lab run}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID required for live lab run}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY required for live lab run}"
bucket="sf-lab-${SF_UNIT_ID}"
aws --endpoint-url "$LOCALSTACK_ENDPOINT" s3api head-bucket --bucket "$bucket" 2>/dev/null || \
  aws --endpoint-url "$LOCALSTACK_ENDPOINT" s3api create-bucket --bucket "$bucket"
echo "aws-local provision ok bucket=$bucket"
