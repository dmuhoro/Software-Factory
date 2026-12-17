const fs = require('node:fs');
const path = require('node:path');

function handleWebhook(event, ledgerPath) {
  const ledger = fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : [];
  // BUG: no idempotency check
  ledger.push({ id: event.id, type: event.type, processedAt: '2026-01-01T00:00:00Z' });
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));
  return { status: 200, duplicate: false };
}

module.exports = { handleWebhook };
