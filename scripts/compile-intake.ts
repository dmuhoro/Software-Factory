/**
 * One-command guided intake: compile a plain brief into the loop's task document.
 *
 * Offline and deterministic — no model call, no network, no secrets. The provider and
 * model are the operator's choice, recorded verbatim; this command never chooses them.
 *
 *   npm run intake:compile -- --brief templates/guided-intake/brief.example.json \
 *     --provider <provider-id> --model <model-name> --out /tmp/intake-task.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { compileBriefToTaskDocument, type GuidedBrief } from '../src/services/guidedIntakeService';

function usage(): string {
  return [
    'usage: intake:compile --brief <brief.json> --out <task.md> [--provider <id>] [--model <name>]',
    '',
    'The brief is JSON: { title?, goal, inputs?, acceptance_checks, expected_output?,',
    'constraints?, type?, providerId?, model? }. --provider/--model fill (or override) the',
    'brief values; the compiler records them verbatim into ## Models and never chooses.',
  ].join('\n');
}

function flag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : undefined;
}

function main(): void {
  const argv = process.argv.slice(2);
  const briefPath = flag(argv, '--brief');
  const outPath = flag(argv, '--out');
  if (!briefPath || !outPath) {
    process.stderr.write(`${usage()}\n`);
    process.exit(2);
  }
  let brief: GuidedBrief;
  try {
    brief = JSON.parse(fs.readFileSync(path.resolve(briefPath), 'utf8')) as GuidedBrief;
  } catch {
    process.stderr.write(`INTAKE_BRIEF_UNREADABLE: cannot read JSON at ${briefPath}\n`);
    process.exit(2);
  }
  const provider = flag(argv, '--provider');
  const model = flag(argv, '--model');
  const merged: GuidedBrief = {
    ...brief,
    ...(provider === undefined ? {} : { providerId: provider }),
    ...(model === undefined ? {} : { model }),
  };
  try {
    const draft = compileBriefToTaskDocument(merged);
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outPath), draft.document);
    process.stdout.write(`${JSON.stringify({ status: 'success', title: draft.title, milestones: draft.milestones, providerId: draft.providerId, model: draft.model, out: path.resolve(outPath) })}\n`);
  } catch (error) {
    const code = String(error instanceof Error ? error.message : error).split(':')[0];
    process.stderr.write(`${String(error instanceof Error ? error.message : error)}\n`);
    process.exitCode = code === 'LOOP_INTAKE_DRAFT_INVALID' ? 3 : 2;
  }
}

main();
