# Sprint 38 — Phase 0: Real-world readiness checklist

**Status:** closed · **Date:** 2026-12-17 · **Release:** v4.18.0

## Goal

Define "real-world ready" honestly and give a technical stranger a single golden path
they can run to prove the loop on a clean machine. Docs-only; no runtime behavior change.

## Delivered

- `docs/REAL_WORLD_READY_CHECKLIST.md` — ready/not-ready scope and the golden path
  (install → configure env names only → build/run → run loop on a clean target → confirm
  report/evidence/trace → run verify gate). Explicit limits: NC-2 single writer, no IdP,
  no dashboards/on-call, no hosted secret injection, no unrestricted non-technical autonomy.
- `README.md` links the checklist from Current readiness.
- `CHANGELOG.md` / version bump / tag for the phase.

## Evidence

- `npm run lint` — pass
- `npm run verify:docs` — pass (README/manifest/codebase-index/constitution aligned)
- `git diff --check` — pass

## Limits (unchanged)

No runtime behavior changed. Blocked capabilities remain blocked and owner-named in the
manifest. A capability is ready only when a named command demonstrates it on the real path.
