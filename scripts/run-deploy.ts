#!/usr/bin/env tsx
/**
 * `npm run deploy:adapter -- --adapter <name> --unit <id> --hook <hook> [--live]`
 * `npm run deploy:adapter -- --adapter <name> --unit <id> --deploy [--live]`
 *
 * Operator CLI for the deploy adapter contract (Phase 2). Dry-run is the default. Live runs need
 * `SF_ADAPTER_LIVE=1` plus credential *names* passed with `--env-name`; values are read from the
 * operator's environment and are never accepted on the command line (argv-leak control), logged,
 * or written to a receipt.
 *
 * Exit codes: 0 success · 1 refusal/usage · 2 hook failure · 3 healthcheck rollback.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  DeployAdapterError,
  deployWithHealthcheck,
  invokeHook,
  isDeployHook,
  type DeployHook,
} from '../src/services/deployAdapterService';

function values(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] !== '--env-name') continue;
    const name = process.argv[i + 1];
    if (!name || name.startsWith('--')) throw new DeployAdapterError('FLAG_REQUIRES_VALUE', '--env-name requires a name');
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new DeployAdapterError('ADAPTER_ENV_NAME_REFUSED', `env name refused: ${name}`);
    const value = process.env[name];
    if (value === undefined) throw new DeployAdapterError('ENV_NAME_MISSING', `operator environment missing: ${name}`);
    out[name] = value;
    i++;
  }
  return out;
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new DeployAdapterError('FLAG_REQUIRES_VALUE', `${name} requires a value`);
  return v;
}

function usage(): string {
  return [
    'Usage: npm run deploy:adapter -- --adapter <name> --unit <id> (--hook <hook> | --deploy) [options]',
    '',
    '  --repo <path>       repository root holding adapters/ (default: cwd)',
    '  --adapter <name>    adapters/<name> (railway | aws-local | a local adapter dir)',
    '  --unit <id>         unit identifier (SF_UNIT_ID)',
    '  --hook <hook>       provision | push-artifact | healthcheck | rollback',
    '  --deploy            run provision → push-artifact → healthcheck, rollback on failure',
    '  --live              live mode (also requires SF_ADAPTER_LIVE=1)',
    '  --env-name NAME     forward NAME from the operator environment (repeatable; no values in argv)',
    '  --audit-dir <path>  receipt directory (default: .data/deploy-audits/<unit>)',
    '  --json              print the result/receipt as JSON',
    '  --help              this text',
  ].join('\n');
}

async function main(): Promise<number> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  try {
    const adapter = flag('--adapter');
    const unitId = flag('--unit');
    const hookArg = flag('--hook');
    const fullDeploy = process.argv.includes('--deploy');
    if (!adapter || !unitId) throw new DeployAdapterError('FLAG_REQUIRED', '--adapter and --unit are required');
    if (Boolean(hookArg) === fullDeploy) throw new DeployAdapterError('FLAG_CONFLICT', 'provide exactly one of --hook or --deploy');
    if (hookArg && !isDeployHook(hookArg)) throw new DeployAdapterError('ADAPTER_HOOK_REFUSED', `unknown hook: ${hookArg}`);
    const env = values();
    const live = process.argv.includes('--live');
    const auditDir = path.resolve(flag('--audit-dir') ?? path.join('.data', 'deploy-audits', unitId));
    const repoRoot = path.resolve(flag('--repo') ?? process.cwd());
    const json = process.argv.includes('--json');

    if (fullDeploy) {
      const result = deployWithHealthcheck({ repoRoot, adapter, unitId, live, env, auditDir });
      process.stdout.write(`${json ? JSON.stringify(result, null, 2) + '\n' : `${result.status} adapter=${adapter} unit=${unitId} health=${result.healthOk} rollback=${result.rolledBack}\n`}`);
      return result.status === 'ROLLED_BACK' ? 3 : 0;
    }

    const receipt = invokeHook({ repoRoot, adapter, unitId, hook: hookArg as DeployHook, live, env });
    // Persist a single-hook receipt too, through the same audited writer used by the full path.
    fs.mkdirSync(auditDir, { recursive: true });
    fs.writeFileSync(
      path.join(auditDir, `${receipt.timestamp.replace(/[:.]/g, '-')}-${receipt.receipt_id}-${adapter}-${receipt.hook}.json`),
      JSON.stringify(receipt, null, 2) + '\n',
    );
    process.stdout.write(`${json ? JSON.stringify(receipt, null, 2) + '\n' : `${receipt.status} ${adapter}/${receipt.hook} mode=${receipt.mode} unit=${unitId} receipt=${receipt.receipt_id}\n`}`);
    return 0;
  } catch (err) {
    if (err instanceof DeployAdapterError) {
      process.stderr.write(`${err.message}\n`);
      return 1;
    }
    process.stderr.write(`DEPLOY_INTERNAL:${(err as Error).message}\n`);
    return 1;
  }
}

main().then((code) => { process.exitCode = code; });
