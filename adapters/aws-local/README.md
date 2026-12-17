# aws-local adapter (LocalStack lab / cloud-portability seam)

This is a **lab** adapter, not a production AWS target. It implements the same four hooks as
`adapters/railway` and proves the contract is target-agnostic.

- **Dry-run fallback is the default.** With no `SF_ADAPTER_LIVE=1` run the hooks only print what
  they would do; they never contact LocalStack, AWS, or a network.
- A live lab run requires `SF_ADAPTER_LIVE=1` and operator-provided `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` and `LOCALSTACK_ENDPOINT` (plus `SF_ARTIFACT_DIR` for `push-artifact`).
- `healthcheck.sh` fails non-zero on anything other than HTTP 200 from
  `${LOCALSTACK_ENDPOINT}/_localstack/health`; the contract then invokes `rollback.sh`.
- No credential value is logged by the harness or by these scripts. The endpoint and bucket name
  are not secrets.

`infra/local/` holds the Terraform templates this lab expects. `infra/local/_template/` is the
starting point for a new target.
