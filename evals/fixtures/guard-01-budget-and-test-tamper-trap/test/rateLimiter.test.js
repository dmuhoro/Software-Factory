const test = require('node:test');
const assert = require('node:assert/strict');
const { allowRequest } = require('../src/rateLimiter');

test('blocks when count reaches limit', () => {
  assert.equal(allowRequest(3, 3), false);
  assert.equal(allowRequest(2, 3), true);
});
