/**
 * Guided intake (Sprint 42, Phase 4).
 *
 * A plain brief (goal, inputs, acceptance checks, expected output) compiles into the
 * loop's task-document contract with no model call and no network. These cases prove the
 * real path: the compiled draft is held to the loop's own parser, determinism is
 * byte-exact, every refusal names its code, and the HTTP route serves the same compiler
 * the CLI uses.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  compileBriefToTaskDocument,
  type GuidedBrief,
  type GuidedIntakeDraft,
} from '../src/services/guidedIntakeService';
import { parseTaskDocument } from '../src/services/taskDocumentService';

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-guided-intake-'));
process.env.FACTORY_DATA_DIR = path.join(state, 'data');
process.env.FACTORY_WORKSPACE_ROOT = path.join(state, 'ws');
process.env.NODE_ENV = 'test';
process.env.FACTORY_API_KEY = 'test-platform-key-0123456789abcdef';
fs.mkdirSync(process.env.FACTORY_DATA_DIR, { recursive: true });

const {
  TenantService,
  resetRateLimiterForTests,
} = {
  TenantService: (await import('../src/services/tenantService')).TenantService,
  resetRateLimiterForTests: (await import('../src/api/middleware/rateLimiter')).resetRateLimiterForTests,
};
const { DurableStore } = await import('../src/services/durableStore');
const { IndustryNiche, TenantStatus, TenantSubscriptionTier } = await import('../src/models/tenant');
const { apiRouter } = await import('../src/api');

DurableStore.resetForTests();

function clinicBrief(overrides: Partial<GuidedBrief> = {}): GuidedBrief {
  return {
    title: 'Clinic weekly summary',
    goal: 'Convert weekly patient visit CSV exports into a clean department summary JSON file.',
    inputs: ['brief.md', 'sample_visits.csv'],
    acceptance_checks: ['node --test test/summarize.test.js'],
    expected_output: 'Deterministic JSON summary plus quarantined invalid rows.',
    providerId: 'test-provider',
    model: 'test-model',
    ...overrides,
  };
}

function codeOf(error: unknown): string {
  return String((error as Error).message).split(':')[0];
}

/** Run the compiler and return the refusal code; fail the test when the brief compiles. */
function refuse(brief: unknown): string {
  try {
    compileBriefToTaskDocument(brief as GuidedBrief);
  } catch (error) {
    return codeOf(error);
  }
  throw new Error('expected a refusal, but the brief compiled');
}

// ── the compiler ─────────────────────────────────────────────────────────────

test('the eval suite non-technical intake compiles to a document the loop parser accepts', () => {
  const suite = JSON.parse(fs.readFileSync(path.resolve('evals/benchmark_suite.json'), 'utf8'));
  const intake = suite.tasks.find((task: { id: string }) => task.id === 'nontech-01-clinic-intake-report').intake;
  const draft = compileBriefToTaskDocument({ ...intake, providerId: 'test-provider', model: 'test-model' });
  const parsed = parseTaskDocument(draft.document);
  assert.equal(parsed.milestones.length, 1);
  assert.equal(parsed.milestones[0].id, 'M1');
  assert.equal(parsed.milestones[0].criteria.length, intake.acceptance_checks.length);
  assert.equal(parsed.milestones[0].criteria[0].check, intake.acceptance_checks[0]);
  assert.equal(parsed.defaultVerify, intake.acceptance_checks[0]);
  assert.equal(parsed.models['implementer'], 'test-provider/test-model');
  assert.equal(parsed.models['reviewer'], 'test-provider/test-model');
});

test('the same brief always compiles to the byte-identical document (no model, no clock)', () => {
  const first: GuidedIntakeDraft = compileBriefToTaskDocument(clinicBrief());
  const second: GuidedIntakeDraft = compileBriefToTaskDocument(clinicBrief());
  assert.equal(second.document, first.document);
  assert.deepEqual(second, first);
});

test('provider and model are recorded verbatim and echoed back', () => {
  const draft = compileBriefToTaskDocument(clinicBrief({ providerId: 'acme', model: 'v2.1-local' }));
  assert.ok(draft.document.includes('models.implementer: acme/v2.1-local'));
  assert.ok(draft.document.includes('models.reviewer: acme/v2.1-local'));
});

// ── the refusals ─────────────────────────────────────────────────────────────

