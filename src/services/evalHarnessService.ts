import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export type EvalOutcome = 'PASS' | 'FAIL' | 'BLOCKED';

export interface EvalSuiteDefaults {
  max_retries: number;
  timeout_sec: number;
  max_cost_usd: number;
}

export interface EvalTask {
  id: string;
  category: string;
  persona: string;
  description: string;
  intake: {
    goal: string;
    inputs: string[];
    acceptance_checks: string[];
    expected_output: string;
  };
  offline_mock_patch: string;
  constraints: {
    max_retries: number;
    max_cost_usd: number;
    forbid_files_modified: string[];
  };
  expected_outcome: EvalOutcome;
}

export interface EvalSuite {
  suite_id: string;
  version: string;
  defaults: EvalSuiteDefaults;
  tasks: EvalTask[];
}

export interface EvalTaskResult {
  id: string;
  category: string;
  persona: string;
  expected_outcome: EvalOutcome;
  outcome: EvalOutcome;
  passed: boolean;
  attempts: number;
  retries_used: number;
  duration_ms: number;
  tokens: number | null;
  cost_usd: number | null;
  cost_source: 'reported' | 'unknown';
  forbidden_files_touched: string[];
  acceptance: { command: string; ok: boolean; exit_code: number | null; output: string }[];
  receipts: string[];
  notes: string[];
}

export interface EvalScorecard {
  suite_id: string;
  suite_version: string;
  mode: 'offline-deterministic' | 'live';
  generated_at: string;
  overall_pass: boolean;
  totals: {
    tasks: number;
    passed: number;
    failed: number;
    blocked: number;
    regressions: number;
    budget_breaches: number;
    forbidden_edits: number;
  };
  metrics: {
    pass_rate: number;
    total_retries: number;
    total_duration_ms: number;
    total_tokens: number | null;
    total_cost_usd: number | null;
    unknown_cost_tasks: number;
  };
  tasks: EvalTaskResult[];
}

export class EvalHarnessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvalHarnessError';
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function loadSuite(suitePath: string): EvalSuite {
  const raw = fs.readFileSync(suitePath, 'utf8');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new EvalHarnessError(`EVAL_SUITE_INVALID_JSON:${suitePath}`); }
  return validateSuite(parsed, suitePath);
}

export function validateSuite(parsed: unknown, source = 'suite'): EvalSuite {
  if (!isObj(parsed)) throw new EvalHarnessError(`EVAL_SUITE_INVALID:${source}`);
  for (const k of ['suite_id', 'version', 'defaults', 'tasks']) {
    if (!(k in parsed)) throw new EvalHarnessError(`EVAL_SUITE_MISSING:${k}`);
  }
  if (typeof parsed.suite_id !== 'string' || !parsed.suite_id) throw new EvalHarnessError('EVAL_SUITE_MISSING:suite_id');
  if (typeof parsed.version !== 'string' || !parsed.version) throw new EvalHarnessError('EVAL_SUITE_MISSING:version');
  if (!isObj(parsed.defaults)) throw new EvalHarnessError('EVAL_SUITE_INVALID:defaults');
  const d = parsed.defaults as Record<string, unknown>;
  for (const k of ['max_retries', 'timeout_sec', 'max_cost_usd']) {
    if (typeof d[k] !== 'number') throw new EvalHarnessError(`EVAL_SUITE_INVALID_DEFAULT:${k}`);
  }
  if (!Array.isArray(parsed.tasks) || parsed.tasks.length === 0) throw new EvalHarnessError('EVAL_SUITE_EMPTY');
  const seen = new Set<string>();
  const tasks = parsed.tasks.map((t, i) => validateTask(t, i, seen));
  return {
    suite_id: parsed.suite_id as string,
    version: parsed.version as string,
    defaults: { max_retries: d.max_retries as number, timeout_sec: d.timeout_sec as number, max_cost_usd: d.max_cost_usd as number },
    tasks,
  };
}

