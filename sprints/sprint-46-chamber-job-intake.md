# Sprint 46 — Chamber job intake bridge

**Status:** shipped · **Date:** 2026-12-22 · **Release:** v4.25.0 (`2f737f3`) · **Branch:** `integration/chamber-job-intake` → `main`

## Goal

Let an operator hand Software Factory a chamber `kind: job` contract and get back a bounded
execution intake for the loop — validated through the existing chamber contract adapter —
without executing raw prompts, without accepting `kind: offer`, without a second ledger or
writer, and without secrets, money ledgers, or note bodies crossing the boundary.

## Delivered

- `src/services/chamberJobIntakeService.ts` — `recordChamberJobIntake(tenant, raw)`: blank tenant
  refused with `TENANT_CONTEXT_REQUIRED` before the contract is read; the raw contract crosses
  untouched into `compileChamberContract`, whose named refusals propagate and record nothing;
  the accepted draft records one `IDEA` job via `FactoryJobService` (the existing writer) with
  the validated title, goal, and allow-listed checks, plus `chamber-contract-intake` evidence
  carrying only contract id, sha256, source/target refs, provider names, and integer `0` /
  `not_charged` money. No run, model call, shell, or second store: the bridge source imports
  neither `DurableStore` nor any loop/model/execution module.
- `src/services/chamberContractService.ts` — additive draft fields only (`goal`,
  `acceptanceChecks`, `expectedOutput?`, `commercial`); validation and refusal behavior
  unchanged.
- `scripts/record-chamber-intake.ts` (`npm run intake:record-chamber`) — operator CLI:
  records the intake, writes the compiled document to `--out`, prints a receipt; a refused
  contract records no job, writes no document, exits 2 with a named code.
- `scripts/verify-chamber-intake.sh` (`npm run verify:chamber-intake`) — real-path gate:
  accepted job records one `IDEA` intake, byte-identical documents, parser-held output, six
  CLI-boundary refusals (offer, over-budget, fractional money, note body, malformed check,
  missing field) each recording nothing and writing nothing, blank-tenant refusal, no-writer
  source assertion, and the 8 unit cases.
- `test/chamber-job-intake.test.ts` — 8 cases: bounded unstarted intake, tenant isolation,
  integer-zero money, offer/note refusals, malformed/foreign/unsafe refusals, tenant refusal,
  no run started, no second writer.
- README (verify list + chamber section), `capabilityManifest.ts` (`chamber-job-intake` live with
  `npm run verify:chamber-intake` as proof), `.github/workflows/self-hosted-verify.yml`
  (credential-free hosted gate), regenerated README/evidence/codebase index, CHANGELOG `[4.25.0]`,
  and this record. Shipped as `v4.25.0` in Sprint 47.

## Observed evidence

```text
npm run verify:chamber-intake
════ CHAMBER INTAKE GATE: 12 passed, 0 failed ════
PASS  accepted job recorded: jobId job_4922d5c0a1651945b0ec, status IDEA
PASS  same contract bytes, byte-identical task document
PASS  recorded document passes the loop's own parser (parsed)
PASS  refused: offer-kind (CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE), no job recorded, no document written
PASS  refused: over-budget-job (CHAMBER_CONTRACT_MONEY_UNVERIFIED), no job recorded, no document written
PASS  refused: fractional-money (CHAMBER_CONTRACT_MONEY_NOT_INTEGER), no job recorded, no document written
PASS  refused: note-body (CHAMBER_CONTRACT_UNKNOWN_FIELD), no job recorded, no document written
PASS  refused: malformed-check (CHAMBER_CONTRACT_CHECK_MALFORMED), no job recorded, no document written
PASS  refused: missing-field (CHAMBER_CONTRACT_REQUIRED_FIELD), no job recorded, no document written
PASS  refused: blank tenant (TENANT_CONTEXT_REQUIRED), nothing recorded or written
PASS  ledger reached only through FactoryJobService; no run, model, or shell in the bridge
PASS  intake tests passed (8 cases)
```

Unit red/green: before the bridge existed the file failed at load with
`ERR_MODULE_NOT_FOUND ... chamberJobIntakeService`; after implementation `8 passed, 0 failed`.
(One first-green attempt read 7/8 because a new assertion matched the model's own version
number; the assertion was narrowed to the evidence money segment, the source untouched.)

## Negative controls — each new protection shown failing without its fix

| Disabled protection | Observed test result | Named failure |
| --- | --- | --- |
| Tenant gate removed | 7 passed / 1 failed | blank tenant recorded instead of `TENANT_CONTEXT_REQUIRED` (case 6) |
| Validation bypassed (fixture compiled regardless of input) | 5 passed / 3 failed | offer, priced, fractional, note, malformed and missing-field contracts recorded (cases 3–5) |

Source SHA-256 before, after each restore, and at the end: `b1c2a14efe2456d07f079618b79e71eb19e213b56f69906223f7fb06eac82fa1`.
No test or gate was weakened to go green.

## Limits / honesty

- This records an intake; it does not start a run. The job rests at `IDEA` and entering the
  loop still needs the normal task-document path with its approvals and gates.
- The initial Muse workspace sandbox blocked the `npx tsx` IPC socket (`listen EPERM`), so that
  run executed gates via `SF_TSX_CMD="node --import tsx/esm"`. Re-run on the credentialed operator
  host with the repo-conventional `npm run verify`: `lint`, `knip`, `npm test` **824 passed / 0
  failed**, `build`, Layer 4 **42/0**, and `npm run verify:chamber-intake` **12/0** all green.
  The earlier 674/824 result was environmental, not a product defect; no test or gate was weakened.
- `ops-chamber` was referenced for contract shape only (`contracts/` listing and the shared
  v1 fixture); none of its data, ledgers, notes, or money records were read or copied.
- No hosted model call, deployment, push, or business traction is claimed or implied.
