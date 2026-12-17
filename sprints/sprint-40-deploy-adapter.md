# Sprint 40 — Phase 2: Deploy adapter contract

**Status:** closed · **Date:** 2026-12-17 · **Release:** v4.20.0

## Goal

Give deployment one fail-closed boundary with a target-agnostic contract. Railway is the primary
real target; `aws-local` is a LocalStack lab seam proving portability. No hosted secret injection,
no claimed production AWS path.

## Delivered

- `src/services/deployAdapterService.ts` — four hooks (`provision`, `push-artifact`,
  `healthcheck`, `rollback`), audit receipts (status/exit code/script hash/output hash), healthcheck
  failure → rollback, and a live gate that requires `SF_ADAPTER_LIVE=1` plus target credential
  *names*. Secret values are never read for logging or written to a receipt.
- `scripts/run-deploy.ts` (`npm run deploy:adapter`) — single-hook and full `--deploy` modes,
  credential forwarding by `--env-name` only (no values in argv), JSON output, audited receipts.
- `adapters/railway/`, `adapters/aws-local/`, `adapters/_template/` — four executable hooks each.
  Dry-run contacts nothing; live lab runs require an operator-provided LocalStack endpoint.
- `infra/local/` — Terraform templates for the lab bucket, sensitive credential variables with
  no defaults, and a `_template/` starter. No `.tfvars` committed.
- `scripts/verify-deploy-adapter.sh` (`npm run verify:deploy-adapter`) — hook completeness, both
  dry-run deploys, live refusal before execution, real CLI non-leakage, infra hygiene.
- `test/deploy-adapter.test.ts` — 9 tests, including the real CLI path with a sentinel credential
  value checked against stdout and every receipt.
- Capability manifest / README / readiness checklist updated; CHANGELOG entry and release bump.

## Evidence

- `npm run lint` — pass
- `npm run knip` — pass (v4.19.0 was red: six unused eval-harness exports; made module-private)
- `npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/deploy-adapter.test.ts` — 9/9 pass
- `npx tsx --test ... test/l3-error-contract.test.ts test/evidence-page.test.ts` — 17/17 pass
- `npm run verify:deploy-adapter` — 6/6 pass
- `npm run verify:docs` — pass
- `python3 scripts/verify-k8s.py` — 58/58
- `git diff --check` — pass

### Fail-before-fix (negative control)

With the live-gate block temporarily removed from `deployAdapterService.ts`, the two gate tests
failed (`ADAPTER_LIVE_REFUSED` expected, hook executed instead):

```
not ok 4 - live mode is refused without SF_ADAPTER_LIVE=1 and the hook is never executed
not ok 5 - live mode is refused when the target credential name is not supplied
# pass 7
# fail 2
```

The block was restored from a byte-for-byte copy and the suite returned to 9/9.

The first full `npm test` run also caught two inherited Phase 1 defects:

```
not ok 152 - the page declares exactly the manifest, and nothing it does not declare
not ok 153 - every live capability names its proving command, and every blocked one names its owner
not ok 240 - L3: every path-guard boundary code has a status and a written message
# tests 787 / pass 784 / fail 3
```

`render:evidence` had not been run after the manifest changed, and the new eval/adapter codes
were absent from `src/utils/apiError.ts`. Both were fixed (generated page regenerated; 19 codes
registered with fixed messages), and the two targeted files now pass 17/17. The full suite is
being re-run on the final tree before tagging.

## Limits / honesty

- Live Railway/LocalStack deploys were not run here; they require operator-owned credentials and,
  for the lab, a running LocalStack endpoint. The gate proves the refusal and dry-run paths.
- This is not a hosted runtime, a second writer, or an external-Idp/secret-injection claim.