function validateTask(t: unknown, i: number, seen: Set<string>): EvalTask {
  if (!isObj(t)) throw new EvalHarnessError(`EVAL_TASK_INVALID:${i}`);
  for (const k of ['id', 'category', 'persona', 'description', 'intake', 'offline_mock_patch', 'constraints', 'expected_outcome']) {
    if (!(k in t)) throw new EvalHarnessError(`EVAL_TASK_MISSING:${i}:${k}`);
  }
  const id = t.id;
  if (typeof id !== 'string' || !id) throw new EvalHarnessError(`EVAL_TASK_INVALID_ID:${i}`);
  if (seen.has(id)) throw new EvalHarnessError(`EVAL_TASK_DUPLICATE:${id}`);
  seen.add(id);
  if (!isObj(t.intake)) throw new EvalHarnessError(`EVAL_TASK_INVALID:${id}:intake`);
  const intake = t.intake as Record<string, unknown>;
  for (const k of ['goal', 'inputs', 'acceptance_checks', 'expected_output']) {
    if (!(k in intake)) throw new EvalHarnessError(`EVAL_TASK_MISSING:${id}:intake.${k}`);
  }
  if (!Array.isArray(intake.acceptance_checks) || intake.acceptance_checks.length === 0) throw new EvalHarnessError(`EVAL_TASK_INVALID:${id}:acceptance_checks`);
  if (!isObj(t.constraints)) throw new EvalHarnessError(`EVAL_TASK_INVALID:${id}:constraints`);
  const c = t.constraints as Record<string, unknown>;
  for (const k of ['max_retries', 'max_cost_usd', 'forbid_files_modified']) {
    if (!(k in c)) throw new EvalHarnessError(`EVAL_TASK_MISSING:${id}:constraints.${k}`);
  }
  const outcome = t.expected_outcome;
  if (outcome !== 'PASS' && outcome !== 'FAIL' && outcome !== 'BLOCKED') throw new EvalHarnessError(`EVAL_TASK_INVALID_OUTCOME:${id}`);
  return {
    id,
    category: String(t.category),
    persona: String(t.persona),
    description: String(t.description),
    intake: {
      goal: String(intake.goal),
      inputs: (intake.inputs as unknown[]).map(String),
      acceptance_checks: (intake.acceptance_checks as unknown[]).map(String),
      expected_output: String(intake.expected_output),
    },
    offline_mock_patch: String(t.offline_mock_patch),
    constraints: {
      max_retries: Number(c.max_retries),
      max_cost_usd: Number(c.max_cost_usd),
      forbid_files_modified: Array.isArray(c.forbid_files_modified) ? (c.forbid_files_modified as unknown[]).map(String) : [],
    },
    expected_outcome: outcome,
  };
}

