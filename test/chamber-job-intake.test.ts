/**
 * Chamber job intake bridge (Sprint 46).
 *
 * The read-only adapter (`compileChamberContract`) proves a contract is safe; this bridge
 * records the bounded execution intake for an accepted `kind: job` contract in the factory's
 * own job ledger — the existing writer — without starting a run, calling a model, or moving
 * money, secrets, or chamber note bodies across the boundary.
 *
 * Red without the fix: this file imports `../src/services/chamberJobIntakeService`, which does
 * not exist on the base tree, so every case below fails at load time before any implementation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTaskDocument } from '../src/services/taskDocumentService';
import { FactoryJobService } from '../src/services/factoryJobService';
import { DurableStore } from '../src/services/durableStore';
import { recordChamberJobIntake } from '../src/services/chamberJobIntakeService';

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-chamber-intake-'));
process.env.FACTORY_DATA_DIR = path.join(state, 'data');
process.env.FACTORY_WORKSPACE_ROOT = path.join(state, 'ws');
process.env.NODE_ENV = 'test';
fs.mkdirSync(process.env.FACTORY_DATA_DIR, { recursive: true });

const FIXTURE = path.resolve('test/fixtures/chamber-contract/job.valid.json');
const valid = JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as Record<string, unknown>;

function contract(change?: (value: Record<string, unknown>) => void): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
  if (change) change(copy);
  return copy;
}

function codeOf(error: unknown): string {
  return String((error as Error).message).split(':')[0];
}

function refuse(tenant: unknown, value: unknown): string {
  try {
    recordChamberJobIntake(tenant, value);
  } catch (error) {
    return codeOf(error);
  }
  throw new Error('expected a refusal, but the intake was recorded');
}

function jobCount(): number {
  return (DurableStore.list('factoryJobs') as unknown[]).length;
}

test('an accepted job contract records a bounded, unstarted intake in the factory ledger', () => {
  const before = jobCount();
  const { job, draft } = recordChamberJobIntake('founder', contract());
  assert.equal(jobCount(), before + 1);
  assert.equal(job.tenantId, 'founder');
  assert.equal(job.status, 'IDEA');
  assert.equal(job.title, draft.title);
  assert.deepEqual(job.acceptanceCriteria, ['npm run verify:chamber-contract']);
  assert.ok(job.completionTasks.length >= 1);
  assert.ok(job.completionTasks.every((item) => item.status === 'pending'));
  const parsed = parseTaskDocument(draft.document);
  assert.equal(parsed.milestones.length, 1);
  const evidence = job.evidence.find((item) => item.kind === 'chamber-contract-intake');
  assert.ok(evidence, 'the intake must carry chamber-contract-intake evidence');
  assert.match(evidence.description, /OC-2026-0044/);
  assert.match(evidence.description, /[a-f0-9]{64}/);
  assert.match(evidence.description, /not_charged/);
  assert.match(evidence.description, /amount_minor=0/);
  assert.equal(draft.commercial.amount_minor, 0);
  assert.ok(Number.isInteger(draft.commercial.amount_minor));
  assert.equal(draft.commercial.state, 'not_charged');
  const moneySegment = evidence.description.slice(evidence.description.indexOf('commercial:'));
  assert.doesNotMatch(moneySegment, /\d+\.\d+/);
  const reread = FactoryJobService.get('founder', job.id);
  assert.ok(reread, 'the intake must be readable back from the ledger');
  assert.equal(reread.id, job.id);
});

test('the intake is tenant-scoped: another tenant cannot read it', () => {
  const { job } = recordChamberJobIntake('tenant-alpha', contract());
  assert.equal(FactoryJobService.get('tenant-beta', job.id), undefined);
  const listed = FactoryJobService.list('tenant-beta').map((item) => item.id);
  assert.ok(!listed.includes(job.id));
});

test('money stays an integer zero: priced, charged, or fractional jobs are refused unrecorded', () => {
  const before = jobCount();
  assert.equal(refuse('founder', contract((value) => {
    const commercial = value.commercial as Record<string, unknown>;
    commercial.state = 'quoted';
    commercial.amount_minor = 500000;
  })), 'CHAMBER_CONTRACT_MONEY_UNVERIFIED');
  assert.equal(refuse('founder', contract((value) => {
    (value.commercial as Record<string, unknown>).amount_minor = 1.5;
  })), 'CHAMBER_CONTRACT_MONEY_NOT_INTEGER');
  assert.equal(jobCount(), before);
});

test('offer-shaped and note-carrying contracts are refused unrecorded', () => {
  const before = jobCount();
  assert.equal(refuse('founder', contract((value) => { value.kind = 'offer'; })), 'CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE');
  assert.equal(refuse('founder', contract((value) => { value.offer_id = 'ops-tool-14day'; })), 'CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE');
  assert.equal(refuse('founder', contract((value) => { value.notes = 'buyer called back'; })), 'CHAMBER_CONTRACT_UNKNOWN_FIELD');
  assert.equal(jobCount(), before);
});

test('malformed, foreign, and unsafe contracts are refused unrecorded', () => {
  const before = jobCount();
  assert.equal(refuse('founder', contract((value) => { value.acceptance_checks = ['# not a command']; })), 'CHAMBER_CONTRACT_CHECK_MALFORMED');
  assert.equal(refuse('founder', contract((value) => {
    (value.target as Record<string, unknown>).branch = 'main';
  })), 'CHAMBER_CONTRACT_TARGET_REFUSED');
  assert.equal(refuse('founder', contract((value) => { value.schema = 'ops-chamber.contract/v2'; })), 'CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED');
  const missing = contract();
  delete missing.provider;
  assert.equal(refuse('founder', missing), 'CHAMBER_CONTRACT_REQUIRED_FIELD');
  assert.equal(jobCount(), before);
});

test('a missing tenant is refused before the contract is even read', () => {
  const before = jobCount();
  assert.equal(refuse('', contract()), 'TENANT_CONTEXT_REQUIRED');
  assert.equal(refuse(undefined, contract()), 'TENANT_CONTEXT_REQUIRED');
  assert.equal(jobCount(), before);
});

test('recording starts no run and the intake never self-advances past IDEA', () => {
  const { job } = recordChamberJobIntake('founder', contract());
  assert.equal(job.status, 'IDEA');
  assert.equal((DurableStore.list('factoryLoopRuns') as unknown[]).length, 0);
});

test('the bridge adds no second writer: it reaches the ledger only through FactoryJobService', () => {
  const source = fs.readFileSync('src/services/chamberJobIntakeService.ts', 'utf8');
  assert.doesNotMatch(source, /DurableStore/);
  assert.doesNotMatch(source, /factoryLoopRuns|factory-loop|ExecutionLoopService|ImplementerService|FrontierModelService/);
  assert.doesNotMatch(source, /child_process|execFileSync|spawnSync|fetch\(/);
  assert.match(source, /compileChamberContract/);
  assert.match(source, /FactoryJobService/);
});
