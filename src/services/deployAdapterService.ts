/**
 * Deploy adapter contract (Sprint 40 / Phase 2).
 *
 * Railway is the primary real target; aws-local is a LocalStack lab seam. A target implements
 * exactly four hooks: provision, push-artifact, healthcheck, rollback. Every hook is invoked
 * with an explicit target name and an explicit dry-run/live mode. Dry-run is the default; a live
 * deploy is refused unless the operator sets SF_ADAPTER_LIVE=1 AND provides the target's own
 * operator-owned credential into the subprocess environment (this service never reads a secret
 * value and never prints one).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const DEPLOY_HOOKS = ['provision', 'push-artifact', 'healthcheck', 'rollback'] as const;
export type DeployHook = typeof DEPLOY_HOOKS[number];
const BUILTIN_ADAPTERS = ['railway', 'aws-local'] as const;
type BuiltinAdapter = typeof BUILTIN_ADAPTERS[number];

/**
 * Credential *names* a live run must supply. The service checks presence only: it never reads,
 * forwards to stdout, or logs a secret value. Custom adapters must declare ADAPTER_API_TOKEN.
 */
export const ADAPTER_CREDENTIALS: Record<string, readonly string[]> = {
  railway: ['RAILWAY_TOKEN'],
  'aws-local': ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
};

export interface AdapterReceipt {
  receipt_id: string;
  unit_id: string;
  adapter: string;
  hook: DeployHook;
  mode: 'dry-run' | 'live';
  status: 'SUCCEEDED' | 'FAILED' | 'REFUSED';
  reason?: string;
  exit_code: number | null;
  timestamp: string;
  script_sha256: string | null;
  output_sha256: string;
}

export class DeployAdapterError extends Error {
  public readonly code: string;
  public readonly receipt?: AdapterReceipt;
  constructor(code: string, message: string, receipt?: AdapterReceipt) {
    super(`${code}: ${message}`);
    this.name = 'DeployAdapterError';
    this.code = code;
    this.receipt = receipt;
  }
}

export function isDeployHook(v: string): v is DeployHook {
  return (DEPLOY_HOOKS as readonly string[]).includes(v);
}

function isBuiltinAdapter(v: string): v is BuiltinAdapter {
  return (BUILTIN_ADAPTERS as readonly string[]).includes(v);
}

export function adapterRoot(repoRoot: string, adapter: string): string {
  if (!isBuiltinAdapter(adapter) && !/^[a-z0-9][a-z0-9-]*$/.test(adapter)) {
    throw new DeployAdapterError('ADAPTER_NAME_REFUSED', `adapter name is not allowlisted: ${adapter}`);
  }
  const root = path.resolve(repoRoot, 'adapters', adapter);
  const expected = path.resolve(repoRoot, 'adapters') + path.sep;
  if (!root.startsWith(expected)) {
    throw new DeployAdapterError('ADAPTER_PATH_REFUSED', `adapter resolves outside adapters/: ${adapter}`);
  }
  return root;
}

function hookScript(repoRoot: string, adapter: string, hook: string): string {
  if (!isDeployHook(hook)) throw new DeployAdapterError('ADAPTER_HOOK_REFUSED', `unknown hook: ${hook}`);
  return path.join(adapterRoot(repoRoot, adapter), `${hook}.sh`);
}

export interface InvokeOptions {
  repoRoot: string;
  adapter: string;
  hook: DeployHook;
  unitId: string;
  live?: boolean;
  now?: Date;
  env?: Record<string, string>;
  exec?: (cmd: string, args: string[], opts: { cwd: string; env: Record<string, string>; encoding: string; timeout: number; stdio: unknown }) => string;
}

