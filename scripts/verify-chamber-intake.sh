#!/usr/bin/env bash
# CHAMBER JOB INTAKE GATE — deterministic, offline, credential-free.
# An accepted `kind: job` contract records exactly one bounded IDEA intake in the factory's
# own job ledger (the existing writer) and emits the parser-held task document. Offers,
# priced jobs, unknown fields and unsafe checks are refused at this boundary with a named
# code: no job is recorded and no document is written.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

# The tsx CLI wrapper needs a local IPC socket; where a sandbox forbids that socket the same
# file can be driven through node's own runner with the tsx loader instead. The default is
# the repo-conventional `npx tsx`, so CI and owner machines exercise the standard path.
TSX_CMD="${SF_TSX_CMD:-npx tsx}"

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }

WORK="${SF_CHAMBER_INTAKE_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-chamber-intake-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

FIXTURE="test/fixtures/chamber-contract/job.valid.json"
OUT="$WORK/intake-task.md"
OUT2="$WORK/intake-task-again.md"

cat > "$WORK/ledger-count.cjs" <<'EOF'
const fs = require('fs');
const path = require('path');
const dir = process.argv[2] ?? '';
const tenant = process.argv[3] ?? '';
let count = 0;
try {
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'software-factory.json'), 'utf8'));
  for (const job of Object.values(data.factoryJobs ?? {})) {
    if (job && job.tenantId === tenant) count += 1;
  }
} catch {
  count = 0;
}
console.log(count);
EOF

jobs_for() {
  node "$WORK/ledger-count.cjs" "$1" "$2" 2>/dev/null
}

echo "═══ INTAKE-1  the accepted job records one bounded IDEA intake ═══"
export FACTORY_DATA_DIR="$WORK/accept-data"
mkdir -p "$FACTORY_DATA_DIR"
if $TSX_CMD scripts/record-chamber-intake.ts --contract "$FIXTURE" --tenant founder --out "$OUT" > "$WORK/record.json" 2> "$WORK/record.err"; then
  JOB_STATUS="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).jobStatus)" "$WORK/record.json")"
  if [ "$JOB_STATUS" = "IDEA" ] && [ "$(jobs_for "$FACTORY_DATA_DIR" founder)" = "1" ] && [ -f "$OUT" ]; then
    ok "accepted job recorded: jobId $(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).jobId)" "$WORK/record.json"), status IDEA"
  else
    bad "accepted job recorded" "status=$JOB_STATUS jobs=$(jobs_for "$FACTORY_DATA_DIR" founder) doc=$([ -f "$OUT" ] && echo yes || echo no)"
  fi
else
  bad "accepted job recorded" "$(head -c 300 "$WORK/record.err" | tr '\n' ' ')"
fi

echo "═══ INTAKE-2  the same contract always yields the byte-identical document ═══"
export FACTORY_DATA_DIR="$WORK/accept-data-2"
mkdir -p "$FACTORY_DATA_DIR"
if $TSX_CMD scripts/record-chamber-intake.ts --contract "$FIXTURE" --tenant founder --out "$OUT2" > /dev/null 2>&1 && cmp -s "$OUT" "$OUT2"; then
  ok "same contract bytes, byte-identical task document"
else
  bad "same contract bytes, byte-identical task document" "second record differs or failed"
fi
cat > "$WORK/parse-check.mts" <<EOF
import fs from 'node:fs';
import { parseTaskDocument } from '$APP/src/services/taskDocumentService';
const doc = parseTaskDocument(fs.readFileSync(process.argv[2] ?? '', 'utf8'));
if (doc.milestones.length !== 1 || doc.defaultVerify !== 'npm run verify:chamber-contract') process.exit(1);
console.log('parsed');
EOF
if [ -f "$OUT" ] && $TSX_CMD "$WORK/parse-check.mts" "$OUT" > "$WORK/parse.txt" 2>&1; then
  ok "recorded document passes the loop's own parser ($(cat "$WORK/parse.txt"))"
