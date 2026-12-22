/**
 * Chamber job intake bridge — the one place an ops-chamber contract becomes a factory record.
 *
 * The adapter (`chamberContractService.ts`) stays read-only: it validates a `kind: job`
 * contract and compiles the loop's task document. This bridge takes that accepted draft and
 * records the bounded execution intake in the factory's own job ledger through
 * `FactoryJobService` — the existing single writer. No second ledger, no second store, no
 * model call, no shell, no run, no push.
 *
 * What crosses the boundary, and nothing else:
 * - identity: contract id, sha256, source/target refs, provider/model names;
 * - work: the validated title, goal, and allow-listed acceptance checks;
 * - money: the words `not_charged` and the integer `0` the adapter enforced — never a price.
 *
 * Fail closed: a blank tenant is refused before the contract is read; every adapter refusal
 * (offer kind, priced job, unknown field, malformed check, secret value, foreign target)
 * propagates by name and records nothing. A recorded intake rests at `IDEA`: entering the
 * loop still needs the normal task-document path with its approvals and gates.
 */

import {
  compileChamberContract,
  type ChamberContractDraft,
} from './chamberContractService';
import { FactoryJobService, type FactoryJob } from './factoryJobService';

export interface ChamberJobIntake {
  job: FactoryJob;
  draft: ChamberContractDraft;
}

function fail(code: string, detail?: string): Error {
  return new Error(detail ? `${code}:${detail}` : code);
}

/**
 * Validate one chamber contract and record its bounded intake for the calling tenant.
 * Pure boundary except for the single ledger write through `FactoryJobService`.
 */
export function recordChamberJobIntake(tenantId: unknown, raw: unknown): ChamberJobIntake {
  if (typeof tenantId !== 'string' || !tenantId.trim()) {
    throw fail('TENANT_CONTEXT_REQUIRED', 'tenant');
  }
  const tenant = tenantId.trim();
  // The raw contract crosses untouched: any refusal below names its code and records nothing.
  const draft = compileChamberContract(raw);
  const job = FactoryJobService.create({
    tenantId: tenant,
    title: draft.title,
    problem: draft.goal,
    desiredOutcome: draft.expectedOutput ?? `All acceptance checks pass for ${draft.contractId}.`,
    acceptanceCriteria: draft.acceptanceChecks,
  });
  FactoryJobService.addEvidence(tenant, job.id, {
    kind: 'chamber-contract-intake',
    description:
      `chamber job ${draft.contractId} sha256:${draft.contractSha256} ` +
      `source:${draft.source.repo}@${draft.source.branch} ` +
      `target:${draft.target.repo}@${draft.target.branch} ` +
      `provider:${draft.providerId}/${draft.model} ` +
      `commercial:${draft.commercial.currency} amount_minor=${draft.commercial.amount_minor} ` +
      `state=${draft.commercial.state}; compiled task document held by the loop parser; no run started.`,
  });
  const recorded = FactoryJobService.get(tenant, job.id);
  if (!recorded) throw fail('FACTORY_JOB_NOT_FOUND', job.id);
  return { job: recorded, draft };
}
