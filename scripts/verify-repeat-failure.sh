#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# ANTI-REPEAT GATE — deterministic, offline, model-free proof that a repeated failure is refused
# at the real pre-model boundary, and that the pure decision service stays free of I/O and models.
set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }

WORK="${SF_REPEAT_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-repeat-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

echo "═══ REPEAT-1  the gate is declared, hooked, classified and pinned ═══"
if npx tsx scripts/doctrine-manifest.ts --check > "$WORK/manifest.log" 2>&1; then
  ok "doctrine manifest verified ($(tail -1 "$WORK/manifest.log"))"
else
  bad "doctrine manifest verified" "$(tr '\n' ' ' < "$WORK/manifest.log" | cut -c1-300)"
fi
if grep -q "'repeat-failure'," src/services/gateIds.ts \
  && grep -q '"repeat-failure"' doctrine/hooks/hooks.json \
  && grep -q "'repeat-failure': 'policy'," src/services/loopFailureClass.ts \
  && grep -q '"enforcement": "repeat-failure"' doctrine/rules/rules.json; then
  ok "gate id, hook, failure class and doctrine rule all present"
else
  bad "gate id, hook, failure class and doctrine rule" "one of the four declarations is missing"
fi

echo "═══ REPEAT-2  the decision service stays pure and has no second ledger ═══"
if ! grep -Eq 'DurableStore|ImplementerService|fetch\(|FrontierModelService|new Date|Math\.random|node:fs' src/services/repeatFailureService.ts; then
  ok "no store, model, clock, randomness or file I/O in the decision service"
else
  bad "pure decision service" "a runtime dependency leaked into src/services/repeatFailureService.ts"
fi

echo "═══ REPEAT-3  real loop runs refuse repeats before the model call ═══"
if npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/repeat-failure.test.ts > "$WORK/tests.log" 2>&1; then
  ok "anti-repeat tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "anti-repeat tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo
echo "════ ANTI-REPEAT GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
