# Sprint 44 — Chamber contract adapter

**Status:** shipped · **Date:** 2026-12-21 · **Release:** v4.23.0 · **Branch:** `integration/ops-chamber-contract`

## Goal

Prove that Software Factory can consume a private ops-chamber contract as **data, not authority**: compile an accepted job through the loop's real intake compiler and parser, refuse unsafe or commercial records by name, and claim no execution, money, credential, model call or deployment.

## Delivered

- `src/services/chamberContractService.ts` — read-only adapter; `compileChamberContract` maps a v1 chamber job to a guided brief, reuses `compileBriefToTaskDocument` → `parseTaskDocument`, and re-parses before returning.
- `scripts/compile-chamber-contract.ts` — operator CLI with named refusals and no output document on refusal.
- `scripts/verify-chamber-contract.sh` and `test/chamber-contract.test.ts` — real-path gate and seven service/CLI cases.
- `test/fixtures/chamber-contract/job.valid.json` — shared accepted fixture, digest matching the chamber's published contract.
- `docs/adr/ADR-022-chamber-contract-adapter.md` — decision record: one boundary, one writer, job-only execution, integration targets only, integer money, names not secrets.
- Registration of all `CHAMBER_CONTRACT_*` codes in `src/utils/apiError.ts` and `test/l3-error-contract.test.ts`.
- Capability manifest entry `chamber-contract-adapter` with proof `npm run verify:chamber-contract`.
- README, generated capability/evidence/codebase-index surfaces, readiness checklist, self-hosted Linux workflow, and version records moved with the code.

## Observed evidence

```text
npm run verify:chamber-contract
════ CHAMBER CONTRACT GATE: 10 passed, 0 failed ════
PASS  accepted job compiled: contractId OC-2026-0044
PASS  same contract bytes, byte-identical task document
PASS  compiled document passes the loop's own parser (parsed)
PASS  refused: offer-kind (CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE), no document written
PASS  refused: main-target (CHAMBER_CONTRACT_TARGET_REFUSED), no document written
PASS  refused: job-price (CHAMBER_CONTRACT_MONEY_UNVERIFIED), no document written
PASS  refused: inline-secret (CHAMBER_CONTRACT_SECRET_VALUE), no document written
PASS  refused: malformed-check (CHAMBER_CONTRACT_CHECK_MALFORMED), no document written
PASS  refused: schema-drift (CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED), no document written
PASS  chamber contract tests passed (7 cases)
```

Accepted contract SHA-256: `a76bc5969a4e81bb3c060001f3a108e39727710bddeba0977ee04cad5c656b7e`, matching `dmuhoro/ops-chamber@master`.

Other gates observed after the final render: `npm run verify:guided-intake` → 8 passed / 0 failed; `npm run verify:self-hosted-workflow` → 8 / 0; `npm run verify:docs` → 7 / 0; `npm test` → 807 / 0; `bash scripts/verify-layer4.sh` → 42 / 0; `bash scripts/verify-release.sh --pre-release` → 10 / 0; `npm run lint`, `npm run knip`, `npm run build` green; `git diff --check` clean.

## Negative controls — each new protection shown failing without its fix

Each control temporarily disabled one protection in `chamberContractService.ts`, ran the real gate, then restored and hash-verified the source. No test or gate was weakened to go green.

| Disabled protection | Observed gate result | Named failure |
| --- | --- | --- |
| Kind refusal | exit 1, 8 passed / 2 failed | `offer-kind` compiled; unit cases 3 and 6 failed |
| Target refusal | exit 1, 8 / 2 | `main-target` compiled; unit case 4 failed |
| Money refusal | exit 1, 8 / 2 | `job-price` compiled; unit case 3 failed |
| Secret scan | exit 1, 8 / 2 | inline secret-shaped constraint compiled; unit case 5 failed |
| Command validation | exit 1, 9 / 1 | unsafe check compiled; unit case 5 failed |
| Schema lock | exit 1, 8 / 2 | schema v2 compiled; unit case 5 failed |

Source SHA-256 before, after each restore, and at the end: `b896878c26bdd430d466b7145206e8162e1f647f1ec5b716788c08cfaa7ca3a2`.

## Draft assistance — MUse boundary

The sprint draft was produced through the chamber's allowlisted MCP adapter: `muse_run`, `scribe` template, `meta` provider, workspace `Software-Factory`. Observed: exit `0`, 141 events, terminal `run.terminal.completed`, stdout SHA-256 `7e72c3d53e927758c9d697b5eaaf76931ab27257b1aa5f5f3ba6b1977eadc06a`. Adapter evidence: `/tmp/opencode/muse-evidence/muse-scribe-20261221T072951Z-7e72c3d5.json`. No raw model output is recorded here; the text was reviewed and reduced to the evidence above before commit.

## Limits / honesty

- No self-hosted runner was online: the workflow contract is proven by `verify:self-hosted-workflow`, but no hosted Linux run is claimed.
- No contract was executed by the loop; no offer was paid or earned; no ledger was written; no model call, cloud deployment or push was made by the adapter.
- Hosted model calls, runner registration and business traction stay separately gated and are not implied by this adapter.

## Release handover

Version records agree at `4.23.0`; the pre-release gate is green. Commit `v4.23.0` on this branch is the release decision; tagging, pushing and remote verification follow only after the full gate set is green.
