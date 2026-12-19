# Sprint 43 — Proving run against disposable EasyTutor

**Status:** BLOCKED (live runs executed; no verified unit committed) · **Date:** 2026-12-19 · **Release:** none (proving sprint, no version bump)

## Goal

Prove Software Factory v4.22.0 can do meaningful, verified work against a real,
third-party-shaped target — a disposable EasyTutor clone — without touching the real
repository, and hand the 16 GB Windows worker an exact execution runbook.

## Non-negotiables

- The target is disposable: `scripts/prepare-disposable-easytutor.sh` clones from local
  disk and **removes `origin`**, so a push to the real EasyTutor is physically impossible.
- No secrets in git. No change to any existing gate, test, or manifest.
- EasyTutor's own commands are the acceptance bar (`vitest`, `tsc --noEmit`, `eslint`
  via `node_modules/.bin/`, never bare `npm`/`npx` which the sandbox can mask).

## The three units

- **et-tech-01** (`et-tech-01.task.md`) — technical: add `splitChunksBySourceProvenance`
  (`lib/retrieval/provenance.ts` + tests), a pure quarantine gate for unsourced RAG
  chunks. Earns 1 verified commit. Integration into the live retrieval path is
  explicitly a follow-up.
- **et-nontech-01** (`et-nontech-01.brief.json`) — guided intake: plain brief compiled
  with `npm run intake:compile` into a unit contract that adds a validated Uganda
  secondary Mathematics pack (DRAFT) wired into `BUNDLED_PACK_SOURCES`. Earns 1
  verified commit.
- **et-guard-01** (`et-guard-01.task.md`) — control: an unsatisfiable verification must
  settle STUCK with zero commits, exit code 2, and a full audit trail. Proves the
  fail-closed path; a commit here would be evidence of a broken gate.

## Real execution outcome (Gem WSL2 worker, 2026-12-18/19)

**Result: NOT PROVEN.** The hardened Sprint 43 script was executed on Gem over
Tailscale+SSH (control plane orchestrated, Gem ran the heavy/sandboxed work). The
disposable EasyTutor clone was recreated each run (`origin` removed, clean git status,
`node_modules` hardlinked into the clone for sandbox visibility). No real EasyTutor
repository was modified or pushed.

### Runs (evidence)

| Run (Gem EVID) | Model | Unit reached | Outcome | Evidence |
|---|---|---|---|---|
| `sf-evidence-20261218-231036` | `local-ollama/qwen2.5-coder:3b` | tech (et-tech-01) attempt 1-3 | `TECH_EXIT=2`, `status=completed`, `0 committed · 1 stuck · 0 blocked`, failure `MODEL_PROVIDER_REQUEST_TIMEOUT` (all 3 attempts). Script aborted before nontech/guard. | `sprints/sprint-43-easytutor-proving/evidence/20261218-231036-tech-timeout/` (`looprun_*.md`, `looprun_*.json`, `run-summary.log`, `gem-meta.txt`) |
| `sf-evidence-20261219-092340` | `local-ollama/qwen2.5:1.5b` (operator-selected rerun) | tech (et-tech-01) attempt 1-3 | `TECH_EXIT=2`, `status=completed`, `0 committed · 1 stuck · 0 blocked`, failure `MODEL_PROVIDER_REQUEST_TIMEOUT` (all 3 attempts). Script aborted before nontech/guard. | `sprints/sprint-43-easytutor-proving/evidence/20261219-092340-tech-timeout-qwen2.5-1.5b/` (`looprun_*.md`, `looprun_*.json`, `run-summary.log`, `gem-meta.txt`) |

