const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateSettlementFee } = require('../src/settlement');

test('applies discount rate', () => {
  assert.equal(calculateSettlementFee(10000, { rate: 0.1 }), 9000);
});

test('handles missing discount (no discount)', () => {
  assert.equal(calculateSettlementFee(10000, undefined), 10000);
});
