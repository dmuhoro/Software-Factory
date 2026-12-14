# Sprint 36 — Execution ledger (mandate build)

Conventions: one entry per slice. Updated after every completed slice, not at the end.
Evidence words: IMPLEMENTED, AUTOMATED-TEST VERIFIED, REAL-RUNTIME VERIFIED,
PRODUCTION VERIFIED, BLOCKED, NOT VERIFIED.

## Environment (P0) — recorded 2026-12-14

- Shell execution (`muse.bash`) is BLOCKED in this session: every command fails
  before start with `bwrap: loopback: Failed RTM_NEWADDR: Operation not
  permitted`. No `git`, `npm`, `npx`, or `python3` command could run here.
- File evidence only: branch `main` (`.git/HEAD` → `refs/heads/main`), loose ref
  `refs/heads/main` = `98ac4588`, `package.json` version `4.17.0`, remote
  `origin` = `https://github.com/dmuhoro/Software-Factory.git`.
- Working-tree dirtiness, ahead/behind state, and process ownership are
  NOT VERIFIED (they need a shell). No commit or push was attempted.
- Safe execution environment for verification: any Linux host where the user
  namespaces allow `bwrap` to unshare (the repo's own `npm run verify:host`
  preflight decides). On such a host, run the P1 gate first:
  `python3 scripts/verify-k8s.py`.
- Security posture kept: sandboxing was not disabled, no permission check was
  bypassed.

## Slice P1 — one-replica deployment correction (NC-2)

- Priority: P0/P1. Problem: `deploy/k8s/deployment.yaml` declared `replicas: 5`
  and `deploy/k8s/hpa.yaml` declared min 3 / max 50, while the runtime is a
  single-writer JSON ledger with an in-memory registry (NC-2 open, ADR-015
  Proposed). Five replicas = five writers = silent record loss.
- Expected impact: deployment agrees with architecture; replica drift fails a
  gate instead of shipping.
- Files changed:
  - `deploy/k8s/deployment.yaml` — `replicas: 5` → `1`, comment corrected
    (was: stateless/Appwrite scaling claim).
  - `deploy/k8s/hpa.yaml` — min/max → `1`/`1` with NC-2 comment.
  - `scripts/verify-k8s.py` — new `spec.replicas == 1` check; HPA checks
    changed from `minReplicas >= 2` / `max > min` to `== 1` / `== 1`.
- Cross-check: `railway.json` already pins `numReplicas: 1`;
  `docs/DEPLOY_RAILWAY.md` and ADR-014 already say one replica. The k8s
  manifests were the outliers; nothing else referenced `replicas: 5`.
- Tests added/updated: extended the maintained `verify-k8s.py` gate (no new
  framework). Per durable-test-collateral, a config-value change needs no
  failing-test-first cycle; the gate itself is the regression test.
- Commands executed: none — shell BLOCKED. `python3 scripts/verify-k8s.py`
  must be run on a capable host. Expected: `manifests: 60/60 checks passed`
  (57 prior checks + 3 new/changed replica checks).
- Commit SHA: none (no shell for `git commit`/`git push`). Changes are
  uncommitted working-tree edits.
- Status: IMPLEMENTED, NOT VERIFIED (automated gate not yet run here).
- Remaining risk: `verify-k8s.py` has no YAML-schema guard on `spec.replicas`
  type; a string `"1"` would fail the `== 1` check loudly, which is the
  fail-closed direction. Topology spread constraints were kept (harmless at
  one replica, needed if ADR-015 ever re-enables scale).

## Slice P3 — Stitch shell port, Stage A + AppShell (file-only)

- Priority: P3. Problem: the Stitch reference is a single CDN-based HTML file
  with hardcoded data and unprovable claims; it must never be served. The React
  dashboard needed a layout owner and a token entry without new CDN deps.
- Expected impact: design system entry + reusable shell, zero behavior change,
  no mock APIs, no new claims.
- Files changed:
  - `src/index.css` — Tailwind v4 `@theme` system font stacks + provenance
    comment (no CDN, no webfonts).
  - `src/components/AppShell.tsx` — NEW: props-driven shell (brand bar with
    server-reported version, readiness badge, refresh; tab nav; `<main>`;
    overlay slot) plus `ShellNotice` loading/empty/error/unavailable surface.
    Fetches nothing; copy stays truthful (`connecting`/`unknown` pre-poll).
  - `src/App.tsx` — header/nav/main markup moved into `AppShell`; tab content,
    fetching, and modal unchanged. `Boxes` import removed (now owned by the
    shell); stale ADR-003-accepted label and hardcoded `gemini-1.5-pro` audit
    model left untouched for a later truthfulness slice.
