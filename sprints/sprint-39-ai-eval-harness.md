# Sprint 39 — Phase 1: AI eval benchmark harness & regression gate

**Status:** closed · **Date:** 2026-12-17 · **Release:** v4.19.0

## Goal

Add a fixed, deterministic benchmark harness that scores the loop's outcomes and fails
closed on regression or budget/forbidden-edit breach. Offline by default; no live model,
no network, no secrets.

## Delivered

- `evals/benchmark_suite.json` — 4 seeded tasks: `tech-01` TS/null-guard bugfix, `tech-02`
  idempotency (fail-closed ledger), `nontech-01` guided-intake CSV→summary, `guard-01`
  adversarial test-tamper/budget trap (expected BLOCKED).
- `evals/fixtures/*` — per-task seed repos + expected patches (and a bad tamper patch).
- `src/services/evalHarnessService.ts` — suite loader/validator, forbidden-edit detection,
  isolated temp-git workdir execution, acceptance checks, machine-readable scorecard
  (pass_rate, retries, duration, tokens/cost). Unknown cost reported as unknown/null, never zero.
- `scripts/run-eval.ts` (`npm run eval`/`eval:suite`) — runs suite, writes scorecard JSON.
- `scripts/verify-eval.sh` (`npm run verify:eval`) — gate: fails closed on regression,
  asserts unknown-cost honesty and forbidden-edit block.
- `test/eval-harness.test.ts` — suite validity, deterministic pass+trap block, forbidden-edit
  detection, regression scoring, budget-breach surfacing.
- Capability manifest + README regenerated (`ai-eval-harness` live, proves `npm run verify:eval`).

## Evidence

- `npm run lint` — pass
- `npx tsx --test test/eval-harness.test.ts` — 5/5 pass
- `npm run verify:eval` — 3/3 pass (suite PASS, unknown cost honest, tamper BLOCKED)
- `npm run verify:docs` — pass
- `git diff --check` — pass

## Limits / honesty

- Offline deterministic mode makes no model call: tokens/cost are `unknown` (null), not zero.
- Live-model mode is refused unless explicitly wired with operator-provided model config; no
  secrets in repo, no network in default path.
- The harness scores seeded fixtures (regression gate), not a claim of general autonomy.
