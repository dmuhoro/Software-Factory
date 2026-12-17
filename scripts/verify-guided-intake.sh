#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# GUIDED INTAKE GATE — deterministic, offline, model-free.
# Fails closed when a brief the loop's parser would refuse is not refused here first,
# when the compiler is not byte-identical across runs, or when the eval suite's own
# non-technical intake shape stops compiling.
set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }

WORK="${SF_INTAKE_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-intake-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

BRIEF="templates/guided-intake/brief.example.json"
OUT="$WORK/intake-task.md"
OUT2="$WORK/intake-task-again.md"

echo "═══ GUIDED-1  the example brief compiles to a task document ═══"
if npx tsx scripts/compile-intake.ts --brief "$BRIEF" --provider test-provider --model test-model --out "$OUT" > "$WORK/compile.json" 2> "$WORK/compile.err"; then
  ok "example brief compiled: $(head -c 160 "$WORK/compile.json")"
else
  bad "example brief compiled" "$(head -c 300 "$WORK/compile.err" | tr '\n' ' ')"
fi

echo "═══ GUIDED-2  compilation is deterministic and parser-held ═══"
if [ -f "$OUT" ] && npx tsx scripts/compile-intake.ts --brief "$BRIEF" --provider test-provider --model test-model --out "$OUT2" >/dev/null 2>&1 && cmp -s "$OUT" "$OUT2"; then
  ok "same brief, byte-identical document"
else
  bad "same brief, byte-identical document" "second compile differs or failed"
fi
cat > "$WORK/parse-check.ts" <<EOF
import fs from 'node:fs';
import { parseTaskDocument } from '$APP/src/services/taskDocumentService';
const file = process.argv[2] ?? process.argv[1];
const doc = parseTaskDocument(fs.readFileSync(file, 'utf8'));
if (doc.milestones.length !== 1 || !doc.defaultVerify) process.exit(1);
console.log('parsed');
EOF
if [ -f "$OUT" ] && npx tsx "$WORK/parse-check.ts" "$OUT" > "$WORK/parse.txt" 2>&1; then
  ok "compiled document passes the loop's own parser ($(cat "$WORK/parse.txt"))"
else
  bad "compiled document passes the loop's own parser" "$(head -c 300 "$WORK/parse.txt" | tr '\n' ' ')"
fi

echo "═══ GUIDED-3  malformed briefs are refused by name before any work starts ═══"
refused() {
  local expect="$1"; shift
  local err="$WORK/refused-$expect.err"
  if npx tsx scripts/compile-intake.ts "$@" > /dev/null 2> "$err"; then
    bad "refused with $expect" "the brief compiled when it should not have"
  elif grep -q "$expect" "$err"; then
    ok "refused with $expect"
  else
    bad "refused with $expect" "$(head -c 200 "$err" | tr '\n' ' ')"
  fi
}
# Empty-goal variant: same shape, blank goal — must name LOOP_INTAKE_GOAL_REQUIRED.
node -e "const fs=require('fs'); const b=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); b.goal='  '; fs.writeFileSync(process.argv[2], JSON.stringify(b));" "$BRIEF" "$WORK/blank-goal.json"
refused LOOP_INTAKE_GOAL_REQUIRED --brief "$WORK/blank-goal.json" --provider test-provider --model test-model --out "$WORK/x.md"
node -e "const fs=require('fs'); const b=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); b.acceptance_checks=[]; fs.writeFileSync(process.argv[2], JSON.stringify(b));" "$BRIEF" "$WORK/no-checks.json"
refused LOOP_INTAKE_CHECKS_REQUIRED --brief "$WORK/no-checks.json" --provider test-provider --model test-model --out "$WORK/x.md"
if npx tsx scripts/compile-intake.ts --brief "$BRIEF" --provider test-provider --out "$WORK/x.md" > /dev/null 2> "$WORK/nomodel.err"; then
  bad "missing model is refused" "compiled without provider/model"
elif grep -q 'LOOP_INTAKE_MODEL_REQUIRED' "$WORK/nomodel.err"; then
  ok "missing model is refused with LOOP_INTAKE_MODEL_REQUIRED"
else
  bad "missing model is refused" "$(head -c 200 "$WORK/nomodel.err" | tr '\n' ' ')"
fi

echo "═══ GUIDED-4  the eval suite's non-technical intake shape still compiles ═══"
if node -e "
const fs = require('fs');
const suite = JSON.parse(fs.readFileSync('evals/benchmark_suite.json', 'utf8'));
const intake = suite.tasks.find((t) => t.id === 'nontech-01-clinic-intake-report').intake;
if (!intake || typeof intake.goal !== 'string' || !Array.isArray(intake.acceptance_checks) || !intake.acceptance_checks.length) process.exit(1);
intake.providerId = 'test-provider'; intake.model = 'test-model';
fs.writeFileSync(process.argv[1], JSON.stringify(intake));
" "$WORK/eval-intake.json" && npx tsx scripts/compile-intake.ts --brief "$WORK/eval-intake.json" --out "$WORK/eval-task.md" > /dev/null 2>&1; then
  ok "evals nontech-01 intake compiles"
else
  bad "evals nontech-01 intake compiles" "the benchmark shape drifted from the brief contract"
fi

echo "═══ GUIDED-5  harness unit tests pass ═══"
if npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/guided-intake.test.ts > "$WORK/tests.log" 2>&1; then
  ok "guided intake tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "guided intake tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo
echo "════ GUIDED INTAKE GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
