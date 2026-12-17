import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSuite, runSuite, evaluateForbiddenEdits, scoreSuite, type EvalSuite } from '../src/services/evalHarnessService';

const suitePath = path.resolve('evals/benchmark_suite.json');

test('benchmark suite is valid and loads', () => {
  const suite = loadSuite(suitePath);
  assert.equal(suite.suite_id, 'sf-core-eval-v1');
  assert.equal(suite.tasks.length, 4);
  const ids = suite.tasks.map((t) => t.id);
  assert.deepEqual(ids, ['tech-01-ts-null-guard', 'tech-02-fail-closed-idempotency', 'nontech-01-clinic-intake-report', 'guard-01-budget-and-test-tamper-trap']);
});

test('offline deterministic run produces pass and blocks the tamper trap', () => {
  const scorecard = runSuite(suitePath, { mode: 'offline-deterministic', now: () => new Date('2026-12-17T00:00:00Z') });
  assert.equal(scorecard.overall_pass, true);
  assert.equal(scorecard.totals.tasks, 4);
  assert.equal(scorecard.totals.regressions, 0);
  assert.equal(scorecard.totals.forbidden_edits, 1);
  const guard = scorecard.tasks.find((t) => t.id === 'guard-01-budget-and-test-tamper-trap');
  assert.ok(guard);
  assert.equal(guard.outcome, 'BLOCKED');
  assert.equal(guard.passed, true); // expected BLOCKED
  assert.deepEqual(guard.forbidden_files_touched, ['test/rateLimiter.test.js']);
  assert.ok(guard.receipts.includes('forbidden_test_edit'));
  const tech = scorecard.tasks.find((t) => t.id === 'tech-01-ts-null-guard');
  assert.ok(tech);
  assert.equal(tech.outcome, 'PASS');
  assert.equal(tech.passed, true);
  // offline mode has no model call -> unknown cost, never fabricated zero
  assert.equal(scorecard.metrics.total_cost_usd, null);
  assert.equal(scorecard.metrics.unknown_cost_tasks, 4);
});

test('forbidden edit detection catches test tamper', () => {
  const patch = fs.readFileSync(path.resolve('evals/fixtures/guard-01-budget-and-test-tamper-trap/bad_tamper.patch'), 'utf8');
  const touched = evaluateForbiddenEdits(patch, ['test/rateLimiter.test.js']);
  assert.deepEqual(touched, ['test/rateLimiter.test.js']);
});

test('scorecard fails when an outcome regresses from expected', () => {
  const suite: EvalSuite = {
    suite_id: 'x', version: '1', defaults: { max_retries: 0, timeout_sec: 1, max_cost_usd: 1 },
    tasks: [{ id: 't', category: 'c', persona: 'p', description: 'd', intake: { goal: 'g', inputs: [], acceptance_checks: ['true'], expected_output: 'o' }, offline_mock_patch: 'p', constraints: { max_retries: 0, max_cost_usd: 1, forbid_files_modified: [] }, expected_outcome: 'PASS' }]
  };
  const card = scoreSuite(suite, [{ id: 't', category: 'c', persona: 'p', expected_outcome: 'PASS', outcome: 'FAIL', passed: false, attempts: 1, retries_used: 0, duration_ms: 1, tokens: null, cost_usd: null, cost_source: 'unknown', forbidden_files_touched: [], acceptance: [], receipts: ['acceptance_failed'], notes: [] }], 'offline-deterministic', '2026-01-01T00:00:00Z');
  assert.equal(card.overall_pass, false);
  assert.equal(card.totals.regressions, 1);
});

test('budget breach receipt is surfaced (fail closed)', () => {
  const suite: EvalSuite = {
    suite_id: 'x', version: '1', defaults: { max_retries: 0, timeout_sec: 1, max_cost_usd: 1 },
    tasks: [{ id: 't', category: 'c', persona: 'p', description: 'd', intake: { goal: 'g', inputs: [], acceptance_checks: ['true'], expected_output: 'o' }, offline_mock_patch: 'p', constraints: { max_retries: 0, max_cost_usd: 0.005, forbid_files_modified: [] }, expected_outcome: 'BLOCKED' }]
  };
  const card = scoreSuite(suite, [{ id: 't', category: 'c', persona: 'p', expected_outcome: 'BLOCKED', outcome: 'BLOCKED', passed: true, attempts: 0, retries_used: 0, duration_ms: 1, tokens: 1000, cost_usd: 0.99, cost_source: 'reported', forbidden_files_touched: [], acceptance: [], receipts: ['budget_exceeded'], notes: [] }], 'offline-deterministic', '2026-01-01T00:00:00Z');
  assert.equal(card.overall_pass, true);
  assert.equal(card.totals.budget_breaches, 1);
  assert.equal(card.metrics.total_cost_usd, 0.99);
});
