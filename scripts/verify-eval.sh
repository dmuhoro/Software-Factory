#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# AI EVAL BENCHMARK GATE — deterministic, offline by default.
# Fails closed on regression, forbidden test edits, or budget breach.
# Unknown cost is reported as unknown, never as zero.
set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }

WORK="${SF_EVAL_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-eval-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

SUITE="${1:-evals/benchmark_suite.json}"
OUT="$WORK/scorecard.json"

echo "═══ EVAL-1  deterministic benchmark suite runs offline (no model, no network) ═══"
if npx tsx scripts/run-eval.ts --suite "$SUITE" --out "$OUT" --now "2026-12-17T00:00:00Z" > "$WORK/eval.log" 2>&1; then
  ok "eval suite passed (all outcomes matched expected)"
else
  code=$?
  bad "eval suite passed" "exit $code $(tail -5 "$WORK/eval.log" | tr '\n' ' ')"
fi

echo "═══ EVAL-2  scorecard is machine-readable and honest about cost ═══"
if [ -f "$OUT" ]; then
  if node -e "const s=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); if(s.overall_pass!==true) process.exit(2); if(s.metrics.total_cost_usd!==null) process.exit(3); if(s.metrics.unknown_cost_tasks!==s.totals.tasks) process.exit(4); if(s.totals.forbidden_edits<1) process.exit(5); console.log('ok');" "$OUT" > "$WORK/check.txt" 2>&1; then
    ok "scorecard records overall_pass, unknown cost (not zero), and forbidden-edit block"
  else
    bad "scorecard records overall_pass, unknown cost (not zero), and forbidden-edit block" "$(cat "$WORK/check.txt" | tr '\n' ' ')"
  fi
else
  bad "scorecard exists" "missing $OUT"
fi

echo "═══ EVAL-3  harness unit tests pass ═══"
if npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/eval-harness.test.ts > "$WORK/tests.log" 2>&1; then
  ok "eval harness tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "eval harness tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo
echo "════ EVAL GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
