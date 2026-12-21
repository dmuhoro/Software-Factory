/**
 * Chamber contract adapter (Sprint 44).
 *
 * These cases exercise the real adapter path: compileChamberContract →
 * compileBriefToTaskDocument → parseTaskDocument. A refused contract must never become a
 * task document, and a compiled contract must be byte-identical across runs. The CLI case
 * checks the same refusal at the operator entry point.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compileChamberContract } from '../src/services/chamberContractService';
import { parseTaskDocument } from '../src/services/taskDocumentService';
import { CAPABILITIES } from '../src/services/capabilityManifest';

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-chamber-contract-'));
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

function refuse(value: unknown): string {
  try {
    compileChamberContract(value);
  } catch (error) {
    return codeOf(error);
  }
  throw new Error('expected a refusal, but the contract compiled');
}

test('the accepted chamber job contract compiles to a document the loop parser accepts', () => {
  const draft = compileChamberContract(valid);
  const parsed = parseTaskDocument(draft.document);
  assert.equal(draft.contractId, 'OC-2026-0044');
  assert.match(draft.contractSha256, /^[a-f0-9]{64}$/);
  assert.equal(parsed.milestones.length, 1);
  assert.equal(parsed.milestones[0].id, 'M1');
  assert.equal(parsed.milestones[0].type, 'feat');
  assert.equal(parsed.defaultVerify, 'npm run verify:chamber-contract');
  assert.equal(parsed.models['implementer'], 'ollama/qwen2.5-coder:3b');
  assert.equal(parsed.models['reviewer'], 'ollama/qwen2.5-coder:3b');
  assert.ok(draft.document.includes('Source: ops-chamber@master.'));
  assert.ok(draft.document.includes('Target: Software-Factory@integration/ops-chamber-contract.'));
});

test('the same contract bytes always yield the same digest and byte-identical document', () => {
  const first = compileChamberContract(valid);
  const second = compileChamberContract(valid);
  assert.equal(second.document, first.document);
  assert.equal(second.contractSha256, first.contractSha256);
  assert.deepEqual(second, first);
});

test('only a job contract compiles; commercial and offer-shaped records are refused', () => {
  assert.equal(refuse(contract((value) => { value.kind = 'offer'; })), 'CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE');
  assert.equal(refuse(contract((value) => {
    const commercial = value.commercial as Record<string, unknown>;
    commercial.state = 'quoted';
    commercial.amount_minor = 500000;
  })), 'CHAMBER_CONTRACT_MONEY_UNVERIFIED');
  assert.equal(refuse(contract((value) => {
    const commercial = value.commercial as Record<string, unknown>;
    commercial.amount_minor = 1.5;
  })), 'CHAMBER_CONTRACT_MONEY_NOT_INTEGER');
  assert.equal(refuse(contract((value) => { value.offer_id = 'ops-tool-14day'; })), 'CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE');
});

test('a contract cannot impersonate a Software Factory branch or another origin', () => {
  assert.equal(refuse(contract((value) => {
    (value.target as Record<string, unknown>).branch = 'main';
  })), 'CHAMBER_CONTRACT_TARGET_REFUSED');
  assert.equal(refuse(contract((value) => {
    (value.target as Record<string, unknown>).repo = 'Software-Factory-Other';
  })), 'CHAMBER_CONTRACT_TARGET_REFUSED');
  assert.equal(refuse(contract((value) => {
    (value.source as Record<string, unknown>).repo = 'unknown-chamber';
  })), 'CHAMBER_CONTRACT_SOURCE_REFUSED');
  assert.equal(refuse(contract((value) => {
    (value.source as Record<string, unknown>).branch = 'feature/unsafe';
  })), 'CHAMBER_CONTRACT_SOURCE_REFUSED');
});

test('credentials, placeholders, malformed checks and shape drift are refused by name', () => {
  assert.equal(refuse(contract((value) => {
    (value.constraints as string[]).push('API_KEY=abcdefghijklmnopqrstuvwxyz');
  })), 'CHAMBER_CONTRACT_SECRET_VALUE');
  assert.equal(refuse(contract((value) => { value.goal = 'TODO fill this in before the chamber contract is executed.'; })),
    'CHAMBER_CONTRACT_PLACEHOLDER');
  assert.equal(refuse(contract((value) => { value.acceptance_checks = ['# not a command']; })),
    'CHAMBER_CONTRACT_CHECK_MALFORMED');
  assert.equal(refuse(contract((value) => { value.acceptance_checks = ['npm run verify; rm -rf .']; })),
    'CHAMBER_CONTRACT_CHECK_MALFORMED');
  assert.equal(refuse(contract((value) => { value.schema = 'ops-chamber.contract/v2'; })),
    'CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED');
  assert.equal(refuse(contract((value) => { value.unexpected = 'field'; })), 'CHAMBER_CONTRACT_UNKNOWN_FIELD');
  const missing = contract();
  delete missing.provider;
  assert.equal(refuse(missing), 'CHAMBER_CONTRACT_REQUIRED_FIELD');
});

test('the CLI refuses a bad contract without writing a task document', () => {
  const badPath = path.join(state, 'bad-contract.json');
  const outPath = path.join(state, 'must-not-exist.md');
  const bad = contract((value) => { value.kind = 'offer'; });
  fs.writeFileSync(badPath, JSON.stringify(bad));
  const result = spawnSync('npx', [
    'tsx', 'scripts/compile-chamber-contract.ts', '--contract', badPath, '--out', outPath,
  ], { cwd: process.cwd(), encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE/);
  assert.equal(fs.existsSync(outPath), false, 'a refused contract must produce no document');
});

test('the capability manifest declares this adapter live with its proof command', () => {
  const entry = CAPABILITIES.find((item) => item.id === 'chamber-contract-adapter');
  assert.ok(entry, 'the adapter must be declared as a capability');
  assert.equal(entry.status, 'live');
  assert.equal(entry.proves, 'npm run verify:chamber-contract');
});
