# Sprint 43 — Proving run against disposable EasyTutor

**Status:** prepared (dry-run on Linux) · **Date:** 2026-12-17 · **Release:** none (proving sprint, no version bump)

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

## Evidence (Linux dry-run, this session)

- `scripts/prepare-disposable-easytutor.sh` — clone created, `git remote -v` empty.
- `npm run intake:compile -- --brief sprints/sprint-43-easytutor-proving/et-nontech-01.brief.json --provider local-ollama --model gpt-oss:20b-cloud --out /tmp/et-nontech-01.task.md` — compiles; output passes the loop's own parser.
- All three task documents parse (`parseTaskDocument` accepts; milestones/criteria/verify resolve).
- Real EasyTutor toolchain proven in the disposable clone: `vitest run tests/lib/curriculum/registry.test.ts` → 5/5.
- Live loop runs were NOT executed here: this host cannot unshare a sandbox
  (`bwrap` denied), so any loop run would fail closed before proving anything. Live
  execution is the Windows worker's job (Task 4 runbook).

## Limits / honesty

- No live loop evidence exists yet; the scorecard, cost trace, and commits are captured
  on the worker, not claimed here.
- The disposable clone symlinks the source checkout's `node_modules` (4.2 GB); the
  source tree itself is never written by proving runs.
- The model/provider names in the task docs are the operator's to provision on the
  worker (`local-ollama/gpt-oss:20b-cloud`); nothing here mints credentials.