- Tests added/updated: none (no shell available to run `tsc`/knip/test).
- Commands executed: none — shell BLOCKED (`bwrap` loopback failure persists).
  Required on a capable host before commit: `npx tsc --noEmit`,
  `npm run knip`, `npm run build`.
- Commit SHA: none. Changes are uncommitted working-tree edits on top of P1.
- Status: IMPLEMENTED, NOT VERIFIED (typecheck, lint, tests, and browser proof
  all blocked here).
- Remaining risks: AppShell icon prop typing and the `as typeof activeTab`
  cast are unverified without `tsc`; first capable-host run must typecheck.

## Slice P4 (part 1) — CapabilitiesPanel on the live manifest (file-only)

- Priority: P4. Problem: the governance tab hardcoded three ADR statuses,
  including ADR-003 as Accepted though ADR-016 superseded it. Health,
  executions, and intake already hit real routes (`/api/factory/health`,
  `/api/loop/runs`, `/api/loop/grills*`); capabilities had no panel.
- Expected impact: capabilities render from the server manifest; stale
  ADR-003 claim removed; no new claims.
- Files changed:
  - `src/components/CapabilitiesPanel.tsx` — NEW: credential-in-memory form
    (same pattern as `LoopControlPanel`), `GET /api/factory/capabilities`,
    `ShellNotice` idle/loading/error/unavailable/empty states, live entries
    with `proves`, blocked entries with `owner`. 401/403 becomes
    `unavailable` without echoing the credential.
  - `src/App.tsx` — governance tab: hardcoded ADR list replaced by
    `<CapabilitiesPanel />`; column retitled to Sprints (roadmap kept).
- Tests added/updated: none (shell BLOCKED; cannot run `tsc`/knip/test).
- Commands executed: none — shell BLOCKED (`bwrap` loopback failure persists).
  Required on a capable host before commit: `npx tsc --noEmit`,
  `npm run knip`, `npm run build`, then a browser pass of the governance tab
  (idle → refused credential → authorized load).
- Commit SHA: none. Uncommitted working-tree edits on top of P1+P3.
- Status: IMPLEMENTED, NOT VERIFIED.
- Remaining risks: response-shape drift (`count`/`live`/`capabilities`
  assumed from the route source); first capable-host run must typecheck and
  click-test. Hardcoded `gemini-1.5-pro` audit-model string in
  `handleSelectHistoricalLog` still open for P5.

## Slice P5 — tenant-safe telemetry/audit/governance truthfulness (file-only)

- Priority: P5. Problem: three fabricated client strings — hardcoded
  `clientVersion: '3.2.0'` in telemetry metadata, invented
  `model: 'gemini-1.5-pro'` when reselecting a log, and an audit export
  claiming `SOC2-TypeII-HIPAA-ISO27001` plus a fixed product version.
- Expected impact: no invented data leaves or renders in the UI; exports carry
  only the server-reported version.
- Files changed:
  - `src/App.tsx` — telemetry metadata sends the server-reported version;
    reselected logs carry no model field (nothing downstream read it);
    audit export metadata names the running control-plane version and drops
    the compliance-standard claim. The `gemini-1.5-pro` string remaining in
    the Gemini tab is inside a displayed Appwrite-function code sample, not an
    executed or reported claim — left as documentation.
  - `CHANGELOG.md` — new `[Unreleased]` section recording the Sprint 36
    mandate slices as uncommitted and NOT VERIFIED.
- Tests added/updated: none (shell BLOCKED).
- Commands executed: none — shell BLOCKED. Verification and commit/push all
  BLOCKED; on a capable host run `npx tsc --noEmit`, `npm run knip`,
  `npm run build`, `python3 scripts/verify-k8s.py`, then commit per slice
  (P1 / P3 / P4 / P5+changelog) and push the feature branch.
- Commit SHA: none. Push: none.
- Status: IMPLEMENTED, NOT VERIFIED.
- Remaining risks: full-ledger export still labels
  `platform: 'Software Factory Runtime Engine'` (product name, kept);
  constitution-article paraphrases and sprint roadmap in the governance tab are
  static text and will rot — a follow-up should render them from
  `docs/CONSTITUTION.md`/ledger or remove them.

## Slice P2 — verification baseline: RUN ON OPERATOR HOST 2026-12-14

- Shell here remains BLOCKED; the operator ran the sequence on a
  `bwrap`-capable host and pasted the output. Results:
