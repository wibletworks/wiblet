import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { plan, links } from './ci-focus.mjs';

test('ordinary changes accumulate coverage', () => {
  const docs = ['docs/user-guide.md'];
  assert.deepEqual(plan(docs), { admin: false, worth: false, full: false });
  assert.deepEqual(plan([...docs, 'apps/admin/src/dates.ts', 'apps/server/src/worth.ts']),
    { admin: true, worth: true, full: false });
  assert.equal(plan(['apps/admin/connected/tour/steps.ts']).admin, true);
});

test('mixed, sensitive, unknown and odd paths require the matrix', () => {
  for (const path of ['apps/server/src/sessions.ts', 'apps/server/src/mcp/dispatch.ts',
    'apps/admin/connected/agents.tsx', 'apps/admin/connected/people-access.ts',
    'apps/server/src/people.sql', 'internal/persistence/new.ts', 'apps/bridge/src/job-store.ts',
    'internal/bridge/link.ts', 'tools/bridge-migration/check.mts', 'pnpm-lock.yaml',
    '.github/workflows/checks.yml', 'tools/ci-focus.mjs', 'x\ndocs/README.md',
    'apps/admin/src/ui/new.tsx', 'misc/new']) {
    assert.equal(plan(['docs/a.md', path]).full, true, path);
  }
  assert.throws(() => plan([]));
});

test('check ordinary relative file links, ignoring fragments, code and web URLs', () => {
  assert.deepEqual(links('docs/a.md', '[go](../README.md#start) [web](https://example.org) `[no](x)`'), ['README.md']);
});

test('matrix success is mandatory only when requested', () => {
  const command = readFileSync('.github/workflows/merge.yml', 'utf8').trim().split('\n').at(-1);
  assert.match(command, /test "\$FOCUS"/);
  const accept = (FOCUS, SCOPE, MATRIX) =>
    spawnSync('bash', ['-ec', command], { env: { FOCUS, SCOPE, MATRIX } }).status === 0;
  for (const scope of ['focused', 'full', '', undefined])
    for (const result of ['success', 'failure', 'skipped', 'cancelled', ''])
      assert.equal(accept('success', scope, result),
        scope === 'focused' && result === 'skipped' || scope === 'full' && result === 'success');
  for (const result of ['failure', 'skipped', 'cancelled', ''])
    assert.equal(accept(result, 'focused', 'skipped'), false);
});

test('release requires the five named results even after cancellation or substitution', () => {
  const workflow = readFileSync('.github/workflows/checks.yml', 'utf8');
  const command = workflow.split('\n').find(line => line.trimStart().startsWith('jq -e '));
  assert.ok(command);
  const accepts = results => spawnSync('bash', ['-ec', command], {
    env: { PATH: process.env.PATH, RESULTS: JSON.stringify(results) },
  }).status === 0;
  const passing = Object.fromEntries(['combined', 'container', 'early', 'late', 'suites']
    .map(key => [key, { result: 'success' }]));
  assert.ok(accepts(passing));
  const { container, ...partial } = passing;
  assert.ok(!accepts(partial));
  assert.ok(!accepts({ ...partial, replacement: container }));
  for (const result of ['failure', 'skipped', 'cancelled', undefined])
    assert.ok(!accepts({ ...partial, container: { result } }));
});

test('workbench session admission requires full verification even alongside UI changes', () => {
  assert.equal(plan(['apps/admin/src/dates.ts', 'apps/admin/connected/workbench.tsx']).full, true);
});

test('plugin guides contribute to package identity even when only Markdown changes', () => {
  assert.equal(plan(['plugins/forms/guides/use.md', 'docs/user-guide.md']).full, true);
  assert.equal(plan(['plugins/other/README.md']).full, true);
  assert.equal(plan(['docs/plugins/resend.md']).full, false);
});
