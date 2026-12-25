// Explicit test only. Local immutable Git objects, no branch names, lazy fetch or external transport.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PoolClient } from 'pg';
import { validatePlugins } from '../../../internal/plugin/validate.mts';
import { fixture } from './plugin-operations-kit.ts';

const registry = '90549fb470e817084535cea76ab50e7d608199d9';
const dispatcher = 'ba6142509affc3967ea912fe6beb6a408bb40759';
const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', ...args], {
  env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, cwd: fileURLToPath(new URL('../../../', import.meta.url)),
});
const bytes = (path: string, revision = dispatcher) => git('cat-file', 'blob', revision + ':' + path);
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

function snapshot(id: 'forms' | 'resend') {
  const base = 'plugins/' + id;
  const files = new Map<string, Buffer>();
  for (const item of git('ls-tree', '-rz', dispatcher + ':' + base).toString().split('\0').filter(Boolean)) {
    const [meta, path] = item.split('\t');
    assert.match(meta!, /^100(644|755) blob [a-f0-9]{40}$/);
    assert.ok(path && !files.has(path));
    files.set(path, bytes(base + '/' + path));
  }
  return files;
}

export async function combinedPins() {
  const forms = snapshot('forms'), provider = snapshot('resend');
  const [original, seller] = validatePlugins([forms, provider]);
  assert.equal(original!.digest, 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd');
  assert.equal(seller!.digest, 'b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8');
  const setup = fixture(true, forms);
  assert.equal(setup.scope.pin.digest, '8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755');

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
    const { mockProvider, submission, render } = await load('tools/email-check/fixtures.mjs');
    const { providerRegistry } = await load('apps/bridge/src/provider-registry.ts');
    const { withNotice } = await load('apps/bridge/src/notices.ts');
    const { dispatch, reserveMockIn } = await load('apps/bridge/src/notice-dispatch.ts');
    const { site, stage, database, pin } = setup.scope;
    const scope = { site, stage, name: database, epoch: 1 };
    const source = { site, stage, database, epoch: 1 };
    const actor = randomUUID();
    const consumer = { ...pin, contract: 1 };
    assert.deepEqual(submission('A').event.consumer, consumer);
    assert.deepEqual(mockProvider.pin, { ...seller, contract: 1 });
    const selection = () => ({ consumer, consumerManifest: hash(setup.manifest),
      provider: mockProvider.pin, providerManifest: hash(provider.get('plugin.json')!), handle: randomUUID() });
    type Selection = ReturnType<typeof selection>;
    const choices = new Map<number, Selection | null>();
    const evidence = (generation: number) => submission('A', stage, true, generation).registry;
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
    return { setup, scope, source, actor, choices, selection, evidence, provider, mockProvider, api, dispatch, wrap,
      jobs: bytes('apps/bridge/recovery/jobs.sql').toString(), notices: bytes('apps/bridge/recovery/notices.sql').toString(),
      tickets: bytes('apps/bridge/recovery/dispatch.sql').toString(), policies: bytes('apps/bridge/src/provider-registry.sql', registry).toString() };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
