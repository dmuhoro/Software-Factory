/**
 * Chamber contract adapter — the read-only seam between ops-chamber and Software Factory.
 *
 * ops-chamber decides what work is offered; this service only compiles an accepted job contract
 * into the loop's task-document contract. It is deterministic, offline, and holds no ledger,
 * credential, model key or push authority. A contract is data, not an instruction to run.
 *
 * The real path is `compileChamberContract` → `compileBriefToTaskDocument` → `parseTaskDocument`.
 * A refusal here happens before any task document exists, and every refusal names its code.
 * The adapter deliberately refuses anything that would let the operator layer impersonate a
 * Software Factory branch, carry money into a job, smuggle a credential, or reshape a document.
 */

import { createHash } from 'node:crypto';
import {
  compileBriefToTaskDocument,
  type GuidedBrief,
  type GuidedIntakeDraft,
} from './guidedIntakeService';
import { parseTaskDocument } from './taskDocumentService';

const CONTRACT_SCHEMA = 'ops-chamber.contract/v1';
const SOURCE_REPO = 'ops-chamber';
const TARGET_REPO = 'Software-Factory';
const KINDS = ['job', 'offer'] as const;
const CHANGE_TYPES = ['feat', 'fix', 'docs', 'chore'] as const;
const CURRENCIES = ['KES', 'USD'] as const;
const COMMERCIAL_STATES = ['not_charged', 'quoted', 'verified'] as const;
const COMMAND_PREFIXES = ['npm run ', 'python3 ', 'bash ', 'npx ', 'node '] as const;
const PLACEHOLDERS = [
  'TODO',
  'TBD',
  'FIXME',
  'CHANGE ME',
  'PLACEHOLDER',
  'CLIENT NAME',
  'REAL NAME',
  'RECEIPT_REF',
] as const;
const UNSAFE_COMMAND_CHARS = /[;&|`$><\r\n]/;
const BRANCH_PATTERN = /^[A-Za-z0-9._\/-]{1,128}$/;
const INTEGRATION_BRANCH = /^integration\/[A-Za-z0-9._-]{1,96}$/;
const PROVIDER_ID = /^[a-z][a-z0-9-]{0,63}$/;
const MODEL_NAME = /^[^\s#]{1,128}$/;
const CONTRACT_ID = /^OC-[A-Z0-9][A-Z0-9-]{3,63}$/;
const ARTIFACT_PATH = /^[A-Za-z0-9._\/-]{1,200}$/;

// Built from fragments so the gate itself never carries a literal credential.
const GITHUB_PATTERN = '\\bgh[' + 'pousr' + ']_[A-Za-z0-9]{20,}\\b';
const SECRET_PATTERNS: readonly RegExp[] = [
  new RegExp('\\b(?:sk|xox[baprs]|AIza)[A-Za-z0-9_-]{20,}\\b'),
  new RegExp(GITHUB_PATTERN),
  new RegExp('\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}'),
  new RegExp(
    '\\b(?:password|passwd|api[_-]?key|secret|token)\\s*[:=]\\s*' +
      '(?!\\{env:)[A-Za-z0-9/+-]{12,}',
    'i',
  ),
];

const ALLOWED_FIELDS = [
  'schema', 'id', 'kind', 'title', 'goal', 'inputs', 'acceptance_checks', 'expected_output',
  'constraints', 'change_type', 'provider', 'source', 'target', 'evidence_expectation',
  'commercial', 'offer_id', 'phase',
] as const;
const REQUIRED_FIELDS = [
  'schema', 'id', 'kind', 'title', 'goal', 'acceptance_checks', 'change_type',
  'provider', 'source', 'target', 'commercial',
] as const;

interface ProviderRef {
  id: string;
  model: string;
}

interface RepoRef {
  repo: string;
  branch: string;
}

interface Commercial {
  currency: string;
  amount_minor: number;
  state: string;
  evidence_reference?: string;
}

interface EvidenceExpectation {
  command: string;
  artifact?: string;
}

interface ChamberContract {
  schema: string;
  id: string;
  kind: string;
  title: string;
  goal: string;
  inputs: string[];
  acceptance_checks: string[];
  expected_output?: string;
  constraints: string[];
  change_type: string;
  provider: ProviderRef;
  source: RepoRef;
  target: RepoRef;
  evidence_expectation?: EvidenceExpectation;
  commercial: Commercial;
  offer_id?: string;
  phase?: string;
}

export interface ChamberContractDraft {
  contractId: string;
  contractSha256: string;
  title: string;
  document: string;
  milestones: Array<{ id: string; title: string }>;
  providerId: string;
  model: string;
  source: RepoRef;
  target: RepoRef;
  /** The validated work statement, carried so an intake bridge can record it without re-reading the contract. */
  goal: string;
  /** The allow-listed acceptance commands; the intake records them as the job's criteria. */
  acceptanceChecks: string[];
  expectedOutput?: string;
  /** Always `amount_minor: 0` / `not_charged` here — the adapter refuses anything else above. */
  commercial: Commercial;
}

function fail(code: string, detail?: string): Error {
  return new Error(detail ? `${code}:${detail}` : code);
}

function record(value: unknown, code: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw fail(code);
  return value as Record<string, unknown>;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [key, item] of entries) out[key] = canonical(item);
    return out;
  }
  return value;
}

function digest(contract: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonical(contract))).digest('hex');
}

function boundedText(value: unknown, field: string, minimum: number, maximum: number): string {
  if (typeof value !== 'string') throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  const text = value.trim();
  if (text.length < minimum || text.length > maximum) throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  const upper = text.toUpperCase();
  for (const placeholder of PLACEHOLDERS) {
    if (upper.includes(placeholder)) throw fail('CHAMBER_CONTRACT_PLACEHOLDER', field);
  }
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(text)) throw fail('CHAMBER_CONTRACT_SECRET_VALUE', field);
  }
  return text;
}

/**
 * A line copied verbatim into the task document. Prose may contain shell punctuation —
 * "secrets only by name; never by value" is a valid constraint — but it may not carry a new
 * line or a markdown heading, because that would reshape the document the loop parses.
 */
function textLine(value: unknown, field: string): string {
  const line = boundedText(value, field, 1, 500);
  if (/[\r\n]/.test(line) || line.startsWith('#')) {
    throw fail('CHAMBER_CONTRACT_CHECK_MALFORMED', field);
  }
  return line;
}

/** Free text may span lines, but no line may become a heading in the compiled document. */
function freeText(value: unknown, field: string, minimum: number, maximum: number): string {
  const text = boundedText(value, field, minimum, maximum);
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) throw fail('CHAMBER_CONTRACT_CHECK_MALFORMED', field);
  }
  return text;
}

/** Only allow-listed, single-line, shell-inert commands become acceptance criteria. */
function command(value: unknown, field: string): string {
  const line = textLine(value, field);
  if (!COMMAND_PREFIXES.some((prefix) => line.startsWith(prefix)) || UNSAFE_COMMAND_CHARS.test(line)) {
    throw fail('CHAMBER_CONTRACT_CHECK_MALFORMED', field);
  }
  return line;
}

function stringArray(
  value: unknown,
  field: string,
  maximum: number,
  as: 'text' | 'command' = 'text',
): string[] {
  if (!Array.isArray(value)) throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  if (value.length > maximum) throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  return value.map((item) => (as === 'command' ? command(item, field) : textLine(item, field)));
}

function providerRef(value: unknown): ProviderRef {
  const source = record(value, 'CHAMBER_CONTRACT_MALFORMED');
  const keys = Object.keys(source).sort();
  if (keys.join(',') !== 'id,model') throw fail('CHAMBER_CONTRACT_MALFORMED', 'provider');
  const id = boundedText(source.id, 'provider.id', 1, 64);
  const model = boundedText(source.model, 'provider.model', 1, 128);
  if (!PROVIDER_ID.test(id) || !MODEL_NAME.test(model)) {
    throw fail('CHAMBER_CONTRACT_MALFORMED', 'provider');
  }
  return { id, model };
}

function repoRef(value: unknown, field: string): RepoRef {
  const source = record(value, 'CHAMBER_CONTRACT_MALFORMED');
  const keys = Object.keys(source).sort();
  if (keys.join(',') !== 'branch,repo') throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  const repo = boundedText(source.repo, `${field}.repo`, 1, 64);
  const branch = boundedText(source.branch, `${field}.branch`, 1, 128);
  if (!BRANCH_PATTERN.test(branch)) throw fail('CHAMBER_CONTRACT_MALFORMED', field);
  return { repo, branch };
}

function commercialRef(value: unknown): Commercial {
  const source = record(value, 'CHAMBER_CONTRACT_MALFORMED');
  const allowed = ['amount_minor', 'currency', 'evidence_reference', 'state'];
  for (const key of Object.keys(source)) {
    if (!allowed.includes(key)) throw fail('CHAMBER_CONTRACT_UNKNOWN_FIELD', `commercial.${key}`);
  }
  if (!('currency' in source) || !('amount_minor' in source) || !('state' in source)) {
    throw fail('CHAMBER_CONTRACT_REQUIRED_FIELD', 'commercial');
  }
  const currency = boundedText(source.currency, 'commercial.currency', 3, 3);
  const state = boundedText(source.state, 'commercial.state', 1, 32);
  const amount = source.amount_minor;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0) {
    throw fail('CHAMBER_CONTRACT_MONEY_NOT_INTEGER', 'commercial.amount_minor');
  }
  if (!(CURRENCIES as readonly string[]).includes(currency)) {
    throw fail('CHAMBER_CONTRACT_MALFORMED', 'commercial.currency');
  }
  if (!(COMMERCIAL_STATES as readonly string[]).includes(state)) {
    throw fail('CHAMBER_CONTRACT_MALFORMED', 'commercial.state');
  }
  const commercial: Commercial = { currency, amount_minor: amount, state };
  if ('evidence_reference' in source) {
    commercial.evidence_reference = textLine(source.evidence_reference, 'commercial.evidence_reference');
  }
  return commercial;
}

function evidenceRef(value: unknown): EvidenceExpectation {
  const source = record(value, 'CHAMBER_CONTRACT_MALFORMED');
  const keys = Object.keys(source).sort();
  if (!keys.includes('command') || keys.some((key) => key !== 'command' && key !== 'artifact')) {
    throw fail('CHAMBER_CONTRACT_CHECK_MALFORMED', 'evidence_expectation');
  }
  const result: EvidenceExpectation = { command: command(source.command, 'evidence_expectation.command') };
  if ('artifact' in source) {
    const artifact = textLine(source.artifact, 'evidence_expectation.artifact');
    if (!ARTIFACT_PATH.test(artifact) || artifact.includes('..')) {
      throw fail('CHAMBER_CONTRACT_CHECK_MALFORMED', 'evidence_expectation.artifact');
    }
    result.artifact = artifact;
  }
  return result;
}

function validate(raw: unknown): ChamberContract {
  const source = record(raw, 'CHAMBER_CONTRACT_REQUIRED');
  for (const key of Object.keys(source)) {
    if (!(ALLOWED_FIELDS as readonly string[]).includes(key)) {
      throw fail('CHAMBER_CONTRACT_UNKNOWN_FIELD', key);
    }
  }
  for (const key of REQUIRED_FIELDS) {
    if (!(key in source)) throw fail('CHAMBER_CONTRACT_REQUIRED_FIELD', key);
  }

  if (source.schema !== CONTRACT_SCHEMA) throw fail('CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED');
  const id = boundedText(source.id, 'id', 4, 64);
  if (!CONTRACT_ID.test(id)) throw fail('CHAMBER_CONTRACT_MALFORMED', 'id');
  if (!(KINDS as readonly string[]).includes(String(source.kind))) {
    throw fail('CHAMBER_CONTRACT_MALFORMED', 'kind');
  }
  if (source.kind !== 'job') throw fail('CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE', String(source.kind));

  const title = textLine(source.title, 'title');
  const goal = freeText(source.goal, 'goal', 20, 2000);
  const inputs = stringArray(source.inputs ?? [], 'inputs', 20);
  const acceptanceChecks = stringArray(source.acceptance_checks, 'acceptance_checks', 20, 'command');
  if (acceptanceChecks.length === 0) throw fail('CHAMBER_CONTRACT_CHECKS_REQUIRED');
  const constraints = stringArray(source.constraints ?? [], 'constraints', 20);
  const expectedOutput = 'expected_output' in source
    ? textLine(source.expected_output, 'expected_output')
    : undefined;

  const changeType = boundedText(source.change_type, 'change_type', 1, 32);
  if (!(CHANGE_TYPES as readonly string[]).includes(changeType)) {
    throw fail('CHAMBER_CONTRACT_MALFORMED', 'change_type');
  }

  const provider = providerRef(source.provider);
  const from = repoRef(source.source, 'source');
  if (from.repo !== SOURCE_REPO || from.branch !== 'master') {
    throw fail('CHAMBER_CONTRACT_SOURCE_REFUSED', `${from.repo}/${from.branch}`);
  }
  const to = repoRef(source.target, 'target');
  if (to.repo !== TARGET_REPO || !INTEGRATION_BRANCH.test(to.branch) || to.branch === 'integration/main') {
    throw fail('CHAMBER_CONTRACT_TARGET_REFUSED', `${to.repo}/${to.branch}`);
  }

  const evidence = 'evidence_expectation' in source ? evidenceRef(source.evidence_expectation) : undefined;
  const commercial = commercialRef(source.commercial);
  if (commercial.amount_minor !== 0 || commercial.state !== 'not_charged') {
    throw fail('CHAMBER_CONTRACT_MONEY_UNVERIFIED', 'job contracts are never charged');
  }
  if ('offer_id' in source || 'phase' in source) {
    throw fail('CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE', 'job contract carries offer fields');
  }

  const contract: ChamberContract = {
    schema: CONTRACT_SCHEMA,
    id,
    kind: 'job',
    title,
    goal,
    inputs,
    acceptance_checks: acceptanceChecks,
    constraints,
    change_type: changeType,
    provider,
    source: from,
    target: to,
    commercial,
  };
  if (expectedOutput !== undefined) contract.expected_output = expectedOutput;
  if (evidence !== undefined) contract.evidence_expectation = evidence;
  return contract;
}

/**
 * Compile one ops-chamber job contract into the loop's task document.
 * Pure: the same contract bytes always yield the same document and the same digest.
 */
export function compileChamberContract(raw: unknown): ChamberContractDraft {
  const contract = validate(raw);
  const brief: GuidedBrief = {
    title: contract.title,
    goal: contract.goal,
    inputs: [
      ...contract.inputs,
      `Contract: ${contract.id}.`,
      `Source: ${contract.source.repo}@${contract.source.branch}.`,
      `Target: ${contract.target.repo}@${contract.target.branch}.`,
    ],
    acceptance_checks: contract.acceptance_checks,
    expected_output: contract.expected_output,
    constraints: [
      ...contract.constraints,
      `Contract schema: ${CONTRACT_SCHEMA}.`,
      'Commercial state: not charged; this compile claims no income.',
      'The adapter compiles data; it does not execute the run or grant a push.',
    ],
    type: contract.change_type,
    providerId: contract.provider.id,
    model: contract.provider.model,
  };
  let draft: GuidedIntakeDraft;
  try {
    draft = compileBriefToTaskDocument(brief);
  } catch (error) {
    throw fail('CHAMBER_CONTRACT_DRAFT_INVALID', error instanceof Error ? error.message : undefined);
  }
  try {
    parseTaskDocument(draft.document);
  } catch (error) {
    throw fail('CHAMBER_CONTRACT_DRAFT_INVALID', error instanceof Error ? error.message : undefined);
  }
  return {
    contractId: contract.id,
    contractSha256: digest(raw),
    title: draft.title,
    document: draft.document,
    milestones: draft.milestones,
    providerId: draft.providerId,
    model: draft.model,
    source: contract.source,
    target: contract.target,
    goal: contract.goal,
    acceptanceChecks: contract.acceptance_checks,
    ...(contract.expected_output === undefined ? {} : { expectedOutput: contract.expected_output }),
    commercial: contract.commercial,
  };
}
