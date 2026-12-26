// SDK-owner review only. Never patch a checkout or import executable package files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { declaration } from './reference.mts';

const runtime = '6ffd91d0319b934b8a3239f741bdb04ec55b7e47';
const blobs = {
  'internal/plugin/validate.mts': '9cb112ed659046c2c9240f50624004e996a6631f',
  'internal/plugin/declarations.mts': '3056d927b1a967973a1faba10eda2aa08a586cea',
  'tools/plugin-sdk/index.d.mts': '3af2ab329d31a67dc6950990eeda7337e940bcd4',
  'tools/plugin-sdk/plan.mjs': 'ea8e1e5e26be3decf98088a2cad0ed3b6b1124d6',
  'docs/plugins/declarations.md': '7d3d108d6e41a345ecfcf5864d40068715526dc6',
};
function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'analytics-sdk-'));
  t.after(() => rmSync(root, { recursive: true }));
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  for (const [path, hash] of Object.entries(blobs)) {
    const data = execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', 'cat-file', 'blob', runtime + ':' + path], { cwd });
    assert.equal(createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex'), hash);
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data, { flag: 'wx' });
  }
  return root;
}
const files = data => new Map([['plugin.json', Buffer.from(JSON.stringify(data))],
  ['guides/use.md', Buffer.from('Use synthetic data only.')], ['guides/build.md', Buffer.from('Leave off.')]]);
const { id, publisher, version, provides } = declaration;
const manifest = { id, publisher, version, provides, name: 'Analytics', says: 'Local review only',
  guides: ['guides/use.md', 'guides/build.md'], needs: [], contract: 1 };

test('isolated SDK proposal preserves historical pins and describes only unregistered offers', async t => {
  const root = workspace(t);
  const load = path => import(pathToFileURL(join(root, path)).href);
  const original = await load('internal/plugin/validate.mts');
  const guide = readFileSync(join(root, 'docs/plugins/declarations.md'), 'utf8');
  const mail = files(JSON.parse(guide.split('```json\n')[2].split('```')[0]));
  const history = original.validatePlugins([mail]);
  assert.throws(() => original.validatePlugins([files(manifest)]), /at provides/);

  const patch = readFileSync(new URL('../../tools/analytics-fixture/analytics-provider.patch', import.meta.url));
  execFileSync('git', ['apply', '--no-index', '--whitespace=error', '-'], { cwd: root, input: patch });
  const sdk = 'tools/plugin-sdk/';
  const flags = ['--strict', '--noUncheckedIndexedAccess', '--target', 'es2022', '--module', 'nodenext'];
  execFileSync('tsc', [...flags, '--noCheck', '--rewriteRelativeImportExtensions', '--outDir', sdk,
    'internal/plugin/validate.mts'], { cwd: root, stdio: 'inherit' });
  writeFileSync(join(root, sdk, 'types.mts'), `
    import type { ProjectPlan, Pin } from './index.mjs';
    type Offer = ProjectPlan['expected']['services'][number];
    declare const pin: Pin;
    const offer: Offer = { role:'provider', service:'analytics.events', major:1, pin, status:'off' };
    // @ts-expect-error This profile cannot request analytics.
    const consumer: Offer = { ...offer, role:'consumer' };
    // @ts-expect-error Discovery cannot enable collection.
    const active: Offer = { ...offer, status:'enabled' };
  `);
  execFileSync('tsc', [...flags, '--noEmit', 'internal/plugin/declarations.mts', sdk + 'types.mts'], { cwd: root, stdio: 'inherit' });
  const { planProject, checkRegistration } = await load(sdk + 'plan.mjs');
  const packages = [files(manifest), files({ ...manifest, publisher: 'example', id: 'counts' }), mail];
  const { lock, expected, prepare } = planProject(packages, history);
  assert.deepEqual(expected.operations, []);
  assert.deepEqual(expected.services.map(s => [s.pin.id, s.service, s.role, s.status]), [
    ['counts', 'analytics.events', 'provider', 'off'], [id, 'analytics.events', 'provider', 'off'],
    ['resend', 'email.transactional', 'provider', 'off'],
  ]);
  assert.deepEqual(prepare.find(p => p.pin.id === 'resend').pin, history[0]);
  assert.ok(prepare.every(p => p.state === 'off'));
  assert.deepEqual(checkRegistration(packages, history, lock, expected),
    { format: 1, compatible: true, registered: false });
  assert.throws(() => checkRegistration(packages, history, lock, { ...expected, services: expected.services.slice(1) }));
  const previous = prepare.map(p => p.pin);
  const changed = files(manifest);
  changed.set('guides/use.md', Buffer.from('Changed guide'));
  assert.throws(() => planProject([changed], previous), /different bytes/);
  assert.throws(() => planProject([files({ ...manifest, publisher: 'other' })], previous), /publisher conflict/);
  for (const field of ['settings', 'secrets', 'addresses', 'site', 'operations', 'tables', 'rights', 'uses',
    'active', 'stage', 'consent', 'actor', 'sponsor', 'tools']) {
    assert.throws(() => planProject([files({ ...manifest, [field]: {} })]), /Invalid plugin declaration/);
  }
  for (const offers of [[], [...provides, ...provides], [{ ...provides[0], major: 2 }],
    [{ ...provides[0], endpoint: 'local' }], [{ ...provides[0], service: 'analytics.identity' }]]) {
    assert.throws(() => planProject([files({ ...manifest, provides: offers })]), /at provides/);
  }
  assert.throws(() => planProject([files({ ...manifest, needs: [{ id, publisher, version }] })]), /at provides/);
});
