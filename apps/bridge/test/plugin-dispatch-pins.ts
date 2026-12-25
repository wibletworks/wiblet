// Explicit test only. Local immutable Git objects, no branch names, lazy fetch or external transport.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PoolClient } from 'pg';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { versionedForms } from './plugin-dispatch-build.ts';
import { fixture } from './plugin-operations-kit.ts';

const registry = '90549fb470e817084535cea76ab50e7d608199d9';
const dispatcher = 'ba6142509affc3967ea912fe6beb6a408bb40759';
const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', ...args], {
  env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, cwd: fileURLToPath(new URL('../../../', import.meta.url)),
});
const bytes = (path: string, revision = dispatcher) => git('cat-file', 'blob', revision + ':' + path);
export { bytes as pinnedBlob };
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

export function snapshot(id: 'forms' | 'resend' | 'forms-1.1.0') {
  const revision = id === 'forms-1.1.0' ? '2df1f8b989aa06e9c5345e7927cb2e8021421771' : dispatcher;
  const base = 'plugins/' + id;
  const files = new Map<string, Buffer>();
  for (const item of git('ls-tree', '-rz', revision + ':' + base).toString().split('\0').filter(Boolean)) {
    const [meta, path] = item.split('\t');
    assert.match(meta!, /^100(644|755) blob [a-f0-9]{40}$/);
    assert.ok(path && !files.has(path));
    files.set(path, bytes(base + '/' + path, revision));
  }
  return files;
}

export async function combinedPins(mode: 'historical' | 'versioned' = 'historical') {
  const forms = snapshot('forms'), provider = snapshot('resend');
  const [original, seller] = validatePlugins([forms, provider]);
  assert.equal(original!.digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
  assert.equal(seller!.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
  const folder = mkdtempSync(fileURLToPath(new URL('./.dispatch-', import.meta.url)));
  try {
    function capture(path: string, data: Buffer) {
      const file = join(folder, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data, { flag: 'wx' });
    }
    for (const [id, files] of [['forms', forms], ['resend', provider]] as const)
      for (const [name, data] of files) capture('plugins/' + id + '/' + name, data);
    for (const path of ['apps/bridge/src/notices.ts', 'apps/bridge/src/job-store.ts', 'apps/bridge/src/jobs.ts',
      'apps/bridge/src/notice-dispatch.ts', 'apps/bridge/src/clock.ts', 'apps/bridge/src/folder.ts',
      'internal/plugin/validate.mts', 'internal/plugin/declarations.mts', 'tools/email-check/fixtures.mjs',
      'internal/bridge/link.ts', 'internal/bridge/post.ts', 'internal/bridge/private.ts', 'internal/publishing/delivery.ts'])
      capture(path, bytes(path));
    for (const path of ['apps/bridge/src/provider-registry.ts', 'internal/plugin/providers.mts'])
      capture(path, bytes(path, registry));
    const load = (path: string) => import(pathToFileURL(join(folder, path)).href);
    const { setup, previous } = mode === 'historical'
      ? { setup: fixture(true, forms), previous: undefined }
      : await versionedForms(snapshot('forms-1.1.0'), forms,
          (prefix, path, revision) => capture(prefix + path, bytes(path, revision)), load);
    if (mode === 'historical')
      assert.equal(setup.scope.pin.digest, '8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755');
    const { mockProvider, submission, render } = await load('tools/email-check/fixtures.mjs');
    const { providerRegistry } = await load('apps/bridge/src/provider-registry.ts');
    const { withNotice } = await load('apps/bridge/src/notices.ts');
    const { dispatch, reserveMockIn } = await load('apps/bridge/src/notice-dispatch.ts');
    const { site, stage, database, pin } = setup.scope;
    const scope = { site, stage, name: database, epoch: 1 };
    const source = { site, stage, database, epoch: 1 };
    const actor = randomUUID();
    const consumer = { ...pin, contract: 1 };
    if (mode === 'historical') assert.deepEqual(submission('A').event.consumer, consumer);
    assert.deepEqual(mockProvider.pin, { ...seller, contract: 1 });
    const selection = () => ({ consumer, consumerManifest: hash(setup.manifest),
      provider: mockProvider.pin, providerManifest: hash(provider.get('plugin.json')!), handle: randomUUID() });
    type Selection = ReturnType<typeof selection>;
    const choices = new Map<number, Selection | null>();
    function evidence(generation: number) {
      if (mode === 'historical') return submission('A', stage, true, generation).registry;
      // Issue distinct host evidence from the actual validated declarations. No inherited consumer grant.
      const { uses } = JSON.parse(setup.manifest);
      const { provides } = JSON.parse(provider.get('plugin.json')!.toString());
      const [{ service, major, ...purpose }] = uses;
      const [{ sender, secret }] = provides;
      const active = { site, stage, installed: true, enabled: true };
      const binding = { site, stage, generation, provider: mockProvider.pin, service, major };
      return { site, stage, generation, bindings: [binding], registrations: [
        { ...active, pin: consumer, uses }, { ...active, pin: mockProvider.pin, provides },
      ], ownerGrants: [{ ...binding, ...purpose, consumer, sender, secret, right: 'notify' }] };
    }
    const api = providerRegistry(scope, {
      async owner(_db: PoolClient, input: { generation: number; choice: Selection | null }) {
        assert.deepEqual(input.choice, choices.get(input.generation));
        return actor;
      },
      async review(_db: PoolClient, _scope: unknown, generation: number) {
        const choice = choices.get(generation);
        return choice ? { scope, choice, registry: evidence(generation), available: true } : undefined;
      },
    });
    const wrap = api.noticeAdmission((store: unknown, context: object) =>
      withNotice(store, { ...context, reserve: reserveMockIn }), (selected: unknown) => render(selected, 'desk@example.invalid'));
    return { setup, previous, scope, source, actor, choices, selection, evidence, provider, mockProvider, api, dispatch, wrap,
      jobs: bytes('apps/bridge/recovery/jobs.sql').toString(), notices: bytes('apps/bridge/recovery/notices.sql').toString(),
      tickets: bytes('apps/bridge/recovery/dispatch.sql').toString(), policies: bytes('apps/bridge/src/provider-registry.sql', registry).toString() };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
