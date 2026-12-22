/**
 * The self-hosted runner workflow is a trust boundary, not a convenience.
 *
 * These assertions are deliberately textual: a workflow that is valid YAML but runs on the
 * wrong label, or carries a secret context, still defeats the boundary. `scripts/verify-self-hosted-workflow.sh`
 * adds actionlint and a YAML parse; this file makes the contract part of `npm test` so a regression
 * cannot wait for a runner that may be offline.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const workflowPath = path.join(root, '.github', 'workflows', 'self-hosted-verify.yml');
const configPath = path.join(root, '.github', 'actionlint.yaml');
const runbookPath = path.join(root, 'docs', 'SELF_HOSTED_RUNNER_RUNBOOK.md');

test('self-hosted workflow exists and targets only the labelled operator runners', () => {
  const wf = fs.readFileSync(workflowPath, 'utf8');
  assert.match(wf, /runs-on: \[self-hosted, linux, x64, sf-verify\]/);
  assert.match(wf, /runs-on: \[self-hosted, windows, x64, sf-ui\]/);
  assert.equal(wf.includes('runs-on: ubuntu-latest'), false);
  assert.equal(wf.includes('runs-on: windows-latest'), false);
});

test('self-hosted workflow has no secret context, fork trigger or automatic trigger', () => {
  const wf = fs.readFileSync(workflowPath, 'utf8');
  assert.equal(wf.includes('secrets.'), false, 'a self-hosted runner must not receive repository secrets');
  assert.equal(wf.includes('pull_request_target'), false, 'a self-hosted runner must not receive fork code');
  assert.match(wf, /^\s+workflow_dispatch:/m);
  assert.equal(/^\s*(push|pull_request):/m.test(wf), false);
});

test('self-hosted workflow runs only credential-free gates, with a fail-closed sandbox preflight', () => {
  const wf = fs.readFileSync(workflowPath, 'utf8');
  for (const gate of [
    'npm ci', 'npm run lint', 'npm run knip', 'npm run verify:eval',
    'npm run verify:deploy-adapter', 'npm run verify:guided-intake', 'npm run verify:chamber-contract', 'npm run verify:chamber-intake', 'npm run verify:repeat-failure', 'npm run verify:docs',
    'npm run verify:secrets', 'verify-release.sh --pre-release', 'bwrap --version',
    'npm run build', 'npm run verify:self-hosted-workflow',
  ]) {
    assert.ok(wf.includes(gate), `workflow must run ${gate}`);
  }
  // The Windows worker is build-only; a sandbox or loop gate there would be a false claim.
  const windows = wf.slice(wf.indexOf('windows-ui-worker:'));
  assert.equal(windows.includes('bwrap'), false);
  assert.equal(windows.includes('verify:eval'), false);
});

test('a queued Windows job cannot block a later Linux verification dispatch', () => {
  const wf = fs.readFileSync(workflowPath, 'utf8');
  assert.equal(
    /^\s*concurrency:\s*$/m.test(wf),
    false,
    'a workflow-level concurrency group keyed on ref holds every new dispatch pending behind an offline sf-ui runner',
  );
});

test('actionlint config and runbook name the operator topology', () => {
  const config = fs.readFileSync(configPath, 'utf8');
  assert.match(config, /sf-verify/);
  assert.match(config, /sf-ui/);
  const runbook = fs.readFileSync(runbookPath, 'utf8');
  for (const phrase of ['Tailscale', 'LAN', '16 GB', 'sf-verify', 'sf-ui', 'bubblewrap']) {
    assert.ok(runbook.includes(phrase), `runbook must name ${phrase}`);
  }
  assert.match(runbook, /does not do/i);
});
