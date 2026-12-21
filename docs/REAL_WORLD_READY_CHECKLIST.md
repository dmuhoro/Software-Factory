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
- Refusing to spend another model call on a failure signature already recorded for that unit
  (`npm run verify:repeat-failure`); a past failure alone never blocks a fresh first attempt.
- Producing a verified commit, a run report, durable evidence, and (when a model provider
  is configured) token/latency/cost traces for model calls.
- Running the **deterministic AI eval gate** (`npm run verify:eval`) as a regression/budget
  check before shipping a loop change. Offline by default; it reports unknown cost honestly.
- Exercising the **deploy adapter contract** (`npm run verify:deploy-adapter`) against
  Railway (primary target) and the LocalStack lab seam in dry-run. A live push stays an
  operator-owned boundary: `SF_ADAPTER_LIVE=1` plus the target credential name are required.

## Not ready for (explicit limits)

- Horizontal scale or a second writer (NC-2, ADR-015). Run exactly one replica.
- Unattended production promotion without an operator-owned approval/deploy boundary.
- External identity provider / interactive login (credentials are tenant-scoped secrets).
- Dashboards, alerts, on-call, or SLO paging (metrics/health endpoints exist; operations do not).
- Hosted secret injection, container/microVM execution for untrusted code, or a fully
  managed cloud runtime owned by this repo.
- "Do anything end-to-end autonomously" for arbitrary non-technical work. Guided intake
  (Phase 4) compiles a constrained brief into the same gated loop; it does not remove gates.
- Let an ops-chamber contract execute itself. The adapter (ADR-022) only compiles an accepted
  `job` into a task document; it does not start a run, write a ledger, grant a secret or push.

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

A non-technical operator starts one step earlier: write a plain brief (goal, inputs,
acceptance checks, expected output) and compile it to a task document first — offline,
deterministic, held to the loop's own parser:

```bash
npm run intake:compile -- --brief templates/guided-intake/brief.example.json --provider <provider-id> --model <model-name> --out /tmp/intake-task.md
```

One brief compiles to exactly one milestone; the compiler removes no gate.

The private ops-chamber emits a v1 contract rather than a brief. On the integration branch the
same document can be reached by compiling an accepted job contract; the adapter refuses offers,
prices, foreign targets and credentials by name:

```bash
npm run contract:compile -- --contract test/fixtures/chamber-contract/job.valid.json --out /tmp/chamber-task.md
```

This is a compile step, not an execution or an approval.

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
npm run verify:eval              # deterministic eval regression/budget gate
npm run verify:deploy-adapter    # 4-hook deploy contract, dry-run default, live refusal
npm run verify:guided-intake     # brief-to-task-document compiler, parser-held, deterministic
npm run verify:chamber-contract  # ops-chamber job contracts, named refusals, parser-held output
```

### 7. Exercise a deploy adapter (dry-run by default)

```bash
npm run deploy:adapter -- --adapter railway --unit demo --deploy --json
npm run deploy:adapter -- --adapter aws-local --unit demo --deploy --json
# receipts land in .data/deploy-audits/<unit>/
# live requires BOTH SF_ADAPTER_LIVE=1 and --env-name <TARGET_CREDENTIAL> from the operator env;
# values are never accepted in argv or written to a receipt.
```

## Evidence rule

A capability is "ready" only when a named command demonstrates it on the real path and the
result is recorded. A blocked capability names its owner. See `GET /api/factory/capabilities`
and the README capability table (generated from `src/services/capabilityManifest.ts`).