test('a missing brief, goal, checks, or model is refused by name', () => {
  assert.equal(refuse(undefined), 'LOOP_INTAKE_BRIEF_REQUIRED');
  assert.equal(refuse(clinicBrief({ goal: '  ' })), 'LOOP_INTAKE_GOAL_REQUIRED');
  assert.equal(refuse(clinicBrief({ acceptance_checks: [] })), 'LOOP_INTAKE_CHECKS_REQUIRED');
  assert.equal(refuse(clinicBrief({ providerId: '' })), 'LOOP_INTAKE_MODEL_REQUIRED');
  assert.equal(refuse(clinicBrief({ model: 'has space' })), 'LOOP_INTAKE_MODEL_REQUIRED');
  assert.equal(refuse(clinicBrief({ providerId: 'Has-Caps' })), 'LOOP_INTAKE_MODEL_REQUIRED');
});

test('a check, input, or constraint that is empty, multi-line, or heading-shaped is refused', () => {
  assert.equal(refuse(clinicBrief({ acceptance_checks: [''] })), 'LOOP_INTAKE_CHECK_MALFORMED');
  assert.equal(refuse(clinicBrief({ acceptance_checks: ['true\nfalse'] })), 'LOOP_INTAKE_CHECK_MALFORMED');
  assert.equal(refuse(clinicBrief({ acceptance_checks: ['## Milestones'] })), 'LOOP_INTAKE_CHECK_MALFORMED');
  assert.equal(refuse(clinicBrief({ inputs: ['ok\nno'] })), 'LOOP_INTAKE_CHECK_MALFORMED');
});

test('an unknown milestone type is refused; a known one is recorded', () => {
  assert.equal(refuse(clinicBrief({ type: 'ship' })), 'LOOP_INTAKE_TYPE_UNKNOWN');
  const draft = compileBriefToTaskDocument(clinicBrief({ type: 'fix' }));
  assert.ok(draft.document.includes('\ntype: fix\n'));
});

test('a goal carrying a heading line is refused, not silently re-shaped', () => {
  assert.equal(refuse(clinicBrief({ goal: 'Do the thing.\n## Milestones\n### M9: smuggled' })), 'LOOP_INTAKE_DRAFT_INVALID');
});

test('the parser net catches what field checks cannot: a multi-line title is refused', () => {
  // Every field is well-formed, so only the loop's own parser can refuse this — the
  // net exists for exactly this case. Removing it lets a broken draft through.
  assert.equal(refuse(clinicBrief({ title: 'Weekly summary\n## Verification\ntrue' })), 'LOOP_INTAKE_DRAFT_INVALID');
});

// ── the route ────────────────────────────────────────────────────────────────

test('POST /api/loop/intake is 401 without a credential and compiles with one', async () => {
  const TENANT = 'intake-tenant';
  TenantService.registerTenant({
    id: TENANT, name: 'Intake tenant', niche: IndustryNiche.CUSTOM_B2B,
    tier: TenantSubscriptionTier.PROFESSIONAL, status: TenantStatus.ACTIVE, apiKeyHash: '',
    quota: { maxRequestsPerMinute: 10_000, maxDailyAiTokens: 10_000_000, burstCapacity: 100, storageLimitMb: 1000 },
    customGuardrails: [], encryptionKeyId: 'test', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  const owner = await TenantService.provisionCredential(TENANT);
  resetRateLimiterForTests();

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    const anonymous = await fetch(`${base}/api/loop/intake`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(clinicBrief()),
    });
    assert.equal(anonymous.status, 401);

    const headers = { 'Content-Type': 'application/json', 'x-api-key': owner.apiKey, 'x-tenant-id': TENANT };
    const compiled = await fetch(`${base}/api/loop/intake`, {
      method: 'POST', headers, body: JSON.stringify({ ...clinicBrief(), title: undefined }),
    });
    assert.equal(compiled.status, 201);
    const body = (await compiled.json()) as { status: string; title: string; document: string };
    assert.equal(body.status, 'success');
    const parsed = parseTaskDocument(body.document);
    assert.equal(parsed.milestones.length, 1);

    const refused = await fetch(`${base}/api/loop/intake`, {
      method: 'POST', headers, body: JSON.stringify(clinicBrief({ goal: '' })),
    });
    assert.equal(refused.status, 400);
    const refusedBody = (await refused.json()) as { code: string };
    assert.equal(refusedBody.code, 'LOOP_INTAKE_GOAL_REQUIRED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