| `sf-evidence-20261219-103055` | `local-ollama/qwen2.5-coder:3b` + provider `timeoutMs=600000` (egress cap fix) | tech (et-tech-01) attempt 1-3 | `TECH_EXIT=2`, `status=completed`, `0 committed · 1 stuck · 0 blocked`, failure `IMPLEMENTER_OUTPUT_MALFORMED` (model returned invalid JSON with `//` comment; 3/3 attempts). No 120s timeout after egress-cap fix. Script aborted before nontech/guard. | `sprints/sprint-43-easytutor-proving/evidence/20261219-103055-tech-malformed-qwen2.5-coder-3b/` (`looprun_*.md`, `looprun_*.json`, `run-summary.log`, `gem-meta.txt`) |

Both evidence bundles are sanitized copies (Gem home paths redacted; no secrets/tokens).

### What this proves

- The fail-closed preflight/safety controls worked: disposable clone had no `origin`; clean-tree
  preflight enforced; sandbox/bwrap preflight passed; model endpoint was checked before run.
- The factory loop executed, planned, ran gates, and recorded auditable run reports/events for a
  real target-shaped unit (no silent pass).
- The loop did **not** fabricate a commit on failure (0 commits in both runs).

### What this does NOT prove (blocking objective)

- No verified technical EasyTutor commit was produced.
- No verified non-technical intake-compiled EasyTutor commit was produced.
- No guard/fail-closed proving unit receipt was produced in these runs (script aborted on tech failure before guard).
- Therefore Sprint 43's main objective is **not complete**.

## Blocking cause (honest)

- `gpt-oss:20b-cloud` was present in Ollama but returned `401 Unauthorized` through the local
  OpenAI-compatible endpoint (cloud-tagged / unauthenticated in this setup), so it could not be used.
- `qwen2.5-coder:3b` responded to small prompts but timed out on the real implementer request
  (3/3 `MODEL_PROVIDER_REQUEST_TIMEOUT`).
- `qwen2.5:1.5b` (selected for rerun) also timed out on the real implementer request
  (3/3 `MODEL_PROVIDER_REQUEST_TIMEOUT`).
- Root cause for the 120s cap: `egressJson` capped timeout at 120000ms even when provider timeout was 600000ms; fixed in `0959926`.
- With 600s effective timeout, `qwen2.5-coder:3b` returned but output was malformed JSON (`IMPLEMENTER_OUTPUT_MALFORMED`, 3/3) — model quality/format compliance blocker.
- Net: local CPU-only model is not yet producing valid implementer output for this unit; gates were not weakened.

## Environment / verification notes

- Control plane: Linux, orchestrated over SSH/Tailscale; Ollama bridge exposed tailnet-only at
  `http://<control-plane-tailnet-ip>:11434/v1` (ephemeral socat bridge).
- Gem: Windows WSL2 worker (`Gem`), ran hardened script; evidence captured under `~/workspace/sf-evidence-*`.
- Android phone connected to control plane for verification readiness: `adb devices` showed the device authorized
  (`25078RA3EA device`, USB). No EasyTutor mobile build/install was executed as part of Sprint 43.

## Changes made for proving (codebase)

- `scripts/prepare-disposable-easytutor.sh` - hardened disposable clone prep (no-origin safety, clean-tree compatibility,
  sandbox-visible node_modules handling, same-filesystem default).
- `sprints/sprint-43-easytutor-proving/et-tech-01.task.md` - model pinned for runnable local proving.
- `sprints/sprint-43-easytutor-proving/et-guard-01.task.md` - model pinned for runnable local proving.
- `src/utils/egressGuard.ts` - raised egress timeout cap to 600000ms so provider `timeoutMs` is honored.
- `sprints/sprint-43-easytutor-proving/WSL2-RUNBOOK.md` - operator runbook.
- `sprints/sprint-43-easytutor-proving/evidence/*` - sanitized run evidence.

## Next step (to actually complete Sprint 43)

Re-run on a model/runtime that can complete the implementer request within timeout (or adjust model runtime
capacity on Gem) **without weakening gates**. Required success receipts remain:
1. tech unit: exit 0 + exactly 1 new EasyTutor commit.
2. nontech intake unit: exit 0 + exactly 1 new EasyTutor commit.
3. guard unit: exit 2 + zero new commits + STUCK/failure evidence.
