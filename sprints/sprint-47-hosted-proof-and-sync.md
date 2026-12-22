# Sprint 47 — Hosted verification proof, runner least privilege, and synced main

**Status:** shipped · **Date:** 2026-12-22 · **Release:** v4.25.1 · **Branch:** `integration/chamber-job-intake` → `main`

## Goal

Bring the operator-owned verification infrastructure to life: prove the default-branch hosted
workflow on real hardware, bring the chamber job-intake slice (Sprint 46) to a green release,
apply ADR-014 §2 least privilege to the Actions runner where the host permits, and sync all
incremental work to `main` without destroying divergent local history.

## Delivered

1. **Hosted proof on the default branch.** After `v4.24.0` (`d24ec49`) was fast-forwarded onto
   `main`, `self-hosted-verify.yml` was dispatched on `main`
   (https://github.com/dmuhoro/Software-Factory/actions/runs/50996029183). The Linux control-plane
   job was claimed by the labelled operator runner `sf-linux-verify` and **succeeded**.
2. **Chamber job intake bridge shipped (Sprint 46).** `recordChamberJobIntake` records one bounded
   `IDEA` intake through `FactoryJobService` for an accepted `kind: job` contract and refuses
   offers, priced/fractional money, note bodies, malformed checks and blank tenants by name. It is
   now a declared live capability (`npm run verify:chamber-intake`) and a credential-free step in
   the hosted Linux workflow.
3. **Least-privilege runner helper (ADR-014 §2).** `deploy/host/rehome-actions-runner.sh` supplies
   a fail-closed `--check` and a `sudo`-only re-home path that moves the existing GitHub Actions
   runner registration onto a dedicated unprivileged `sfci` system account (no new token, no
   secret read). `docs/SELF_HOSTED_RUNNER_RUNBOOK.md` §2b documents the operator commands.
4. **Divergent local `main` resolved non-destructively.** The three stale local-only commits
   (`1905ca3`, `b2d2a77`, `1c552bc`, dated 2026-12-14) are preserved on
   `backup/stale-main-sprint36` and pushed to origin; local `main` was reset to `origin/main`.
   Nothing was deleted or force-pushed.
5. **Hosted dispatch hotfix (`v4.25.1`).** A workflow-level `concurrency` group keyed on
   `workflow+ref` made the `v4.25.0` dispatch (`51017671878`) sit `pending` for 24+ minutes behind
   the earlier run's queued Windows job (`50996029183`). Removed the group and pinned the rule in
   `scripts/verify-self-hosted-workflow.sh` and `test/self-hosted-workflow.test.ts`; both were
   observed red with the group restored (`8 passed / 1 failed`; `4 passed / 1 failed`) and green
   once removed (`9/0`; `5/0`).

## Decision on the stale local `main` commits

**Keep them on a backup branch; do not merge them into `main`.** They are eight days older than
the v4.24.0 line, contain only two files absent from HEAD (`src/components/AppShell.tsx`,
`sprints/sprint-36-execution-ledger.md`) plus older variants of files the main line has since
superseded. Merging them over `main` would remove 121 files of newer work (+649 / -7606 in
`git diff --stat HEAD..main`). Preserving them on a named, pushed branch keeps the work recoverable
while removing local divergence so `main` always mirrors the remote release line.

## Observed evidence

```text
Hosted run 50996029183 @ d24ec49 (v4.24.0, main)
  Linux control plane (credential-free gates) — success on sf-linux-verify
  job 157437627400, 07:02:20Z–07:12:11Z
  bwrap --unshare-* smoke test: "self-hosted runner can unshare and run a process"
  workflow gate 8/0 · eval 3/0 · deploy-adapter 6/0 · guided-intake 8/0
  chamber-contract 10/0 · anti-repeat 4/0 · docs 7/0 · secrets passed
  release --pre-release 10/0/0
  Windows 16 GB UI worker (build only): queued — no sf-ui runner online

Hosted dispatch availability defect and fix:
  run 51017671878 @ 9a7f97c (v4.25.0, main) sat `pending` 24m behind run 50996029183's
  queued Windows job because of the workflow-level `concurrency` group
  run 50996029183 cancelled; concurrency group removed in 9035df6 (v4.25.1)
  negative control: group restored → verify:self-hosted-workflow 8/1, workflow test 4/1
  restored workflow SHA-256: 7442f7099091822d34417affd04cee59d7b617e2426f48d61f42be244f6fce2e

Final hosted proof after the fix (run 51025380776 @ e945d3a, v4.25.1, main):
  Linux control plane (credential-free gates) — success on sf-linux-verify
  job 157535566149, 09:43:55Z–09:52:59Z
  bwrap preflight passed; workflow gate 9/0; eval 3/0; deploy-adapter 6/0
  guided-intake 8/0; chamber-contract 10/0; chamber-intake 12/0; anti-repeat 4/0
  docs 7/0; secrets passed; release --pre-release 10/0/0
  Windows 16 GB UI worker (build only): queued — no sf-ui runner online

Local full verification on the release tree:
  npm run verify → lint, knip, npm test 824 passed / 0 failed,
                   build, Layer 4 42 passed / 0 failed
  npm run verify:chamber-intake → 12 passed / 0 failed
  npm run verify:chamber-contract → 10 passed / 0 failed
  npm run verify:repeat-failure → 4 passed / 0 failed
  npm run verify:self-hosted-workflow → 9 passed / 0 failed
  npm run verify:docs → 7 passed / 0 failed
  bash scripts/verify-release.sh --pre-release → 10 passed / 0 failed / 0 skipped
  npm run verify:secrets and git diff --check → clean

bash deploy/host/rehome-actions-runner.sh --check --runner-dir /home/daniel-muhoro/actions-runner-sf
  ═══ ADR-014 §2 runner account check: sfci ═══
  FAIL dedicated account 'sfci' does not exist
  FAIL cannot verify group membership: 'sfci' does not exist
  FAIL 'sfci' does not own a private primary group
  FAIL Runner.Listener runs as 'daniel-muhoro', expected 'sfci'
  PASS runner process is non-root (uid 1000)
  FAIL runner dir, _work or _diag is not owned by 'sfci'
  FAIL systemd runner unit is missing or does not set User=sfci
  ═══ CHECK: 1 passed, 6 failed ═══  (exit 1, fail closed)
```

## Blocked / operator-owned

- **Runner re-home needs interactive `sudo`.** `sudo -n true` requires interactive authentication
  on this host, so `sfci` could not be created or the systemd unit changed from here. Owner:
  operator. After running the `sudo` command in `docs/SELF_HOSTED_RUNNER_RUNBOOK.md` §2b, re-run
  `--check` and re-dispatch `self-hosted-verify.yml` to prove the labelled runner still passes.
- **Windows `sf-ui` runner offline** (the hosted Windows job stays queued). Owner: operator.
- **No hosted proof of ADR-014's loop executor host** (tailnet bind, reboot-mid-run drill,
  credential file mode 600 root). The repo-side preflight `npm run verify:host` remains the named
  check; host provisioning stays operator-owned (ADR-014 §8).
- Prior limits are unchanged: no verified paying users or revenue, no public proof repo, and
  owner-blocked third-party data (Kays, AfroPay, StitchFlow, micro1/Mercor rates, 5 unreadable
  note JPGs, exposed-credential rotation).
