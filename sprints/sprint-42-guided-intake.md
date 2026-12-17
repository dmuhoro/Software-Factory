# Sprint 42 — Phase 4: Guided intake (constrained, honest)

**Status:** prepared · **Date:** 2026-12-17 · **Release:** v4.22.0

## Goal

Give the non-technical operator a golden path that ends in the same gated loop the
technical operator uses — without claiming unrestricted autonomy. A plain brief
(Goal/Inputs/Acceptance/Output, the exact shape the eval suite's intake blocks already
use) compiles into the loop's task-document contract, and the compiled draft is held to
the loop's own parser before it is returned.

## Delivered

- `src/services/guidedIntakeService.ts` — `compileBriefToTaskDocument(brief)`: pure,
  deterministic, model-free. No model call, no network, no secrets; the same brief
  always yields the byte-identical document. The operator's providerId/model are recorded
  verbatim into `## Models` and never chosen or defaulted. One brief compiles to exactly
  one milestone (`M1`); acceptance checks must be single-line commands. Anything the
  parser would refuse — empty goal, no checks, missing model, malformed line, unknown
  type, heading-shaped smuggling — is refused here with a named `LOOP_INTAKE_*` code.
- `POST /api/loop/intake` (`src/api/routes/loop.routes.ts`) — tenant-authenticated,
  same shape as `POST /api/loop/goals`: `201 { title, document, milestones, providerId,
  model }`, refusals via `respondWithError`. No RBAC beyond tenancy, mirroring `/goals`.
- `scripts/compile-intake.ts` (`npm run intake:compile`) — the one-command golden path:
  brief JSON in (with `--provider`/`--model` filling or overriding the brief values),
  task-document markdown out, JSON summary on stdout.
- `scripts/verify-guided-intake.sh` (`npm run verify:guided-intake`) — example brief
  compiles; byte-identical re-compile; compiled doc passes the real parser; blank goal,
  empty checks, and missing model refused by name; the eval suite's `nontech-01` intake
  shape still compiles; `test/guided-intake.test.ts` passes.
- The self-hosted runner workflow (Phase 3) now also runs `npm run verify:guided-intake`
  on the Linux job, with the test and gate-script gate lists extended to match; the
  Windows job stays build-only.
- `test/guided-intake.test.ts` — eval-shape compiles through the real parser with checks
  and models verbatim; determinism; 7 refusal codes; the live route (401 anonymous, 201
  + parseable document, 400 with code on empty goal).
- `src/utils/apiError.ts` + `test/l3-error-contract.test.ts` — the 7 `LOOP_INTAKE_*`
  codes registered with fixed messages and honest statuses (400 field refusals, 422
  parser net), added to the thrown-codes contract.
- `templates/guided-intake/brief.example.json` — the sample brief the one-command path
  consumes (provider/model deliberately left for operator flags).
- Capability manifest + README (+table, +intake section, +REST bullet) + evidence page +
  readiness checklist updated; CHANGELOG entry and release bump.

## Evidence

Covering gates (each names the real path; none was re-run in the release session — the
sandbox was unavailable, see Limits):

- `npx tsx --test ... test/guided-intake.test.ts` — compiler, refusals, and live route
- `npm run verify:guided-intake` — GUIDED-1..5 (compile, determinism, parser, refusals, eval shape, tests)
- `npm run verify:docs` — README/manifest/evidence/checklist agreement
- `npm test` — full suite incl. `l3-error-contract` (new codes) and `evidence-page` (new row/JSON)

## Fail-before-fix (negative control, to be run by the operator)

Remove the parser-net block (`try { parseTaskDocument... }`) from
`guidedIntakeService.ts`: the heading-smuggling test must fail with an unrefused draft.
Restore from the committed file and the suite returns to green. The release session
could not execute this; the operator runs it with the commands in the handoff.

## Limits / honesty

- One brief, one milestone. Bigger work is multiple briefs; the compiler will not invent
  a milestone plan, choose a provider, or re-wrap a check.
- Not unrestricted autonomy: the brief still compiles to the same gated contract, and
  the loop's gates (verify, review, commit) are untouched.
- The release session's execution sandbox was unavailable, so gate re-runs, the
  fail-before-fix demonstration, the commit, the tag (`v4.22.0`), and the push are
  operator steps — the exact commands are listed in the release handoff.
