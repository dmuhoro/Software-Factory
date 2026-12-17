/**
 * Guided intake: a plain brief becomes the task document the loop will actually accept.
 *
 * Sprint 42 (Phase 4). The loop consumes a strict task document; a non-technical operator
 * has a goal, a set of inputs, acceptance checks, and an expected output — the exact shape
 * the eval suite's intake blocks already use. This service compiles that brief into the
 * document deterministically: no model call, no network, no secrets. The same brief always
 * produces the byte-identical document.
 *
 * Honesty follows the goal-intake pattern: the compiled draft is held to the loop's own
 * parser before it is returned. A brief the parser would refuse is refused here with a
 * named code — it is never handed to the loop as a surprise.
 *
 * Explicit limits (surfaced, not silently widened):
 * - One brief compiles to exactly one milestone (`M1`). Bigger work is multiple briefs,
 *   submitted as multiple task documents — the compiler will not invent a milestone plan.
 * - The operator's providerId/model are recorded verbatim into `## Models`. The compiler
 *   never chooses, defaults, or validates-against-a-registry a provider; the loop's own
 *   parser and provider wiring govern what runs.
 * - Acceptance checks must be single-line commands. A check the compiler cannot place on
 *   one line is refused rather than re-wrapped, because re-wrapping a shell command can
 *   change what it proves.
 */

import { COMMIT_TYPES, parseTaskDocument } from './taskDocumentService';

export interface GuidedBrief {
  title?: string;
  goal: string;
  inputs?: string[];
  acceptance_checks: string[];
  expected_output?: string;
  constraints?: string[];
  type?: string;
  providerId: string;
  model: string;
}

export interface GuidedIntakeDraft {
  title: string;
  document: string;
  milestones: Array<{ id: string; title: string }>;
  providerId: string;
  model: string;
}

function fail(code: string, detail?: string): Error {
  return new Error(detail ? `${code}:${detail}` : code);
}

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || !value.trim();
}

/** A free-text line the compiler copies into the document must not reshape the document. */
function singleLine(value: unknown, field: string, index?: number): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw fail('LOOP_INTAKE_CHECK_MALFORMED', `${field}${index === undefined ? '' : `[${index}]`} is empty`);
  }
  const line = value.trim();
  if (line.includes('\n') || line.includes('\r')) {
    throw fail('LOOP_INTAKE_CHECK_MALFORMED', `${field}${index === undefined ? '' : `[${index}]`} must be one line`);
  }
  if (line.startsWith('#')) {
    throw fail('LOOP_INTAKE_CHECK_MALFORMED', `${field}${index === undefined ? '' : `[${index}]`} must not be a heading`);
  }
  return line;
}

/**
 * The Goal section accepts running prose, so a goal may span lines — but a line shaped
 * like a heading would reshape the document, and that is refused rather than escaped:
 * escaping would silently change what the operator said.
 */
function freeText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw fail('LOOP_INTAKE_GOAL_REQUIRED', field);
  const text = value.trim();
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) throw fail('LOOP_INTAKE_DRAFT_INVALID', `${field} must not contain a heading`);
  }
  return text;
}

function modelLine(value: unknown, field: 'providerId' | 'model'): string {
  if (isBlank(value)) throw fail('LOOP_INTAKE_MODEL_REQUIRED', field);
  const text = (value as string).trim();
  if (field === 'providerId' && !/^[a-z][a-z0-9-]{0,63}$/.test(text)) {
    throw fail('LOOP_INTAKE_MODEL_REQUIRED', `${field} is not a lowercase provider id`);
  }
  if (field === 'model' && (!text || /\s/.test(text) || text.length > 128)) {
    throw fail('LOOP_INTAKE_MODEL_REQUIRED', `${field} is not a valid model name`);
  }
  return text;
}

/**
 * Compile a plain brief into the loop's task-document contract.
 * Pure and deterministic: the same brief always returns the byte-identical document.
 */
export function compileBriefToTaskDocument(brief: GuidedBrief): GuidedIntakeDraft {
  if (typeof brief !== 'object' || brief === null || Array.isArray(brief)) {
    throw fail('LOOP_INTAKE_BRIEF_REQUIRED');
  }
  if (isBlank(brief.goal)) throw fail('LOOP_INTAKE_GOAL_REQUIRED');
  if (!Array.isArray(brief.acceptance_checks) || brief.acceptance_checks.length === 0) {
    throw fail('LOOP_INTAKE_CHECKS_REQUIRED');
  }
  const providerId = modelLine(brief.providerId, 'providerId');
  const model = modelLine(brief.model, 'model');

  const type = brief.type === undefined ? 'feat' : String(brief.type).trim();
  if (!(COMMIT_TYPES as readonly string[]).includes(type)) {
    throw fail('LOOP_INTAKE_TYPE_UNKNOWN', `type must be one of ${COMMIT_TYPES.join(', ')}`);
  }

  const goal = freeText(brief.goal, 'goal');
  const checks = brief.acceptance_checks.map((check, index) => singleLine(check, 'acceptance_checks', index));
  const inputs = Array.isArray(brief.inputs) ? brief.inputs.map((input, index) => singleLine(input, 'inputs', index)) : [];
  const extra = Array.isArray(brief.constraints)
    ? brief.constraints.map((constraint, index) => singleLine(constraint, 'constraints', index))
    : [];
  const expected = brief.expected_output === undefined ? undefined : singleLine(brief.expected_output, 'expected_output');

  const rawTitle = typeof brief.title === 'string' ? brief.title.trim() : '';
  const firstLine = goal.split(/\r?\n/)[0];
  const title = (rawTitle || firstLine.split(/(?<=[.?!])\s/)[0].slice(0, 80) || firstLine.slice(0, 80)).trim();
  if (!title || title.startsWith('#')) throw fail('LOOP_INTAKE_GOAL_REQUIRED', 'title');

  const constraints: string[] = [
    ...inputs.map((input) => `Input: ${input}.`),
    ...extra,
  ];
  if (expected !== undefined) constraints.push(`Expected output: ${expected}.`);
  constraints.push('One brief, one milestone: split further work into further briefs.');

  const lines = [
    `# Task: ${title}`,
    '',
    '## Goal',
    goal,
    '',
    '## Constraints',
    ...constraints.map((constraint) => `- ${constraint}`),
    '',
    '## Models',
    `models.implementer: ${providerId}/${model}`,
    `models.reviewer: ${providerId}/${model}`,
    '',
    '## Verification',
    checks[0],
    '',
    '## Milestones',
    `### M1: ${title}`,
    `type: ${type}`,
    `verify: ${checks[0]}`,
    ...checks.flatMap((check) => [`- [ ] ${check}`, `  - check: ${check}`]),
    '',
  ];
  const document = lines.join('\n');

  // The net: a document the loop would refuse is our refusal, named, before any work starts.
  try {
    parseTaskDocument(document);
  } catch (error) {
    throw fail('LOOP_INTAKE_DRAFT_INVALID', error instanceof Error ? error.message : undefined);
  }

  return { title, document, milestones: [{ id: 'M1', title }], providerId, model };
}
