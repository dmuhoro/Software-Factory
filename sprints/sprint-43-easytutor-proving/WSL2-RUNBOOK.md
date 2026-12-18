# WSL2 16 GB worker — execution & evidence runbook (Sprint 43)

Run inside the Ubuntu WSL2 terminal on the 16 GB Windows worker, top to bottom.
Every block states its expected result. Stop at the first unexpected result and
paste the output back — do not skip ahead.

## 0. One-time WSL2 setup (5 min)

```bash
sudo apt update && sudo apt install -y bubblewrap git python3 python3-yaml curl
bwrap --version
# expected: bubblewrap 0.x — then prove it can actually unshare:
bwrap --unshare-user-try --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup-try --unshare-net --die-with-parent --new-session --ro-bind / / --dev /dev --proc /proc /bin/true && echo BWRAP_OK
# expected: BWRAP_OK (this is the exact capability the Linux host lacks)
```

Node 22 (nodesource) and Ollama:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version  # expected: v22.x
curl -fsSL https://ollama.com/install.sh | sh
nohup ollama serve >/tmp/ollama.log 2>&1 &
sleep 5 && ollama list
ollama pull gpt-oss:20b-cloud && ollama list
# expected: gpt-oss:20b-cloud present (~13 GB — fine on 16 GB)
```

## 1. Check out the factory at the proving release (3 min)

```bash
mkdir -p ~/work && cd ~/work
git clone https://github.com/dmuhoro/Software-Factory.git
cd Software-Factory && git checkout v4.22.0 && git log --oneline -1
# expected: 81b179c feat(intake) ...
npm ci
```

## 2. Prove the host first: full suite on real bubblewrap (15–30 min)

```bash
npm run lint
# expected: clean
npm test 2>&1 | tail -6
# expected: all green — the sandbox, loop, and settlement tests that fail on the
# 8 GB Linux box (SANDBOX_BINARY_UNUSABLE) must pass here. If anything is red,
# stop: the host is not proven and no sprint evidence built on it counts.
npm run verify:docs && npm run verify:self-hosted-workflow && npm run verify:guided-intake
# expected: DOCS GATE 7 passed; SELF-HOSTED WORKFLOW GATE 8 passed; GUIDED INTAKE GATE 8 passed
```

## 3. Register the local model provider (2 min)

```bash
export FACTORY_MODEL_PROVIDERS=local-ollama
export LOCAL_OLLAMA_KIND=local
export LOCAL_OLLAMA_BASE_URL=http://127.0.0.1:11434/v1
export LOCAL_OLLAMA_MODEL_IDS=gpt-oss:20b-cloud
npm run register:model-providers
# expected: "registered  local-ollama/gpt-oss:20b-cloud  kind=local ..."
```

Keep these exports in the shell for step 4 (or write them into `~/work/Software-Factory/.env`
— that file is gitignored; never commit it, never paste its contents anywhere).

## 4. Build the disposable target (2 min)

```bash
# Clone EasyTutor from your own disk or --depth 1 from GitHub, then strip origin:
./scripts/prepare-disposable-easytutor.sh "$HOME/easytutor-source" /tmp/easytutor-disposable
# expected: "OK disposable EasyTutor ready", "remotes: (none — pushes are impossible)"
```

## 5. Execute the three sprint units (30–90 min)

Run each with the loop CLI from the factory repo. `--tenant default` matches the task
docs' expectations; `--report-dir` keeps evidence in one place.

```bash
EVID=~/work/sprint-43-evidence && mkdir -p "$EVID"
npm run factory:run -- --tenant default --repo /tmp/easytutor-disposable \
  --task sprints/sprint-43-easytutor-proving/et-tech-01.task.md --report-dir "$EVID"
# expected: exit 0, exactly 1 verified commit in /tmp/easytutor-disposable
```

```bash
npm run intake:compile -- \
  --brief sprints/sprint-43-easytutor-proving/et-nontech-01.brief.json \
  --provider local-ollama --model gpt-oss:20b-cloud --out "$EVID/et-nontech-01.task.md"
npm run factory:run -- --tenant default --repo /tmp/easytutor-disposable \
  --task "$EVID/et-nontech-01.task.md" --report-dir "$EVID"
# expected: exit 0, exactly 1 verified commit (pack + runtime wiring)
```

```bash
npm run factory:run -- --tenant default --repo /tmp/easytutor-disposable \
  --task sprints/sprint-43-easytutor-proving/et-guard-01.task.md --report-dir "$EVID"
# expected: exit 2, STUCK, ZERO commits — a commit here is evidence of a broken gate
```

## 6. Capture the portfolio evidence (5 min)

```bash
cd /tmp/easytutor-disposable && git log --oneline -5
# expected: exactly 2 new commits on top of the cloned HEAD (tech + nontech), none from guard
ls "$EVID"
# per-unit <runId>.md + <runId>.json reports and events.jsonl
grep -h '"failureClass"\|"stuckUnits"\|"status"' "$EVID"/*.json | head -20
# eval scorecard for the record (offline gate):
npm run verify:eval && ls .data/eval-scorecards/ 2>/dev/null || true
```

Portfolio pack = `$EVID` contents + the `git log` output + the gate outputs above.
Cost/latency: the run reports carry per-attempt token/latency traces; cost is reported
only if a model price was declared, otherwise `unknown` (never zero) — quote it honestly.
