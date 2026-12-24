# Sprint 48 — One real governed job on `v4.25.1` machinery (full verification)

**Status:** shipped (evidence-only) · **Date:** 2026-12-24 · **Release line:** `v4.25.1` (`e945d3a`), `main` (`c01546b`)
**Scope:** exercise one real credential-free end-to-end governed job on the existing `v4.25.1`
runtime, with no new gates, no schema changes, and no new features — per the 2026-12-24
engineering directive's singular focus on the hosted EasyTutor learner journey.

## What is now proven

1. **One real governed job intake through the existing writer.**
   `npm run verify:chamber-intake` recorded one bounded `IDEA` job
   (`job_c102835aa8af8ac2ad00`) via `FactoryJobService` into the existing ledger,
   emitted a task document that passes the loop's own `parseTaskDocument`, and proved
   byte-identical determinism plus 8 named fail-closed refusals (offers, priced or
   fractional money, note bodies, malformed checks, missing fields, blank tenant).
   **12 passed / 0 failed**, with no second writer, model call, or shell.
2. **Full release-line verification green on the same tree.**
   `npm run verify` → `lint`, `knip`, `npm test` **825 passed / 0 failed**,
   `build`, `verify-layer4.sh` **42 passed / 0 failed** (durable tenancy across real
   process restarts, single-writer lock, v4 ledger migration, future-ledger quarantine,
   no credential leakage in logs). `npm run verify:docs` → **7 passed / 0 failed**.

## Evidence

[`docs/evidence/2026-12-24-v4251-governed-job.md`](../docs/evidence/2026-12-24-v4251-governed-job.md).

## Honest boundary

- This is the **credential-free governed intake + full verification** path on `v4.25.1`,
  not a model-driven `ExecutionLoopService.run`: the unattended loop requires a model
  provider credential (ADR-011 one door) that the agent does not hold and must not probe for.
- The hosted `self-hosted verify` workflow's Linux control plane previously succeeded on
  `sf-linux-verify` (run `51025380776`, job `157535566149`), but that runner is currently
  offline (`sf-linux-verify: offline`) and the Windows `sf-ui` runner remains offline, so a
  new hosted dispatch would sit queued. Owner: Daniel.
- Runner re-home ADR-014 §2 (`sfci` account, interactive `sudo`), Windows `sf-ui`, and the
  reboot-mid-run drill remain operator-owned and unchanged.
- No claim of new paying users, revenue, public proof repo, or an unrestricted autonomous loop.
