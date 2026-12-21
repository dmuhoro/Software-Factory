#!/usr/bin/env bash
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/verify-env.sh
. "$HERE/verify-env.sh"

# CHAMBER CONTRACT ADAPTER GATE — deterministic, offline, credential-free.
# A contract from the operator layer is only data. This gate proves that the real adapter
# compiles an accepted job into a document the loop parser accepts, that the same bytes always
# yield the same document, that named refusals fire before any document exists, and that the
# CLI obeys the same boundary.
set -uo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP" || exit 1

PASS=0; FAIL=0
ok()   { echo "  PASS  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL  $1 — $2"; FAIL=$((FAIL+1)); }

WORK="${SF_CHAMBER_WORKDIR:-$(mktemp -d "${TMPDIR:-/tmp}/sf-chamber-XXXXXX")}"
mkdir -p "$WORK" || exit 2
cleanup() { case "$WORK" in /tmp/*|"${TMPDIR:-/tmp}"/*) rm -rf "$WORK" ;; esac; }
trap cleanup EXIT INT TERM

FIXTURE="test/fixtures/chamber-contract/job.valid.json"
OUT="$WORK/task.md"
OUT2="$WORK/task-again.md"

echo "═══ CHAMBER-1  the accepted job compiles to a parser-held task document ═══"
if npx tsx scripts/compile-chamber-contract.ts --contract "$FIXTURE" --out "$OUT" > "$WORK/compile.json" 2> "$WORK/compile.err"; then
  ok "accepted job compiled: $(head -c 180 "$WORK/compile.json")"
else
  bad "accepted job compiled" "$(head -c 300 "$WORK/compile.err" | tr '\n' ' ')"
fi

echo "═══ CHAMBER-2  compilation is deterministic and uses the loop's parser ═══"
if [ -f "$OUT" ] && npx tsx scripts/compile-chamber-contract.ts --contract "$FIXTURE" --out "$OUT2" > /dev/null 2>&1 && cmp -s "$OUT" "$OUT2"; then
  ok "same contract bytes, byte-identical task document"
else
  bad "same contract bytes, byte-identical task document" "second compile differs or failed"
fi
cat > "$WORK/parse-check.ts" <<EOF
import fs from 'node:fs';
import { parseTaskDocument } from '$APP/src/services/taskDocumentService';
const doc = parseTaskDocument(fs.readFileSync(process.argv[2] ?? '', 'utf8'));
if (doc.milestones.length !== 1 || doc.defaultVerify !== 'npm run verify:chamber-contract') process.exit(1);
console.log('parsed');
EOF
if [ -f "$OUT" ] && npx tsx "$WORK/parse-check.ts" "$OUT" > "$WORK/parse.txt" 2>&1; then
  ok "compiled document passes the loop's own parser ($(cat "$WORK/parse.txt"))"
else
  bad "compiled document passes the loop's own parser" "$(head -c 300 "$WORK/parse.txt" | tr '\n' ' ')"
fi

echo "═══ CHAMBER-3  named refusals fire before a document is written ═══"
refused() {
  local expect="$1" label="$2" variant="$3"
  local err="$WORK/refused-$label.err"
  local out="$WORK/refused-$label.md"
  if npx tsx scripts/compile-chamber-contract.ts --contract "$variant" --out "$out" > /dev/null 2> "$err"; then
    bad "refused: $label" "the contract compiled when it should not have"
  elif grep -q "$expect" "$err" && [ ! -e "$out" ]; then
    ok "refused: $label ($expect), no document written"
  else
    bad "refused: $label" "$(head -c 220 "$err" | tr '\n' ' ')"
  fi
}

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.kind='offer';fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/offer.json"
refused CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE offer-kind "$WORK/offer.json"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.target.branch='main';fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/main.json"
refused CHAMBER_CONTRACT_TARGET_REFUSED main-target "$WORK/main.json"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.commercial.state='quoted';c.commercial.amount_minor=500000;fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/money.json"
refused CHAMBER_CONTRACT_MONEY_UNVERIFIED job-price "$WORK/money.json"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.constraints.push('API_KEY=abcdefghijklmnopqrstuvwxyz');fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/secret.json"
refused CHAMBER_CONTRACT_SECRET_VALUE inline-secret "$WORK/secret.json"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.acceptance_checks=['# not a command'];fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/check.json"
refused CHAMBER_CONTRACT_CHECK_MALFORMED malformed-check "$WORK/check.json"

node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));c.schema='ops-chamber.contract/v2';fs.writeFileSync(process.argv[2],JSON.stringify(c));" "$FIXTURE" "$WORK/schema.json"
refused CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED schema-drift "$WORK/schema.json"

echo "═══ CHAMBER-4  adapter unit tests ═══"
if npx tsx --test --import ./test/setup-isolate-env.ts --test-concurrency=1 test/chamber-contract.test.ts > "$WORK/tests.log" 2>&1; then
  ok "chamber contract tests passed ($(grep -c '^ok [0-9]' "$WORK/tests.log") cases)"
else
  bad "chamber contract tests passed" "$(grep -E '^not ok' "$WORK/tests.log" | head -3 | tr '\n' ' ')"
fi

echo
echo "════ CHAMBER CONTRACT GATE: $PASS passed, $FAIL failed ════"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
