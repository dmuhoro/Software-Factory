# Adapter template

A deploy adapter implements four hooks: `provision.sh`, `push-artifact.sh`,
`healthcheck.sh`, `rollback.sh`. Each receives only the operator-provided environment
(`SF_UNIT_ID`, `SF_ADAPTER_NAME`, `SF_ADAPTER_MODE`) plus explicitly allowlisted variables.

- `SF_ADAPTER_MODE=dry-run` must never touch a network or a cloud account.
- `healthcheck.sh` exits non-zero when the target is unhealthy. The contract then calls
  `rollback.sh` and records both outcomes as audit receipts.
- No secret value is printed by the harness; the adapter must not print one either.
- Real credentials are operator-owned, passed in only for `SF_ADAPTER_LIVE=1` runs.

See `src/services/deployAdapterService.ts` for the contract and `adapters/railway/` and
`adapters/aws-local/` for the two shipped adapters.
