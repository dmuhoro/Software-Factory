const fs = require('node:fs');

function summarize(csvText) {
  const lines = csvText.trim().split('\n').slice(1);
  const departments = {};
  // BUG: does not reject invalid rows
  for (const line of lines) {
    const [date, department, fee] = line.split(',');
    const amount = Number(fee);
    if (!departments[department]) departments[department] = { visits: 0, totalFees: 0 };
    departments[department].visits += 1;
    departments[department].totalFees += amount;
  }
  return { departments, invalidRows: 0 };
}

function main() {
  const input = process.argv[2];
  const out = process.argv[3];
  const csv = fs.readFileSync(input, 'utf8');
  const result = summarize(csv);
  fs.writeFileSync(out, JSON.stringify(result));
}

if (require.main === module) main();
module.exports = { summarize };
