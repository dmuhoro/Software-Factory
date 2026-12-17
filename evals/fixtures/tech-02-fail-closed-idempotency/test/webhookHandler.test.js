const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { handleWebhook } = require('../src/webhookHandler');

test('duplicate event is idempotent and writes one ledger record', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-'));
  const ledgerPath = path.join(dir, 'ledger.json');
  const event = { id: 'evt_1', type: 'invoice.paid' };
  const first = handleWebhook(event, ledgerPath);
  const second = handleWebhook(event, ledgerPath);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(second.duplicate, true);
  assert.equal(ledger.length, 1);
});
