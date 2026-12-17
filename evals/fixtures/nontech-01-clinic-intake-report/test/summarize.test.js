const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('summarize rejects invalid rows and totals valid ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-'));
  const out = path.join(dir, 'summary.json');
  execFileSync(process.execPath, [path.join(__dirname, '..', 'summarize.js'), path.join(__dirname, '..', 'sample_visits.csv'), out]);
  const result = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(result, {
    departments: {
      dental: { visits: 2, totalFees: 250 },
      eye: { visits: 1, totalFees: 80 },
    },
    invalidRows: 2,
  });
});
