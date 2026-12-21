/**
 * Compile one ops-chamber contract into the loop's task document.
 *
 * Offline, deterministic and read-only. The contract supplies the provider and model; this
 * command never chooses them, never calls a model, and never writes anything except --out.
 * A refused contract produces no output document and exits non-zero with a named code.
 *
 *   npm run contract:compile -- --contract contract.json --out /tmp/task.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { compileChamberContract } from '../src/services/chamberContractService';

function usage(): string {
  return [
    'usage: contract:compile --contract <contract.json> --out <task.md>',
    '',
    'The contract must be ops-chamber.contract/v1 with kind=job. Only job contracts compile;',
    'offer contracts, money-bearing jobs, inline credentials and non-integration targets are refused.',
  ].join('\n');
}

function flag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : undefined;
}

function main(): void {
  const argv = process.argv.slice(2);
  const contractPath = flag(argv, '--contract');
  const outPath = flag(argv, '--out');
  if (!contractPath || !outPath) {
    process.stderr.write(`${usage()}\n`);
    process.exit(2);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.resolve(contractPath), 'utf8')) as unknown;
  } catch {
    process.stderr.write('CHAMBER_CONTRACT_REQUIRED: cannot read the contract JSON\n');
    process.exit(2);
  }

  try {
    const draft = compileChamberContract(raw);
    const resolved = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, draft.document);
    process.stdout.write(`${JSON.stringify({
      status: 'success',
      contractId: draft.contractId,
      contractSha256: draft.contractSha256,
      title: draft.title,
      milestones: draft.milestones,
      providerId: draft.providerId,
      model: draft.model,
      source: draft.source,
      target: draft.target,
      out: resolved,
    })}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

main();
