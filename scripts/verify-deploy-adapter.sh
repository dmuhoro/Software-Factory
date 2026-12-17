#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# DEPLOY ADAPTER CONTRACT GATE (Phase 2).
# Dry-run is default and needs no credential; live is refused without the operator gate AND
# the target's credential names. Healthcheck failure invokes rollback and writes an audit receipt.
set -uo pipefail
unset SF_ADAPTER_LIVE
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }
WORK="${SF_ADAPTER_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-adapter-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

CLI=(node --import tsx scripts/run-deploy.ts)

echo "═══ ADAPTER-1  every adapter implements the four hooks ═══"
HOOKS=(provision push-artifact healthcheck rollback)
MISSING=""
for adapter in railway aws-local _template; do
  for hook in "${HOOKS[@]}"; do
    if [ ! -x "adapters/$adapter/$hook.sh" ]; then MISSING="$MISSING adapters/$adapter/$hook.sh"; fi
  done
done
if [ -z "$MISSING" ]; then ok "railway, aws-local and _template each have 4 executable hooks"; else bad "hook completeness" "$MISSING"; fi

echo "═══ ADAPTER-2  dry-run full deploy works with no credential and no gate ═══"
for adapter in railway aws-local; do
  out="$WORK/$adapter.json"
  if "${CLI[@]}" --adapter "$adapter" --unit "gate-$adapter" --deploy --audit-dir "$WORK/$adapter-audits" --json > "$out" 2> "$WORK/$adapter.err"; then
    if node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); if(r.status!=='DEPLOYED'||r.receipts.length!==3||!r.receipts.every(x=>x.mode==='dry-run')) process.exit(2);" "$out" 2>/dev/null; then
      ok "$adapter dry-run deploy (3 receipts, no credential)"
    else
      bad "$adapter dry-run deploy" "unexpected result: $(head -c 300 "$out")"
    fi
  else
    bad "$adapter dry-run deploy" "exit $? $(head -c 300 "$WORK/$adapter.err")"
  fi
done

echo "═══ ADAPTER-3  live deploy is refused without the operator gate ═══"
if "${CLI[@]}" --adapter railway --unit gate-live --hook provision --live --audit-dir "$WORK/refused" --json > "$WORK/refused.out" 2> "$WORK/refused.err"; then
  bad "live refused without SF_ADAPTER_LIVE=1" "command unexpectedly succeeded"
elif grep -q 'ADAPTER_LIVE_REFUSED' "$WORK/refused.err" && [ ! -d "$WORK/refused" ]; then
  ok "live refused before execution; no audit receipt written"
else
  bad "live refused before execution" "$(head -c 300 "$WORK/refused.err")"
fi

echo "═══ ADAPTER-4  contract tests (real CLI + service path) ═══"
if npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/deploy-adapter.test.ts > "$WORK/tests.log" 2>&1; then
  ok "deploy adapter tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "deploy adapter tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo "═══ ADAPTER-5  infra templates carry no credential values ═══"
if grep -q 'sensitive   = true' infra/local/variables.tf && ! find infra/local -name '*.tfvars' -print -quit | grep -q .; then
  ok "credentials are sensitive variables with no committed tfvars"
else
  bad "infra template hygiene" "sensitive declaration missing or tfvars committed"
fi

echo
echo "════ DEPLOY ADAPTER GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
