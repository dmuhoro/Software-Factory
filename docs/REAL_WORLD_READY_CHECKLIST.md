# Real-World Ready Checklist (controlled, technical operator)

This checklist defines what "real-world ready" means for Software Factory **today**.
It is intentionally narrow. It does not claim unrestricted autonomy, hosted production
operation, or end-to-end execution for any non-technical job.

## Ready for (controlled)

- A **technical operator** running a single-replica control plane on a machine they control.
- A **registered, low-risk project** where the operator can review evidence and hold the
  approval boundary.
- Running the unattended loop against a clean git repository with a task document that
  names real verification commands.
- Producing a verified commit, a run report, durable evidence, and (when a model provider
  is configured) token/latency/cost traces for model calls.

## Not ready for (explicit limits)

- Horizontal scale or a second writer (NC-2, ADR-015). Run exactly one replica.
- Unattended production promotion without an operator-owned approval/deploy boundary.
- External identity provider / interactive login (credentials are tenant-scoped secrets).
- Dashboards, alerts, on-call, or SLO paging (metrics/health endpoints exist; operations do not).
- Hosted secret injection, container/microVM execution for untrusted code, or a fully
  managed cloud runtime owned by this repo.
- "Do anything end-to-end autonomously" for arbitrary non-technical work. Guided intake
  (Phase 4) compiles a constrained brief into the same gated loop; it does not remove gates.

## Golden path (a stranger can follow)

Run these from a clean clone on a Linux machine with Node/npm and git installed.
Commands that need sandboxing require bubblewrap (`bwrap`); the preflight fails closed
when sandboxing is enabled but unavailable.

### 1. Install and verify

```bash
npm ci
npm run lint
npm test
npm run verify:docs
```

Expected: commands exit 0. `verify:docs` confirms README/manifest/codebase index/constitution
claims agree with the code.

### 2. Configure (names only — no values in git)

```bash
cp .env.example .env
# set required values locally (never commit .env):
#   FACTORY_TENANT_CREDENTIALS=tenantId:secret
#   FACTORY_API_KEY=...
# optional/local: ALLOW_INSECURE_LOCAL=1 FACTORY_DATA_DIR=./.data
# optional model egress: FACTORY_MODEL_ALLOWED_HOSTS=... FACTORY_ALLOWED_SECRET_REFS=...
```

The service refuses to start when required credentials are missing (fail closed).

### 3. Build and run the control plane

```bash
npm run build
npm start
# health: GET /api/factory/health  (readiness is a gate, not a cosmetic 200)
```

### 4. Run the unattended loop on a sample target (real path)

Prepare a clean git repo and a task document that names real verification commands, then:

```bash
npm run factory:run -- --repo /abs/path/to/clean-target-repo --task /abs/path/to/task.md
```

Expected evidence (all local, durable):
- exit code `0` when every unit is committed and verified (`1` refused, `2` stuck/blocked, `3` hard stop)
- a run report under `.data/loop-runs/` (or `--report-dir`)
- a JSONL event stream (`events.jsonl`) showing plan/implement/verify/commit/report stages
- git commits in the target repo only for verified units

### 5. Confirm cost/trace evidence (when a model provider is configured)

- Model calls record token/latency/cost traces through the sanctioned egress door (Layer 6).
- Cost is reported only when the operator declared a model price; unpriced calls are counted as
  unknown-cost, never reported as zero.
- Without a configured model provider, the loop refuses model work fail-closed; the deterministic
  gates and evidence surfaces above still verify.

### 6. Run the smallest relevant gate before shipping a change

```bash
npm run verify
# or the targeted verify:* script named by the capability you touched
```

## Evidence rule

A capability is "ready" only when a named command demonstrates it on the real path and the
result is recorded. A blocked capability names its owner. See `GET /api/factory/capabilities`
and the README capability table (generated from `src/services/capabilityManifest.ts`).