function hash(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

export function invokeHook(opts: InvokeOptions): AdapterReceipt {
  const now = opts.now ?? new Date();
  const receiptId = hash(`${opts.unitId}:${opts.adapter}:${opts.hook}:${now.toISOString()}`).slice(0, 16);
  const script = hookScript(opts.repoRoot, opts.adapter, opts.hook);
  if (!fs.existsSync(script)) {
    throw new DeployAdapterError('ADAPTER_HOOK_MISSING', `hook not implemented: ${opts.adapter}/${opts.hook}`);
  }
  const mode: AdapterReceipt['mode'] = opts.live ? 'live' : 'dry-run';
  const scriptSha256 = hash(fs.readFileSync(script, 'utf8'));
  const base = {
    receipt_id: receiptId,
    unit_id: opts.unitId,
    adapter: opts.adapter,
    hook: opts.hook,
    mode,
    timestamp: now.toISOString(),
    script_sha256: scriptSha256,
  };
  const makeReceipt = (status: AdapterReceipt['status'], reason: string | undefined, exitCode: number | null, output: string): AdapterReceipt => ({
    ...base, status, reason, exit_code: exitCode, output_sha256: hash(String(output).slice(0, 20000)),
  });

  // Fail closed: a live run needs BOTH the operator's explicit gate AND the target's credential
  // name. Presence is checked by name; the value is never read, forwarded to stdout, or logged.
  if (mode === 'live') {
    if (process.env.SF_ADAPTER_LIVE !== '1') {
      const receipt = makeReceipt('REFUSED', 'live_requires_SF_ADAPTER_LIVE', null, '');
      throw new DeployAdapterError('ADAPTER_LIVE_REFUSED', 'live deploy requires SF_ADAPTER_LIVE=1', receipt);
    }
    const required = ADAPTER_CREDENTIALS[opts.adapter] ?? ['ADAPTER_API_TOKEN'];
    const missing = required.filter((name) => !(opts.env && name in opts.env));
    if (missing.length > 0) {
      const receipt = makeReceipt('REFUSED', 'credential_names_missing', null, '');
      throw new DeployAdapterError('ADAPTER_CREDENTIAL_REFUSED', `live deploy requires credential names: ${missing.join(', ')}`, receipt);
    }
  }

  const safeEnv: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: process.env.HOME ?? '/tmp',
    SF_UNIT_ID: opts.unitId,
    SF_ADAPTER_NAME: opts.adapter,
    SF_ADAPTER_MODE: mode,
  };
  // Only allowlisted names are forwarded. Values are never logged by this service.
  for (const [name, value] of Object.entries(opts.env ?? {})) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new DeployAdapterError('ADAPTER_ENV_NAME_REFUSED', `env name refused: ${name}`);
    safeEnv[name] = value;
  }
  const exec = opts.exec ?? ((cmd, args, e) => execFileSync(cmd, args, e as never).toString());
  let output = '';
  let exitCode: number | null = 0;
  let status: AdapterReceipt['status'] = 'SUCCEEDED';
  let reason: string | undefined;
  try {
    output = exec('bash', [script], { cwd: opts.repoRoot, env: safeEnv, encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err: any) {
    exitCode = typeof err?.status === 'number' ? err.status : 1;
    output = `${err?.stdout ?? ''}${err?.stderr ?? ''}`;
    status = 'FAILED';
    reason = 'hook_exit_nonzero';
  }
  const receipt = makeReceipt(status, reason, exitCode, output);
  if (status === 'FAILED') throw new DeployAdapterError('ADAPTER_HOOK_FAILED', `${opts.adapter}/${opts.hook} failed with exit ${exitCode}`, receipt);
  return receipt;
}

export interface DeployResult {
  unitId: string;
  adapter: string;
  receipts: AdapterReceipt[];
  healthOk: boolean;
  rolledBack: boolean;
  status: 'DEPLOYED' | 'ROLLED_BACK' | 'REFUSED';
}

/**
 * The real post-deploy boundary: provision → push → healthcheck; on a healthcheck failure,
 * rollback is invoked and the result is recorded as ROLLED_BACK. Fail closed: a refusal at any
 * hook aborts with a receipt, never reports success.
 */
export function deployWithHealthcheck(opts: Omit<InvokeOptions, 'hook'> & { auditDir?: string }): DeployResult {
  const receipts: AdapterReceipt[] = [];
  const writeReceipt = (r: AdapterReceipt): void => {
    receipts.push(r);
    if (opts.auditDir) {
      fs.mkdirSync(opts.auditDir, { recursive: true });
      const name = `${r.timestamp.replace(/[:.]/g, '-')}-${r.receipt_id}-${r.adapter}-${r.hook}.json`;
      fs.writeFileSync(path.join(opts.auditDir, name), JSON.stringify(r, null, 2) + '\n');
    }
  };
  try {
    writeReceipt(invokeHook({ ...opts, hook: 'provision' }));
    writeReceipt(invokeHook({ ...opts, hook: 'push-artifact' }));
  } catch (err) {
    if (err instanceof DeployAdapterError && err.receipt) writeReceipt(err.receipt);
    throw err;
  }
  try {
    writeReceipt(invokeHook({ ...opts, hook: 'healthcheck' }));
    return { unitId: opts.unitId, adapter: opts.adapter, receipts, healthOk: true, rolledBack: false, status: 'DEPLOYED' };
  } catch (err) {
    if (!(err instanceof DeployAdapterError && err.receipt)) throw err;
    writeReceipt(err.receipt);
    try {
      writeReceipt(invokeHook({ ...opts, hook: 'rollback' }));
    } catch (rb) {
      if (rb instanceof DeployAdapterError && rb.receipt) writeReceipt(rb.receipt);
      throw rb;
    }
    return { unitId: opts.unitId, adapter: opts.adapter, receipts, healthOk: false, rolledBack: true, status: 'ROLLED_BACK' };
  }
}
