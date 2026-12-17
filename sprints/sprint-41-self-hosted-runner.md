# Sprint 41 — Phase 3: Self-hosted runner wiring + runbook

**Status:** prepared · **Date:** 2026-12-17 · **Release:** v4.21.0

## Goal

Offload heavy verification work to the operator's 16 GB Windows worker over LAN/Tailscale
while the 8 GB Linux box stays the control plane — without ever handing a private runner
untrusted code or a repository secret. The runner registration, WSL2/Docker/LocalStack
setup, and Tailscale wiring are operator actions; this repo authors only the workflow,
the trust boundary, and the runbook.

## Delivered

- `.github/workflows/self-hosted-verify.yml` — operator-triggered (`workflow_dispatch` only,
  never `push`/`pull_request`/`pull_request_target`) with two jobs on labelled runners:
  `linux-control-plane` on `[self-hosted, linux, x64, sf-verify]` runs every
  credential-free gate (`npm ci`, lint, knip, `verify:eval`, `verify:deploy-adapter`,
  `verify:docs`, `verify:secrets`, `verify-release.sh --pre-release`, bwrap preflight,
  build); `windows-ui-worker` on `[self-hosted, windows, x64, sf-ui]` is build-only
  (types + UI build — a sandbox or loop gate there would be a false claim).
  No `secrets.*` context anywhere; a job lands only on the matching labelled runner,
  otherwise it stays queued (the honest failure mode).
- `.github/actionlint.yaml` — declares the operator's custom `sf-verify`/`sf-ui` labels so
  the lint the cloud workflow pins also accepts this one.
- `docs/SELF_HOSTED_RUNNER_RUNBOOK.md` — the operator procedure: WSL2 `.wslconfig` cap,
  Docker, LocalStack, Tailscale + LAN fallback, `DOCKER_HOST` over the tailnet only,
  firewall notes, runner registration, and what this repo explicitly does not do.
- `test/self-hosted-workflow.test.ts` — the trust boundary as part of `npm test`: exact
  labels, no secret context, no automatic trigger, credential-free gate list, Windows
  job stays build-only, runbook names the topology.
- `scripts/verify-self-hosted-workflow.sh` (`npm run verify:self-hosted-workflow`) —
  actionlint + YAML parse, label assertions, trust-boundary grep, gate coverage, and the
  runbook/label-config check. The workflow itself runs this gate on the labelled runner.
- README `Verifying` section points at the workflow + runbook; CHANGELOG entry and
  release bump (4.21.0 across `package.json`, `package-lock.json`, `CHANGELOG.md`,
  `deploy/k8s/deployment.yaml`).

## Evidence

Covering gates (each names the real path; none was re-run in the release session — the
sandbox was unavailable, see Limits):

- `npx tsx --test ... test/self-hosted-workflow.test.ts` — 4/4 boundary assertions
- `npm run verify:self-hosted-workflow` — actionlint + parse + labels + trust + gates + runbook
- `npm run verify:docs` — README/runbook/constitution agreement

## Limits / honesty

- The workflow file, runbook, test, and verify script were authored in-tree; the release
  session's execution sandbox was unavailable (`bwrap` setup failed before any command
  started), so the gate re-runs, the commit, the tag (`v4.21.0`), and the push are
  operator steps — the exact commands are listed in the release handoff.
- No cloud credential is in the repo; no runner is registered from here. A workflow that
  never runs is indistinguishable from one with nothing to do — the first honest proof is
  a queued-then-green run on the operator's own runner.
- This is not hosted CI, not a second writer, and not a production deploy claim.