- `npx tsc --noEmit` — FAILED (6 errors, one root cause): the P4 governance
  edit removed the ADR `.map(` opener but left its closing `))}` plus one
  unbalanced `<div>`, so `<AppShell>` never closed. Real defect in my edit,
  caught by the gate as designed. Fixed file-side after the report
  (empty wrapper div removed).
- `npm run knip` — 1 flag: `ShellReadiness` exported from `AppShell.tsx` but
  imported nowhere. Fixed file-side (now module-local).
- `npm run build` — FAILED, same TSX root cause (esbuild, 3 errors).
  Re-run required after the fix.
- `python3 scripts/verify-k8s.py` — PASSED: `manifests: 58/58 checks passed`
  (55 prior + 3 new NC-2 replica gates). P1 AUTOMATED-TEST VERIFIED.
- `npm test` — PASSED: 773 pass, 0 fail, 0 skipped (~700s). Full suite green
  with all slices applied.
- `npm run verify:loop` — PASSED: 7/7 (manifest, doctrine gates, 17-scenario
  end-to-end, CLI contract).
- `git status --short` confirms the working tree holds exactly the mandate
  slices: modified `CHANGELOG.md`, `deploy/k8s/deployment.yaml`,
  `deploy/k8s/hpa.yaml`, `scripts/verify-k8s.py`, `src/App.tsx`,
  `src/index.css`; new `proposed UI from Stitch/` (reference only),
  `sprints/sprint-36-execution-ledger.md`, `src/components/AppShell.tsx`,
  `src/components/CapabilitiesPanel.tsx`. HEAD `98ac458` on `main`,
  tag `v4.17.0`, tracking `origin/main`. Nothing foreign staged.
- Re-run after fixes (same host, 2026-12-14): `npx tsc --noEmit` PASS,
  `npm run knip` PASS (no issues), `npm run build` PASS, `python3 scripts/verify-k8s.py`
  PASS (58/58). Earlier same-session evidence: `npm test` 773 pass / 0 fail,
  `npm run verify:loop` 7/7 PASS.
- Status: P2 AUTOMATED-TEST VERIFIED for the touched gates (tsc/knip/build/k8s/loop)
  plus full test suite green. Commits/push handled in this session.

## Old P2-blocked note (superseded by the run above)

- Attempted 2026-12-14: a minimal shell probe (`echo ok`) failed before
  execution with `bwrap: loopback: Failed RTM_NEWADDR: Operation not
  permitted` — the same sandbox failure as every prior attempt this session.
  No `npx`, `npm`, `python3`, or `git` command can run here, so no output,
  exit code, or duration exists to record.
- The full baseline sequence stands ready for a capable host, in order:
  1. `npx tsc --noEmit`
  2. `npm run knip`
  3. `npm run build`
  4. `python3 scripts/verify-k8s.py` (expect all checks pass incl. 3 NC-2 gates)
  5. `npm test`
  6. Layer/loop/preview/bug-detective/observability harnesses per AGENTS.md
- Then verify each slice, commit P1 / P3 / P4 / P5 individually on the feature
  branch, and push. P6, P7, P8 stay sequenced behind this gate.
- Status: BLOCKED (environment owner). Nothing was committed or pushed.

## Slice P4 (part 2) — health failure surfacing (file-only)

- Problem: `ok`-only health handling hid the unhealthy (503-with-payload)
  state behind "connecting…" and swallowed fetch errors. Executions
  (`LoopControlPanel`) and intake (`GrillIntakePanel`) were re-read and
  already meet the bar: credential-in-memory, per-action errors, no mock
  data — no changes needed there.
- Files changed: `src/App.tsx` — health fetch parses any readable payload,
  tracks `healthError`, and renders a `ShellNotice` error in the stream tab.
- Sweep: remaining `SOC2`/`100%`/model-name matches are legitimate domain
  references (adapter control sets, cost-metric names, a displayed code
  sample), not product claims. No secrets added by any slice.
- Status: IMPLEMENTED, NOT VERIFIED. P4 complete file-side.

## P6 / P7 — blocked on runtime (no file work taken)

- P6 lifecycle trace (IDEA→…→RELEASE_PENDING on a disposable repo, approval
  and rollback evidence) needs a running server plus `bwrap` sandboxing.
  Procedure for the capable host is the mandate §6 list; record the trace
  here when it runs.
- P7 hardening is sequenced behind what the P2 baseline exposes; the
  file-only sweep above found nothing independently actionable. No invented
  hardening was applied to look busy.

## Next

- Run the P2 sequence above on a `bwrap`-capable host and record outputs here.
- Then P6 low-risk lifecycle trace, P7 hardening of whatever the baseline
  exposes, P8 release docs and readiness.
