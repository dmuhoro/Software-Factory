/**
 * Durable anti-repeat rule for the unattended loop (Sprint 45).
 *
 * The loop already classifies every failed attempt and writes it to the tenant's memory ledger.
 * Until now that history was advisory: it was rendered into the implementer's prompt, and the model
 * could repeat the same mistake on the next attempt or in a later run. This module turns that
 * recorded history into a deterministic gate decision — no model, no clock, no second ledger.
 *
 * Two rules, both bounded so a guard cannot deadlock a unit:
 *
 *  - IN-RUN: once two prior attempts of this unit failed with the same signature, a third attempt
 *    would repeat a failure the factory already paid for twice. Refuse before a model is dialled.
 *  - CROSS-RUN: when this unit already failed with this exact signature in an earlier run, and it
 *    has just failed that way again in this run, the prior learning was delivered and ignored.
 *    Refuse before spending another attempt. A fresh run with no in-run failure is NEVER blocked by
 *    an old memory, so a previous failure cannot stop a unit whose task document has since changed.
 *
 * A signature is built only from factory-written fields: the class assigned at failure time, the
 * refusal code, and gate ids the driver itself emitted. Free-text tails, timestamps, paths,
 * digests and command output never enter it, so the same mistake always yields the same signature.
 */
import type { LoopFailureClass } from './loopFailureClass';

export interface FailureShape {
  failureClass?: string;
  reason: string;
  detail: string;
}

const GATE_REFUSAL = /GATE_REFUSED:[^:]*:([^:]*):/;

/**
 * Provider codes the API itself marks `Retry shortly`. A timeout or an unavailable provider says
 * nothing about the approach: the same call can succeed on the next attempt. Counting these as a
 * repeated mistake would turn a transient outage into a premature stuck unit. The doctrine's
 * attempt cap still bounds them; this gate only refuses deterministic repetition.
 */
const TRANSIENT_RETRY_CODES = new Set([
  'MODEL_PROVIDER_NOT_AVAILABLE',
  'MODEL_PROVIDER_REQUEST_TIMEOUT',
  'MODEL_PROVIDER_REQUEST_UNSUPPORTED',
]);

/** Whether a refusal is a bounded transport retry rather than evidence of a repeated approach. */
function isTransientRetry(reason: string): boolean {
  return TRANSIENT_RETRY_CODES.has((reason || '').trim().split(':')[0]?.toUpperCase() ?? '');
}

/** The stable part of a refusal: gate ids first, then the uppercase refusal code. */
function stableCode(reason: string, detail: string): string {
  const match = detail.match(GATE_REFUSAL);
  if (match?.[1]) {
    const ids = [...new Set(match[1].split(',').map((id) => id.trim()).filter(Boolean))].sort();
    if (ids.length) return `GATE(${ids.join(',')})`;
  }
  const token = (reason || '').trim().split(':')[0] ?? '';
  return /^[A-Za-z0-9_.-]+$/.test(token) ? token.toUpperCase() : 'UNSTRUCTURED';
}

/**
 * Content-addressed shape of one recorded failure. Pure and deterministic.
 * The same failure class and refusal always produce the same string, whatever the command printed.
 */
export function failureSignature(shape: FailureShape): string {
  const failureClass = shape.failureClass ?? 'unknown';
  return `${failureClass}:${stableCode(shape.reason ?? '', shape.detail ?? '')}`;
}

/** Recover the factory-written reason from the memory summary (`unit failed at stage (class): reason`). */
function reasonFromMemory(memory: { summary: string; detail: string }): string {
  const parsed = memory.summary.match(/\):\s(.*)$/);
  if (parsed?.[1]) return parsed[1];
  return (memory.detail || '').trim().split(':')[0] ?? '';
}

/** The signature of a cross-run failure memory, from fields this factory wrote. */
export function signatureFromMemory(memory: {
  failureClass?: string;
  summary: string;
  detail: string;
}): string {
  return failureSignature({
    failureClass: memory.failureClass as LoopFailureClass | undefined,
    reason: reasonFromMemory(memory),
    detail: memory.detail ?? '',
  });
}

export interface RepeatFailureInput {
  attempts: ReadonlyArray<FailureShape & { attempt?: number; passed?: boolean }>;
  /** Signatures of this unit's failure memories from earlier runs, read before this attempt. */
  priorFailureSignatures?: ReadonlyArray<string>;
  unitId?: string;
}

export interface RepeatFailureVerdict {
  repeated: boolean;
  signature?: string;
  firstAttempt?: number;
  occurrences?: number;
  source?: 'in-run' | 'cross-run';
  detail: string;
}

/**
 * Decide whether starting another attempt would repeat a failure already recorded for this unit.
 * Total: no input shape throws, and no absent evidence is treated as proof of a repeat.
 */
export function detectRepeatFailure(input: RepeatFailureInput): RepeatFailureVerdict {
  const label = input.unitId ?? 'unit';
  const crossRun = new Set(input.priorFailureSignatures ?? []);
  const failures = input.attempts.filter(
    (attempt) => !attempt.passed && Boolean(attempt.reason) && !isTransientRetry(attempt.reason),
  );

  const seen = new Map<string, { first: number; count: number }>();
  for (const failure of failures) {
    const signature = failureSignature(failure);
    const record = seen.get(signature);
    if (record) record.count += 1;
    else seen.set(signature, { first: failure.attempt ?? 0, count: 1 });
  }

  // In-run repeats are checked first: they are the attempts that burn the cap and the model budget.
  for (const [signature, { first, count }] of seen) {
    if (count >= 2) {
      return {
        repeated: true,
        signature,
        firstAttempt: first,
        occurrences: count,
        source: 'in-run',
        detail: `${label} already failed ${count} times with signature ${signature} (first at attempt ${first}); a further attempt would repeat a known failure — change the approach or drop the unit before any model is dialled`,
      };
    }
  }

  // A cross-run warning only blocks once this run has reproduced it. That is the "we told the
  // model and it still repeated" case; a fresh run is free to try the unit once.
  for (const [signature, { first, count }] of seen) {
    if (count >= 1 && crossRun.has(signature)) {
      return {
        repeated: true,
        signature,
        firstAttempt: first,
        occurrences: count,
        source: 'cross-run',
        detail: `${label} just repeated signature ${signature} (first at attempt ${first}) that an earlier run already recorded; the prior learning was consulted and ignored — refusing another model call`,
      };
    }
  }

  return {
    repeated: false,
    detail: `${label}: no repeated failure signature (${failures.length} in-run failure(s), ${crossRun.size} cross-run signature(s) consulted)`,
  };
}
