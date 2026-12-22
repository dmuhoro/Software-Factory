/**
 * Record one ops-chamber job contract as a bounded factory intake.
 *
 * Offline, deterministic, and approval-preserving: the contract supplies the work; this
 * command validates it through the chamber adapter, records one IDEA job in the factory's
 * own ledger (the existing writer), and writes the compiled task document to --out. It never
 * starts a run, calls a model, opens a socket, or moves money, secrets, or note bodies.
 * A refused contract records no job, writes no document, and exits non-zero with a named code.
 *
 *   npm run intake:record-chamber -- --contract contract.json --tenant founder --out /tmp/task.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { recordChamberJobIntake } from '../src/services/chamberJobIntakeService';

function usage(): string {
  return [
    'usage: record-chamber-intake --contract <contract.json> --tenant <tenant-id> --out <task.md>',
    '',
    'The contract must be ops-chamber.contract/v1 with kind=job. Only accepted jobs record;',
    'offer contracts, money-bearing jobs, inline secrets and non-integration targets are refused.',
  ].join('\n');
}

function flag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : undefined;
}

function main(): void {
  const argv = process.argv.slice(2);
  const contractPath = flag(argv, '--contract');
  const tenantId = flag(argv, '--tenant');
  const outPath = flag(argv, '--out');
  if (contractPath === undefined || tenantId === undefined || outPath === undefined) {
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
    const { job, draft } = recordChamberJobIntake(tenantId, raw);
    const resolved = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, draft.document);
    process.stdout.write(`${JSON.stringify({
      status: 'success',
      jobId: job.id,
      jobStatus: job.status,
      contractId: draft.contractId,
      contractSha256: draft.contractSha256,
      title: draft.title,
      acceptanceCriteria: draft.acceptanceChecks,
      providerId: draft.providerId,
      model: draft.model,
      source: draft.source,
      target: draft.target,
      commercial: draft.commercial,
      out: resolved,
    })}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  }
}

main();
