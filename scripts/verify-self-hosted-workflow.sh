#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# SELF-HOSTED RUNNER WORKFLOW GATE (Phase 3).
# A workflow that never runs is indistinguishable from one with nothing to do. This gate proves
# it parses, lints, targets only labelled self-hosted runners, carries no secret context, and
# that the operator runbook names the Tailscale/LAN topology it depends on.
set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }
WORK="${SF_SELFHOST_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-selfhost-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

WF=".github/workflows/self-hosted-verify.yml"
CFG=".github/actionlint.yaml"
RUNBOOK="docs/SELF_HOSTED_RUNNER_RUNBOOK.md"

echo "═══ RUNNER-1  actionlint + YAML parse ═══"
if command -v actionlint >/dev/null 2>&1; then
  if actionlint -config-file "$CFG" "$WF" > "$WORK/actionlint.log" 2>&1; then
    ok "workflow passes actionlint with custom runner labels"
  else
    bad "actionlint" "$(head -c 400 "$WORK/actionlint.log" | tr '\n' ' ')"
  fi
else
  bad "actionlint is available" "install actionlint (cloud verify.yml pins rhysd/actionlint:1.7.7); refusing to claim a lint that did not run"
fi
if python3 -c "import yaml; yaml.safe_load(open('$WF'))" 2> "$WORK/yaml.err"; then
  ok "workflow is valid YAML"
else
  bad "workflow is valid YAML" "$(head -c 300 "$WORK/yaml.err" | tr '\n' ' ')"
fi

echo "═══ RUNNER-2  labelled self-hosted targets, no secret context ═══"
if python3 - "$WF" <<'PY' 2> "$WORK/labels.err"
import sys, yaml
d = yaml.safe_load(open(sys.argv[1]))
jobs = list((d.get('jobs') or {}).values())
assert len(jobs) == 2, 'expected exactly two jobs'
labels = [j.get('runs-on') or [] for j in jobs]
assert {'self-hosted', 'linux', 'x64', 'sf-verify'} <= set(labels[0]), labels[0]
assert {'self-hosted', 'windows', 'x64', 'sf-ui'} <= set(labels[1]), labels[1]
PY
then
  ok "Linux sf-verify and Windows sf-ui jobs target labelled self-hosted runners"
else
  bad "runner labels" "$(head -c 300 "$WORK/labels.err" | tr '\n' ' ')"
fi
if ! grep -q 'secrets\.' "$WF" && ! grep -q 'pull_request_target' "$WF" && grep -q 'workflow_dispatch:' "$WF"; then
  ok "manual trigger only; no secrets context and no pull_request_target"
else
  bad "runner trust boundary" "found a secret context, a fork-trigger path, or no workflow_dispatch"
fi
if grep -qE '^\s*(push|pull_request):' "$WF"; then
  bad "manual trigger only" "an automatic trigger would send untrusted code to a private runner"
else
  ok "no automatic trigger sends untrusted code to the runner"
fi
if ! grep -qE '^\s*concurrency:\s*$' "$WF"; then
  ok "no workflow-level concurrency group blocks a later dispatch"
else
  bad "dispatch availability" "a workflow-level concurrency group holds new runs pending behind a queued Windows job"
fi

echo "═══ RUNNER-3  required gates are present ═══"
GATES=("npm ci" "npm run lint" "npm run knip" "npm run verify:eval" "npm run verify:deploy-adapter" "npm run verify:guided-intake" "npm run verify:chamber-contract" "npm run verify:chamber-intake" "npm run verify:repeat-failure" "npm run verify:docs" "npm run verify:secrets" "verify-release.sh --pre-release" "bwrap --version" "npm run build")
MISSING=""
for gate in "${GATES[@]}"; do
  grep -Fq "$gate" "$WF" || MISSING="$MISSING $gate"
done
if [ -z "$MISSING" ]; then ok "all credential-free gates are wired"; else bad "gate coverage" "$MISSING"; fi

echo "═══ RUNNER-4  runbook and actionlint label config ═══"
if [ -f "$RUNBOOK" ] && grep -qi 'tailscale' "$RUNBOOK" && grep -qi 'LAN' "$RUNBOOK" && grep -q '16 GB' "$RUNBOOK" && grep -q 'sf-verify' "$RUNBOOK" && grep -q 'sf-ui' "$RUNBOOK"; then
  ok "runbook names Tailscale, LAN fallback, 16 GB Windows worker and both labels"
else
  bad "runbook topology" "missing Tailscale/LAN/16 GB/labels in $RUNBOOK"
fi
if [ -f "$CFG" ] && grep -q 'sf-verify' "$CFG" && grep -q 'sf-ui' "$CFG"; then
  ok "actionlint knows the operator's custom labels"
else
  bad "actionlint label config" "$CFG does not declare both labels"
fi

echo
echo "════ SELF-HOSTED WORKFLOW GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
