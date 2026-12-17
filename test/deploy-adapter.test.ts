import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ADAPTER_CREDENTIALS,
  DEPLOY_HOOKS,
  DeployAdapterError,
  adapterRoot,
  deployWithHealthcheck,
  invokeHook,
  type DeployHook,
} from '../src/services/deployAdapterService';

const repoRoot = process.cwd();

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function fakeExec(outcomes: Partial<Record<DeployHook, 'ok' | 'fail'>>, seen: { env?: Record<string, string>; hooks: string[] }) {
  return (_cmd: string, args: string[], opts: { cwd: string; env: Record<string, string>; encoding: string; timeout: number; stdio: unknown }): string => {
    const hook = path.basename(args[0] ?? '', '.sh') as DeployHook;
    seen.hooks.push(hook);
    seen.env = opts.env;
    if (outcomes[hook] === 'fail') {
      const err = Object.assign(new Error('hook failed'), { status: 1, stdout: '', stderr: `simulated ${hook} failure` });
      throw err;
    }
    return `simulated ${hook} ok`;
  };
}

test('deploy contract declares exactly four hooks and the credential names are not values', () => {
  assert.deepEqual([...DEPLOY_HOOKS], ['provision', 'push-artifact', 'healthcheck', 'rollback']);
  assert.deepEqual([...ADAPTER_CREDENTIALS.railway], ['RAILWAY_TOKEN']);
  assert.deepEqual([...ADAPTER_CREDENTIALS['aws-local']], ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']);
});

test('railway dry-run full deploy succeeds, writes one audit receipt per hook, and touches no network', () => {
  const auditDir = path.join(tempDir('sf-adapt-'), 'audits');
  const result = deployWithHealthcheck({ repoRoot, adapter: 'railway', unitId: 'unit-dry', auditDir });
  assert.equal(result.status, 'DEPLOYED');
  assert.equal(result.healthOk, true);
  assert.equal(result.rolledBack, false);
  assert.deepEqual(result.receipts.map((r) => r.hook), ['provision', 'push-artifact', 'healthcheck']);
  assert.ok(result.receipts.every((r) => r.mode === 'dry-run' && r.status === 'SUCCEEDED'));
  assert.ok(result.receipts.every((r) => r.exit_code === 0 && typeof r.script_sha256 === 'string'));
  assert.equal(fs.readdirSync(auditDir).length, 3);
  fs.rmSync(path.dirname(auditDir), { recursive: true, force: true });
});

test('aws-local dry-run fallback runs all four hooks without contacting LocalStack', () => {
  const hooks: string[] = [];
  for (const hook of DEPLOY_HOOKS) {
    const r = invokeHook({ repoRoot, adapter: 'aws-local', unitId: 'unit-lab', hook });
    assert.equal(r.status, 'SUCCEEDED');
    assert.equal(r.mode, 'dry-run');
    hooks.push(r.hook);
  }
  assert.deepEqual(hooks, [...DEPLOY_HOOKS]);
});

test('live mode is refused without SF_ADAPTER_LIVE=1 and the hook is never executed', () => {
  const previous = process.env.SF_ADAPTER_LIVE;
  delete process.env.SF_ADAPTER_LIVE;
  try {
    const seen = { hooks: [] };
    assert.throws(
      () => invokeHook({ repoRoot, adapter: 'railway', unitId: 'u', hook: 'provision', live: true, exec: fakeExec({}, seen) as never }),
      (err: unknown) => {
        const e = err as DeployAdapterError;
        return e.code === 'ADAPTER_LIVE_REFUSED' && e.receipt?.status === 'REFUSED' && e.receipt.reason === 'live_requires_SF_ADAPTER_LIVE';
      },
    );
    assert.deepEqual(seen.hooks, []);
  } finally {
    if (previous === undefined) delete process.env.SF_ADAPTER_LIVE;
    else process.env.SF_ADAPTER_LIVE = previous;
  }
});

test('live mode is refused when the target credential name is not supplied', () => {
  const previous = process.env.SF_ADAPTER_LIVE;
  process.env.SF_ADAPTER_LIVE = '1';
  try {
    assert.throws(
      () => invokeHook({ repoRoot, adapter: 'railway', unitId: 'u', hook: 'provision', live: true, env: {}, exec: fakeExec({}, { hooks: [] }) as never }),
      (err: unknown) => {
        const e = err as DeployAdapterError;
        return e.code === 'ADAPTER_CREDENTIAL_REFUSED' && e.receipt?.status === 'REFUSED' && e.receipt.reason === 'credential_names_missing';
      },
    );
  } finally {
    if (previous === undefined) delete process.env.SF_ADAPTER_LIVE;
    else process.env.SF_ADAPTER_LIVE = previous;
  }
});

test('live mode with gate and credential name succeeds and never writes the secret value to a receipt', () => {
  const previous = process.env.SF_ADAPTER_LIVE;
  process.env.SF_ADAPTER_LIVE = '1';
  const secret = 'railway-token-value-that-must-not-appear';
  try {
    const seen: { env?: Record<string, string>; hooks: string[] } = { hooks: [] };
    const receipt = invokeHook({
      repoRoot, adapter: 'railway', unitId: 'u', hook: 'provision', live: true,
      env: { RAILWAY_TOKEN: secret }, exec: fakeExec({ provision: 'ok' }, seen) as never,
    });
    assert.equal(receipt.status, 'SUCCEEDED');
    assert.equal(receipt.mode, 'live');
    assert.equal(seen.env?.RAILWAY_TOKEN, secret);
    assert.equal(JSON.stringify(receipt).includes(secret), false);
  } finally {
    if (previous === undefined) delete process.env.SF_ADAPTER_LIVE;
    else process.env.SF_ADAPTER_LIVE = previous;
  }
});

test('healthcheck failure invokes rollback and records all four receipts', () => {
  const dir = tempDir('sf-adapt-rollback-');
  const auditDir = path.join(dir, 'audits');
  const seen: { env?: Record<string, string>; hooks: string[] } = { hooks: [] };
  const result = deployWithHealthcheck({
    repoRoot, adapter: 'railway', unitId: 'unit-rb', auditDir,
    exec: fakeExec({ healthcheck: 'fail', rollback: 'ok' }, seen) as never,
  });
  assert.equal(result.status, 'ROLLED_BACK');
  assert.equal(result.healthOk, false);
  assert.equal(result.rolledBack, true);
  assert.deepEqual(result.receipts.map((r) => r.hook), ['provision', 'push-artifact', 'healthcheck', 'rollback']);
  assert.equal(result.receipts[2]?.status, 'FAILED');
  assert.equal(result.receipts[3]?.status, 'SUCCEEDED');
  assert.deepEqual(seen.hooks, ['provision', 'push-artifact', 'healthcheck', 'rollback']);
  assert.equal(fs.readdirSync(auditDir).length, 4);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('missing hook and path traversal are refused before execution', () => {
  const empty = tempDir('sf-adapt-empty-');
  assert.throws(
    () => invokeHook({ repoRoot: empty, adapter: 'railway', unitId: 'u', hook: 'provision' }),
    (err: unknown) => (err as DeployAdapterError).code === 'ADAPTER_HOOK_MISSING',
  );
  assert.throws(
    () => adapterRoot(repoRoot, '../../etc'),
    (err: unknown) => (err as DeployAdapterError).code === 'ADAPTER_NAME_REFUSED',
  );
  fs.rmSync(empty, { recursive: true, force: true });
});

test('real CLI path forwards a credential by name without leaking its value to stdout or receipts', () => {
  const dir = tempDir('sf-adapt-cli-');
  const adapterDir = path.join(dir, 'adapters', 'probe');
  fs.mkdirSync(adapterDir, { recursive: true });
  for (const hook of DEPLOY_HOOKS) {
    const script = path.join(adapterDir, `${hook}.sh`);
    fs.writeFileSync(script, `#!/usr/bin/env bash\nset -euo pipefail\necho "probe ${hook} ok"\n`);
    fs.chmodSync(script, 0o755);
  }
  const secret = 'cli-secret-value-never-in-argv-or-receipt';
  const auditDir = path.join(dir, 'audits');
  const script = path.resolve('scripts/run-deploy.ts');
  const stdout = execFileSync(process.execPath, [
    '--import', 'tsx', script,
    '--repo', dir, '--adapter', 'probe', '--unit', 'cli-unit', '--deploy', '--live',
    '--env-name', 'ADAPTER_API_TOKEN', '--audit-dir', auditDir, '--json',
  ], {
    cwd: repoRoot, encoding: 'utf8',
    env: { ...process.env, SF_ADAPTER_LIVE: '1', ADAPTER_API_TOKEN: secret },
  });
  assert.equal(JSON.parse(stdout).status, 'DEPLOYED');
  assert.equal(stdout.includes(secret), false);
  const receiptFiles = fs.readdirSync(auditDir);
  const receipts = receiptFiles.map((f) => fs.readFileSync(path.join(auditDir, f), 'utf8')).join('\n');
  assert.equal(receipts.includes(secret), false);
  assert.equal(receiptFiles.length, 3);
  for (const file of receiptFiles) {
    assert.equal(JSON.parse(fs.readFileSync(path.join(auditDir, file), 'utf8')).mode, 'live');
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
