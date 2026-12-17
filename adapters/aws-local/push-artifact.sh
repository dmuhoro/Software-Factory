#!/usr/bin/env bash
# aws-local (LocalStack lab) push-artifact hook. Dry-run fallback when no endpoint is configured.
set -euo pipefail
: "${SF_UNIT_ID:?unit id required}"
if [ "${SF_ADAPTER_MODE:-dry-run}" = "dry-run" ]; then
  echo "aws-local push-artifact dry-run unit=$SF_UNIT_ID (LocalStack not contacted)"
  exit 0
fi
: "${LOCALSTACK_ENDPOINT:?LOCALSTACK_ENDPOINT required for live lab run}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID required for live lab run}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY required for live lab run}"
: "${SF_ARTIFACT_DIR:?SF_ARTIFACT_DIR required to push an artifact}"
[ -d "$SF_ARTIFACT_DIR" ] || { echo "SF_ARTIFACT_DIR is not a directory" >&2; exit 1; }
bucket="sf-lab-${SF_UNIT_ID}"
aws --endpoint-url "$LOCALSTACK_ENDPOINT" s3 sync "$SF_ARTIFACT_DIR" "s3://$bucket/"
echo "aws-local push-artifact ok bucket=$bucket"