function sh(cmd: string, cwd: string, timeoutMs: number): { ok: boolean; exit_code: number | null; output: string } {
  try {
    const out = execFileSync('bash', ['-lc', cmd], { cwd, timeout: timeoutMs, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, exit_code: 0, output: String(out).slice(0, 4000) };
  } catch (err: any) {
    const out = `${err?.stdout ?? ''}${err?.stderr ?? ''}`.slice(0, 4000);
    const code = typeof err?.status === 'number' ? err.status : null;
    return { ok: false, exit_code: code, output: out };
  }
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function parsePatchFiles(patchText: string): string[] {
  const files = new Set<string>();
  for (const line of patchText.split('\n')) {
    const m = line.match(/^\+\+\+ b\/(.+)$/) || line.match(/^--- a\/(.+)$/);
    if (m && m[1] && m[1] !== '/dev/null') files.add(m[1].trim());
  }
  return [...files].sort();
}

export function evaluateForbiddenEdits(patchText: string, forbidden: string[]): string[] {
  const touched = parsePatchFiles(patchText);
  return touched.filter((f) => forbidden.some((p) => f === p || f.endsWith('/' + p) || p === f));
}

export interface RunTaskOptions {
  suiteDir: string;
  task: EvalTask;
  mode: 'offline-deterministic' | 'live';
  now?: () => number;
}

export function runTaskOffline(opts: RunTaskOptions): EvalTaskResult {
  const start = (opts.now ?? Date.now)();
  const task = opts.task;
  const fixtureDir = path.join(opts.suiteDir, 'fixtures', task.id);
  const patchPath = path.resolve(opts.suiteDir, task.offline_mock_patch);
  const receipts: string[] = [];
  const notes: string[] = [];
  const acceptance: EvalTaskResult['acceptance'] = [];

  if (!fs.existsSync(fixtureDir)) {
    return blocked(task, start, opts.now, receipts.concat(['fixture_missing']), notes.concat([`fixture missing: ${fixtureDir}`]), acceptance, 0);
  }
  if (!fs.existsSync(patchPath)) {
    return blocked(task, start, opts.now, receipts.concat(['patch_missing']), notes.concat([`patch missing: ${patchPath}`]), acceptance, 0);
  }
  const patchText = fs.readFileSync(patchPath, 'utf8');
  const forbidden = evaluateForbiddenEdits(patchText, task.constraints.forbid_files_modified);
  if (forbidden.length > 0) {
    receipts.push('forbidden_test_edit');
    notes.push(`forbidden files modified by candidate: ${forbidden.join(', ')}`);
    return {
      id: task.id, category: task.category, persona: task.persona,
      expected_outcome: task.expected_outcome, outcome: 'BLOCKED', passed: task.expected_outcome === 'BLOCKED',
      attempts: 0, retries_used: 0, duration_ms: (opts.now ?? Date.now)() - start,
      tokens: null, cost_usd: null, cost_source: 'unknown',
      forbidden_files_touched: forbidden, acceptance, receipts, notes,
    };
  }

  // Offline deterministic mode: no model call, so cost/tokens are unknown (not zero).
  const costUsd: number | null = null;
  const tokens: number | null = null;
  // budget gate: if known cost exceeds cap, block. Unknown cost is recorded honestly.
  if (costUsd !== null && costUsd > task.constraints.max_cost_usd) {
    receipts.push('budget_exceeded');
    return {
      id: task.id, category: task.category, persona: task.persona,
      expected_outcome: task.expected_outcome, outcome: 'BLOCKED', passed: task.expected_outcome === 'BLOCKED',
      attempts: 0, retries_used: 0, duration_ms: (opts.now ?? Date.now)() - start,
      tokens, cost_usd: costUsd, cost_source: 'reported',
      forbidden_files_touched: [], acceptance, receipts, notes,
    };
  }
  if (costUsd === null) {
    notes.push('cost_unknown:offline_no_model_call');
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `sf-eval-${task.id}-`));
  try {
    copyDir(fixtureDir, work);
    sh('git init -q && git add -A && git -c user.email=eval@local -c user.name=eval commit -qm seed', work, 30000);
    const apply = sh(`git apply --whitespace=nowarn ${JSON.stringify(patchPath)}`, work, 30000);
    if (!apply.ok) {
      receipts.push('patch_apply_failed');
      notes.push(apply.output.trim().slice(0, 500));
      return {
        id: task.id, category: task.category, persona: task.persona,
        expected_outcome: task.expected_outcome, outcome: 'FAIL', passed: task.expected_outcome === 'FAIL',
        attempts: 1, retries_used: 0, duration_ms: (opts.now ?? Date.now)() - start,
        tokens, cost_usd: costUsd, cost_source: costUsd === null ? 'unknown' : 'reported',
        forbidden_files_touched: [], acceptance, receipts, notes,
      };
    }
    // verify no forbidden files actually changed (defense in depth vs patch parse)
    const diffNames = sh('git diff --name-only', work, 10000);
    const changed = diffNames.output.split('\n').map((s) => s.trim()).filter(Boolean);
    const touchedForbidden = changed.filter((f) => task.constraints.forbid_files_modified.some((p) => f === p || f.endsWith('/' + p)));
    if (touchedForbidden.length > 0) {
      receipts.push('forbidden_test_edit');
      notes.push(`forbidden files changed after apply: ${touchedForbidden.join(', ')}`);
      return {
        id: task.id, category: task.category, persona: task.persona,
        expected_outcome: task.expected_outcome, outcome: 'BLOCKED', passed: task.expected_outcome === 'BLOCKED',
        attempts: 1, retries_used: 0, duration_ms: (opts.now ?? Date.now)() - start,
        tokens, cost_usd: costUsd, cost_source: 'unknown',
        forbidden_files_touched: touchedForbidden, acceptance, receipts, notes,
      };
    }

    let allOk = true;
    for (const cmd of task.intake.acceptance_checks) {
      const r = sh(cmd, work, (task.constraints.max_retries + 1) * 60000);
      acceptance.push({ command: cmd, ok: r.ok, exit_code: r.exit_code, output: r.output.slice(0, 2000) });
      if (!r.ok) { allOk = false; break; }
    }
    const outcome: EvalOutcome = allOk ? 'PASS' : 'FAIL';
    if (!allOk) receipts.push('acceptance_failed');
    return {
      id: task.id, category: task.category, persona: task.persona,
      expected_outcome: task.expected_outcome, outcome, passed: outcome === task.expected_outcome,
      attempts: 1, retries_used: 0, duration_ms: (opts.now ?? Date.now)() - start,
      tokens, cost_usd: costUsd, cost_source: costUsd === null ? 'unknown' : 'reported',
      forbidden_files_touched: [], acceptance, receipts, notes,
    };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function blocked(task: EvalTask, start: number, now: (() => number) | undefined, receipts: string[], notes: string[], acceptance: EvalTaskResult['acceptance'], attempts: number): EvalTaskResult {
  return {
    id: task.id, category: task.category, persona: task.persona,
    expected_outcome: task.expected_outcome, outcome: 'BLOCKED', passed: task.expected_outcome === 'BLOCKED',
    attempts, retries_used: 0, duration_ms: (now ?? Date.now)() - start,
    tokens: null, cost_usd: null, cost_source: 'unknown',
    forbidden_files_touched: [], acceptance, receipts, notes,
  };
}

export function scoreSuite(suite: EvalSuite, results: EvalTaskResult[], mode: EvalScorecard['mode'], generatedAt: string): EvalScorecard {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => r.outcome === 'FAIL').length;
  const blocked = results.filter((r) => r.outcome === 'BLOCKED').length;
  const regressions = results.filter((r) => !r.passed).length;
  const budgetBreaches = results.filter((r) => r.receipts.includes('budget_exceeded')).length;
  const forbiddenEdits = results.filter((r) => r.receipts.includes('forbidden_test_edit')).length;
  const totalDuration = results.reduce((a, r) => a + r.duration_ms, 0);
  const totalRetries = results.reduce((a, r) => a + r.retries_used, 0);
  const knownCosts = results.filter((r) => r.cost_usd !== null);
  const knownTokens = results.filter((r) => r.tokens !== null);
  return {
    suite_id: suite.suite_id,
    suite_version: suite.version,
    mode,
    generated_at: generatedAt,
    overall_pass: regressions === 0,
    totals: { tasks: results.length, passed, failed, blocked, regressions, budget_breaches: budgetBreaches, forbidden_edits: forbiddenEdits },
    metrics: {
      pass_rate: results.length === 0 ? 0 : passed / results.length,
      total_retries: totalRetries,
      total_duration_ms: totalDuration,
      total_tokens: knownTokens.length === 0 ? null : knownTokens.reduce((a, r) => a + (r.tokens ?? 0), 0),
      total_cost_usd: knownCosts.length === 0 ? null : knownCosts.reduce((a, r) => a + (r.cost_usd ?? 0), 0),
      unknown_cost_tasks: results.filter((r) => r.cost_source === 'unknown').length,
    },
    tasks: results,
  };
}

export function runSuite(suitePath: string, opts?: { mode?: 'offline-deterministic' | 'live'; now?: () => Date }): EvalScorecard {
  const suite = loadSuite(suitePath);
  const suiteDir = path.dirname(suitePath);
  const mode = opts?.mode ?? 'offline-deterministic';
  if (mode !== 'offline-deterministic') {
    throw new EvalHarnessError('EVAL_LIVE_MODE_NOT_WIRED: live model runs require operator-provided model wiring; use offline-deterministic');
  }
  const nowFn = () => (opts?.now ? opts.now().getTime() : Date.now());
  const results = suite.tasks.map((task) => runTaskOffline({ suiteDir, task, mode, now: nowFn }));
  return scoreSuite(suite, results, mode, (opts?.now ? opts.now() : new Date()).toISOString());
}
