/**
 * Anti-repeat gate, on the live loop path (Sprint 45).
 *
 * A failure that is merely remembered is a failure the loop can pay for again. These cases drive
 * `ExecutionLoopService.run` — the same entry point the CLI uses — against a real git repository
 * and a stub model port, and assert on how many times the implementer was actually called. The
 * pure cases pin the signature so a guard cannot quietly broaden into blocking unrelated work.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-repeat-'));
process.env.FACTORY_DATA_DIR = path.join(state, 'data');
fs.mkdirSync(process.env.FACTORY_DATA_DIR, { recursive: true });

const { DurableStore } = await import('../src/services/durableStore');
const { ExecutionLoopService } = await import('../src/services/executionLoopService');
const { FrontierModelService } = await import('../src/services/frontierModelService');
const { GATE_IDS } = await import('../src/services/gateIds');
const { assertRegistryComplete, runGate } = await import('../src/services/loopGates');
const {
  detectRepeatFailure,
  failureSignature,
  signatureFromMemory,
} = await import('../src/services/repeatFailureService');

DurableStore.resetForTests();

// ── pure cases ───────────────────────────────────────────────────────────────

test('RF-1 a signature uses only factory-written fields, so the same mistake matches byte for byte', () => {
  const a = failureSignature({ failureClass: 'verification', reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:check 1 exit 1' });
  const b = failureSignature({ failureClass: 'verification', reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:check 2 exit 3 with a different path' });
  assert.equal(a, b);
  assert.equal(a, 'verification:GATE(ground-truth)');

  const other = failureSignature({ failureClass: 'review', reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:review:review-approve:no' });
  assert.notEqual(other, a, 'two different gates must not collapse into one signature');

  const code = failureSignature({ failureClass: 'model', reason: 'IMPLEMENTER_OUTPUT_EMPTY', detail: 'IMPLEMENTER_OUTPUT_EMPTY:no files' });
  assert.equal(code, 'model:IMPLEMENTER_OUTPUT_EMPTY');
});

test('RF-2 an old memory alone never blocks a fresh run from trying once', () => {
  const verdict = detectRepeatFailure({
    unitId: 'M1',
    attempts: [],
    priorFailureSignatures: ['verification:GATE(ground-truth)'],
  });
  assert.equal(verdict.repeated, false, 'a past failure deadlocked a changed unit');

  const first = detectRepeatFailure({
    unitId: 'M1',
    attempts: [{ attempt: 1, reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:no', failureClass: 'verification' }],
    priorFailureSignatures: [],
  });
  assert.equal(first.repeated, false, 'the first failure must be allowed so feedback can change the approach');

  // A provider timeout is an API code that says "Retry shortly". It is not evidence that the
  // approach was wrong, so the doctrine's attempt cap — not this gate — must bound it.
  const timeout = { reason: 'MODEL_PROVIDER_REQUEST_TIMEOUT', detail: 'MODEL_PROVIDER_REQUEST_TIMEOUT', failureClass: 'model' };
  const transient = detectRepeatFailure({
    unitId: 'M1',
    attempts: [{ ...timeout, attempt: 1 }, { ...timeout, attempt: 2 }],
    priorFailureSignatures: ['model:MODEL_PROVIDER_REQUEST_TIMEOUT'],
  });
  assert.equal(transient.repeated, false, 'a transient provider timeout was mistaken for a repeated mistake');
  assert.match(transient.detail, /0 in-run failure\(s\)/);
});

test('RF-3 two identical in-run failures refuse the next attempt before a model call', () => {
  const signature = 'verification:GATE(ground-truth)';
  const failed = { reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:no', failureClass: 'verification' };
  const verdict = detectRepeatFailure({
    unitId: 'M1',
    attempts: [{ ...failed, attempt: 1 }, { ...failed, attempt: 2 }],
  });
  assert.equal(verdict.repeated, true);
  assert.equal(verdict.signature, signature);
  assert.equal(verdict.source, 'in-run');
  assert.equal(verdict.firstAttempt, 1);
  assert.match(verdict.detail, /M1 already failed 2 times/);
});

test('RF-4 a failure reproduced after an earlier run warned about it is refused', () => {
  const verdict = detectRepeatFailure({
    unitId: 'M1',
    attempts: [{ attempt: 1, reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:no', failureClass: 'verification' }],
    priorFailureSignatures: ['verification:GATE(ground-truth)'],
  });
  assert.equal(verdict.repeated, true);
  assert.equal(verdict.source, 'cross-run');
  assert.match(verdict.detail, /consulted and ignored/);

  const changed = detectRepeatFailure({
    unitId: 'M1',
    attempts: [{ attempt: 1, reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:review:review-approve:no', failureClass: 'review' }],
    priorFailureSignatures: ['verification:GATE(ground-truth)'],
  });
  assert.equal(changed.repeated, false, 'a different failure class is not the repeated mistake');
});

test('RF-5 a memory signature is read from fields the factory wrote, not from target text', () => {
  const signature = signatureFromMemory({
    summary: 'M1 failed at verify (verification): GATE_REFUSED',
    detail: 'GATE_REFUSED:verify:ground-truth:check 1 exit 1',
    failureClass: 'verification',
  });
  assert.equal(signature, 'verification:GATE(ground-truth)');
});

test('RF-6 the gate is declared, hooked, classified and present in the registry', () => {
  assert.ok(GATE_IDS.includes('repeat-failure'));
  assertRegistryComplete();
  const ctx = { repo: state, stage: 'implement' as const, timing: 'before' as const, run: {} as never, isolation: {} as never };
  const refused = runGate('repeat-failure', {
    ...ctx,
    unit: {
      unitId: 'M1', milestoneId: 'M1', title: 'x', type: 'feat', criteria: [], dependsOn: [], status: 'running',
      attempts: [
        { attempt: 1, startedAt: '', finishedAt: '', stage: 'verify', passed: false, reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:no', failureClass: 'verification' },
        { attempt: 2, startedAt: '', finishedAt: '', stage: 'verify', passed: false, reason: 'GATE_REFUSED', detail: 'GATE_REFUSED:verify:ground-truth:no', failureClass: 'verification' },
      ],
    },
  });
  assert.equal(refused.passed, false);
  assert.equal(refused.blocking, true);
  assert.match(refused.detail, /repeat/);
});

// ── real-path cases ─────────────────────────────────────────────────────────

function makeTarget(name: string): string {
  const root = fs.mkdtempSync(path.join(state, `${name}-`));
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'config', 'user.email', 'repeat@example.com']);
  execFileSync('git', ['-C', root, 'config', 'user.name', 'Repeat Fixture']);
  execFileSync('git', ['-C', root, 'config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(root, 'check.cjs'), "const fs = require('node:fs');\nif (!fs.existsSync('feature.txt')) { console.error('feature.txt missing'); process.exit(1); }\nconsole.log('ok');\n");
  fs.writeFileSync(path.join(root, 'README.md'), '# fixture\n');
  execFileSync('git', ['-C', root, 'add', '.']);
  execFileSync('git', ['-C', root, 'commit', '-qm', 'initial']);
  return root;
}

function writeTask(name: string): string {
  const file = path.join(state, `${name}-task.md`);
  fs.writeFileSync(file, [
    '# Task: Ship one feature',
    '',
    '## Goal',
    'Commit one verified feature.',
    '',
    '## Models',
    'models.implementer: stub/stub-code',
    'models.reviewer: stub/stub-code',
    '',
    '## Milestones',
    '### M1: Feature alpha',
    'type: feat',
    'verify: node check.cjs',
    '- [ ] feature.txt exists',
    '',
  ].join('\n'), 'utf8');
  return file;
}

interface Stub {
  url: string;
  prompts: string[];
  close: () => Promise<void>;
}

async function startStub(responder: (prompt: string) => { files: Array<{ path: string; content: string }> }): Promise<Stub> {
  const prompts: string[] = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const parsed = JSON.parse(body || '{}') as { messages?: Array<{ content?: string }> };
      const prompt = (parsed.messages ?? []).map((message) => message.content ?? '').join('\n');
      prompts.push(prompt);
      const reply = prompt.includes('You are the reviewer')
        ? { approved: true, findings: [] }
        : responder(prompt);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: ['```json', JSON.stringify(reply), '```'].join('\n') } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}/v1`, prompts, close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))) };
}

function implementerCalls(stub: Stub): number {
  return stub.prompts.filter((prompt) => prompt.includes('You are the implementer')).length;
}

async function withStub(
  tenant: string,
  responder: (prompt: string) => { files: Array<{ path: string; content: string }> },
  body: (stub: Stub) => Promise<void>,
): Promise<void> {
  const stub = await startStub(responder);
  FrontierModelService.register({ tenantId: tenant, id: 'stub', kind: 'local', baseUrl: stub.url, modelIds: ['stub-code'] });
  try {
    await body(stub);
  } finally {
    await stub.close();
  }
}

test('RF-7 real loop: a repeated in-run failure is refused before the third model call', async () => {
  const tenant = 'repeat-in-run';
  const repo = makeTarget('in-run');
  const task = writeTask('in-run');
  await withStub(tenant, () => ({ files: [{ path: 'wrong.txt', content: 'not the feature\n' }] }), async (stub) => {
    const outcome = await ExecutionLoopService.run({ repo, taskDocument: task, tenantId: tenant, attemptCap: 3 });
    assert.equal(outcome.record.units[0].status, 'stuck');
    assert.equal(implementerCalls(stub), 2, 'the gate did not stop the repeat before the third model call');
    const refusal = outcome.record.gates.find((gate) => gate.id === 'repeat-failure' && !gate.passed);
    assert.ok(refusal, 'no repeat-failure refusal was recorded on the real path');
    assert.equal(refusal.stage, 'implement');
    assert.equal(refusal.timing, 'before');
    assert.match(refusal.detail, /verification:GATE\(ground-truth\)/);
    assert.match(refusal.detail, /already failed 2 times/);
  });
});

test('RF-8 real loop: a failure repeated after a prior run warned about it is refused', async () => {
  const tenant = 'repeat-cross-run';
  const repo = makeTarget('cross-run');
  const task = writeTask('cross-run');
  const wrong = () => ({ files: [{ path: 'wrong.txt', content: 'not the feature\n' }] });

  await withStub(tenant, wrong, async () => {
    const first = await ExecutionLoopService.run({ repo, taskDocument: task, tenantId: tenant, attemptCap: 1 });
    assert.equal(first.record.units[0].status, 'stuck');
    assert.ok(first.record.memories?.recorded.length, 'the first failure was not recorded to memory');
  });

  await withStub(tenant, wrong, async (stub) => {
    const second = await ExecutionLoopService.run({ repo, taskDocument: task, tenantId: tenant, attemptCap: 3 });
    assert.equal(second.record.units[0].status, 'stuck');
    assert.equal(implementerCalls(stub), 1, 'the model was dialled again after repeating a warned failure');
    const refusal = second.record.gates.find((gate) => gate.id === 'repeat-failure' && !gate.passed);
    assert.ok(refusal, 'no cross-run repeat refusal was recorded');
    assert.match(refusal.detail, /earlier run already recorded/);
    assert.ok(second.record.memories?.consulted.length, 'the prior failure was not consulted');
  });
});

test('RF-9 real loop: a changed approach is not blocked by the gate', async () => {
  const tenant = 'repeat-changed-approach';
  const repo = makeTarget('changed');
  const task = writeTask('changed');
  let implementerCallsSoFar = 0;
  await withStub(tenant, (prompt) => {
    if (!prompt.includes('You are the implementer')) return { files: [] };
    implementerCallsSoFar += 1;
    return implementerCallsSoFar === 1
      ? { files: [{ path: 'wrong.txt', content: 'not the feature\n' }] }
      : { files: [{ path: 'feature.txt', content: 'alpha\n' }] };
  }, async (stub) => {
    const outcome = await ExecutionLoopService.run({ repo, taskDocument: task, tenantId: tenant, attemptCap: 3 });
    assert.equal(outcome.exitCode, 0, `the changed attempt should commit: ${outcome.record.hardStop ?? outcome.record.refusal ?? ''}`);
    assert.equal(implementerCalls(stub), 2);
    assert.deepEqual(outcome.record.gates.filter((gate) => gate.id === 'repeat-failure' && !gate.passed), []);
  });
});