else
  bad "recorded document passes the loop's own parser" "$(head -c 300 "$WORK/parse.txt" | tr '\n' ' ')"
fi

echo "═══ INTAKE-3  named refusals record no job and write no document ═══"
refused() {
  local expect="$1" label="$2" variant="$3" extra="$4"
  local err="$WORK/refused-$label.err"
  local out="$WORK/refused-$label.md"
  local datadir="$WORK/refused-$label-data"
  mkdir -p "$datadir"
  # shellcheck disable=SC2086
  if FACTORY_DATA_DIR="$datadir" $TSX_CMD scripts/record-chamber-intake.ts --contract "$variant" $extra --out "$out" > /dev/null 2> "$err"; then
    bad "refused: $label" "the contract was recorded when it should not have been"
  elif grep -q "$expect" "$err" && [ ! -e "$out" ] && [ "$(jobs_for "$datadir" founder)" = "0" ]; then
    ok "refused: $label ($expect), no job recorded, no document written"
  else
    bad "refused: $label" "$(head -c 220 "$err" | tr '\n' ' ')"
  fi
}

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.kind='offer';fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/offer.json"
refused CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE offer-kind "$WORK/offer.json" "--tenant founder"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.commercial.state='quoted';c.commercial.amount_minor=500000;fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/money.json"
refused CHAMBER_CONTRACT_MONEY_UNVERIFIED over-budget-job "$WORK/money.json" "--tenant founder"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.commercial.amount_minor=1.5;fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/fraction.json"
refused CHAMBER_CONTRACT_MONEY_NOT_INTEGER fractional-money "$WORK/fraction.json" "--tenant founder"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.notes='buyer called back';fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/notes.json"
refused CHAMBER_CONTRACT_UNKNOWN_FIELD note-body "$WORK/notes.json" "--tenant founder"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.acceptance_checks=['# not a command'];fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/check.json"
refused CHAMBER_CONTRACT_CHECK_MALFORMED malformed-check "$WORK/check.json" "--tenant founder"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));delete c.provider;fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/missing.json"
refused CHAMBER_CONTRACT_REQUIRED_FIELD missing-field "$WORK/missing.json" "--tenant founder"

echo "═══ INTAKE-4  a missing tenant is refused before the contract is read ═══"
if FACTORY_DATA_DIR="$WORK/refused-tenant-data" $TSX_CMD scripts/record-chamber-intake.ts --contract "$FIXTURE" --tenant "" --out "$WORK/refused-tenant.md" 2> "$WORK/refused-tenant.err"; then
  bad "refused: blank tenant" "the intake was recorded without a tenant"
elif grep -q "TENANT_CONTEXT_REQUIRED" "$WORK/refused-tenant.err" && [ ! -e "$WORK/refused-tenant.md" ]; then
  ok "refused: blank tenant (TENANT_CONTEXT_REQUIRED), nothing recorded or written"
else
  bad "refused: blank tenant" "$(head -c 220 "$WORK/refused-tenant.err" | tr '\n' ' ')"
fi

echo "═══ INTAKE-5  the bridge adds no writer, model, or shell ═══"
if ! grep -Eq 'DurableStore|factoryLoopRuns|ExecutionLoopService|ImplementerService|FrontierModelService|child_process|execFileSync|spawnSync|fetch\(' src/services/chamberJobIntakeService.ts; then
  ok "ledger reached only through FactoryJobService; no run, model, or shell in the bridge"
else
  bad "no second writer in the bridge" "a runtime dependency leaked into src/services/chamberJobIntakeService.ts"
fi

echo "═══ INTAKE-6  intake unit tests ═══"
if $TSX_CMD --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/chamber-job-intake.test.ts > "$WORK/tests.log" 2>&1; then
  ok "intake tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "intake tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo
echo "════ CHAMBER INTAKE GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
