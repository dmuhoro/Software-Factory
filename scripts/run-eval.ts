#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import { runSuite, EvalHarnessError } from '../src/services/evalHarnessService';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`FLAG_REQUIRES_VALUE:${name}`);
  return v;
}

function usage(): string {
  return [
    'Usage: npm run eval -- --suite <evals/benchmark_suite.json> [options]',
    '',
    '  --suite <path>     suite file (required)',
    '  --out <path>       write scorecard JSON here (default: .data/evals/<suite>-scorecard.json)',
    '  --now <iso>        fixed timestamp for deterministic output',
    '  --json             print scorecard JSON to stdout',
    '  --help             this text',
    '',
    'Exit codes: 0 all tasks matched expected outcomes · 1 usage/refusal · 2 regression or budget/forbidden breach',
  ].join('\n');
}

async function main(): Promise<number> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  const suitePathArg = arg('--suite');
  if (!suitePathArg) {
    process.stderr.write(`FLAG_REQUIRED:--suite\n${usage()}\n`);
    return 1;
  }
  const suitePath = path.resolve(suitePathArg);
  if (!fs.existsSync(suitePath)) {
    process.stderr.write(`PATH_MISSING:${suitePath}\n`);
    return 1;
  }
  const outArg = arg('--out');
  const nowArg = arg('--now');
  const now = nowArg ? new Date(nowArg) : new Date();
  if (Number.isNaN(now.getTime())) {
    process.stderr.write('FLAG_INVALID:--now\n');
    return 1;
  }
  try {
    const scorecard = runSuite(suitePath, { mode: 'offline-deterministic', now: () => now });
    const outPath = path.resolve(outArg ?? path.join('.data', 'evals', `${scorecard.suite_id}-scorecard.json`));
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(scorecard, null, 2) + '\n');
    const summary = [
      `suite     ${scorecard.suite_id} v${scorecard.suite_version} (${scorecard.mode})`,
      `result    ${scorecard.overall_pass ? 'PASS' : 'FAIL'}  pass_rate=${(scorecard.metrics.pass_rate * 100).toFixed(1)}%`,
      `tasks     ${scorecard.totals.passed}/${scorecard.totals.tasks} passed  regressions=${scorecard.totals.regressions} blocked=${scorecard.totals.blocked}`,
      `budget    breaches=${scorecard.totals.budget_breaches} forbidden_edits=${scorecard.totals.forbidden_edits}`,
      `cost      total=${scorecard.metrics.total_cost_usd ?? 'unknown'} unknown_cost_tasks=${scorecard.metrics.unknown_cost_tasks}`,
      `time      total_duration_ms=${scorecard.metrics.total_duration_ms}`,
      `scorecard ${outPath}`,
    ].join('\n');
    if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(scorecard, null, 2) + '\n');
    else process.stdout.write(summary + '\n');
    return scorecard.overall_pass ? 0 : 2;
  } catch (err) {
    if (err instanceof EvalHarnessError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    process.stderr.write(`EVAL_INTERNAL:${(err as Error).message}\n`);
    return 1;
  }
}

main().then((code) => { process.exitCode = code; });
