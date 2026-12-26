import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previewBinding } from './provider-preview.mts';
import { decide, notice } from './providers.mts';
import { installOff, installedOff, lookPlugin } from './store.mts';

type Host = Parameters<typeof previewBinding>[0];
const site = 'example';
const principal = { actor: 'assistant', creator: 'owner', right: 'email.transactional.review' } as const;
const off = { status: 'off' }, unavailable = { status: 'unavailable' };

test('review pinned Test packages without activating either role or booking an alert', async t => {
  const root = await fs.mkdtemp(join(tmpdir(), 'wiblet-provider-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = join(root, 'store');
  await fs.mkdir(store, { mode: 0o700 });
  async function install(folder: string) {
    const pin = await lookPlugin(folder);
    await installOff(store, folder, pin.digest);
    const files = new Map<string, Buffer>();
    for (const path of await fs.readdir(folder, { recursive: true })) {
      const file = join(folder, path);
      if ((await fs.lstat(file)).isFile()) files.set(path, await fs.readFile(file));
    }
    return { pin: { ...pin, contract: 1 as const }, files };
  }

  // Match the email admission rehearsal. The original package has no declared use.
  const folder = join(root, 'forms');
  await fs.cp(join(import.meta.dirname, '../../plugins/forms'), folder, { recursive: true });
  await fs.chmod(folder, 0o700);
  const original = await install(folder);
  const manifest = JSON.parse(original.files.get('plugin.json')!.toString());
  assert.equal(manifest.uses, undefined);
  const { uses: service, major, ...purpose } = notice;
  await fs.writeFile(join(folder, 'plugin.json'), JSON.stringify({ ...manifest, version: '1.1.0',
    settings: { office: { type: 'email', required: true } }, uses: [{ service, major, ...purpose }] }));
  const consumer = await install(folder);
  async function recorder(id: string) {
    const path = join(root, id);
    await fs.mkdir(path, { mode: 0o700 });
    await fs.mkdir(join(path, 'guides'));
    await fs.writeFile(join(path, 'guides/use.md'), 'No delivery.');
    await fs.writeFile(join(path, 'guides/build.md'), 'No executable code.');
    await fs.writeFile(join(path, 'plugin.json'), JSON.stringify({
      publisher: 'example', id, contract: 1, version: '1.0.0', name: 'Recorder', says: 'Synthetic only.',
      needs: [], guides: ['guides/use.md', 'guides/build.md'], settings: { sender: { type: 'email', required: true } },
      provides: [{ service, major, sender: 'sender', secret: 'credential' }],
      secrets: { credential: { purpose: 'Never set.', use: 'bearer', required: true, address: 'sink' } },
      addresses: { sink: { method: 'POST', url: 'https://recorder.invalid/unused' } },
    }));
    return install(path);
  }
  const one = await recorder('first'), two = await recorder('second');
  const before = await installedOff(store);
  const scope = { installation: 'local', site, stage: 'test', database: 'test-db', epoch: 3, generation: 5 } as const;
  const choice = { ...scope, actor: principal.actor, creator: principal.creator, service, major,
    consumer: consumer.pin, provider: one.pin };
  const host: Host = { scope, store, hold: () => ({ scope, ...principal, current: () => true }),
    snapshots: () => [consumer.files, one.files] };
  await t.test('default off, no implicit selection or ambiguous winners', async () => {
    assert.deepEqual(await previewBinding(host), off);
    assert.deepEqual(await previewBinding(host, [choice, choice]), unavailable);
  });
  await t.test('both explicit selections match the same consumer and neither can notify', async () => {
    for (const provider of [one, two]) {
      const candidate = { ...choice, provider: provider.pin };
      const result = await previewBinding({ ...host, snapshots: () => [consumer.files, provider.files] }, [candidate]);
      assert.equal(result.status, 'matched');
      assert.deepEqual(result.registry.bindings[0]?.provider, provider.pin);
      assert.ok(result.registry.registrations.every(item => !item.enabled));
      assert.deepEqual(result.registry.ownerGrants, []);
      assert.doesNotMatch(JSON.stringify(result), /recorder\.invalid|Never set|Bearer|assistant/);
      const event = { site, stage: 'test', consumer: consumer.pin, event: 'entry',
        job: '12345678-1111-4444-8888-123456789abc' };
      assert.equal(decide(result.registry, event, true, notice, 'new').enqueue, false);
    }
  });
  await t.test('Development can select a different provider without inheriting Test approval', async () => {
    const dev = { ...scope, stage: 'dev' as const, database: 'dev-db', generation: 1 };
    const target = join(root, 'dev-store');
    await fs.mkdir(target, { mode: 0o700 });
    await installOff(target, folder, consumer.pin.digest);
    const candidate = { ...choice, ...dev, provider: two.pin };
    const devHost: Host = { scope: dev, store: target, snapshots: () => [consumer.files, two.files],
      hold: () => ({ scope: dev, ...principal, current: () => true }) };
    assert.deepEqual(await previewBinding(devHost, [candidate]), unavailable);
    await installOff(target, join(root, 'second'), two.pin.digest);
    assert.deepEqual(await previewBinding(devHost, [choice]), unavailable);
    assert.deepEqual(await previewBinding(devHost), off);
    const result = await previewBinding(devHost, [candidate]);
    assert.equal(result.status, 'matched');
    assert.equal(result.registry.stage, 'dev');
    assert.equal(result.registry.bindings[0]?.provider.id, 'second');
  });
  await t.test('stale scope, role, generation or package cannot borrow another binding', async () => {
    for (const patch of [{ site: 'other' }, { stage: 'production' as const }, { installation: 'other' },
      { database: 'dev-db' }, { epoch: 2 }, { generation: 4 }, { provider: two.pin }]) {
      assert.deepEqual(await previewBinding(host, [{ ...choice, ...patch }]), unavailable);
    }
    assert.deepEqual(await previewBinding({ ...host, snapshots: () => [original.files, one.files] },
      [{ ...choice, consumer: original.pin }]), unavailable);
    const changed = new Map(one.files).set('guides/use.md', Buffer.from('Changed'));
    assert.deepEqual(await previewBinding({ ...host, snapshots: () => [consumer.files, changed] }, [choice]), unavailable);
    assert.deepEqual(await previewBinding({ ...host, store: join(root, 'absent') }, [choice]), unavailable);
  });
  await t.test('a scoped agent needs its own current right and the same human creator throughout', async () => {
    for (const change of [{ actor: 'other' }, { creator: 'other' }, { right: 'read' }, { scope: { ...scope, stage: 'dev' } }]) {
      const hold = () => ({ scope, ...principal, ...change, current: () => true });
      assert.deepEqual(await previewBinding({ ...host, hold: hold as Host['hold'] }, [choice]), unavailable);
    }
    assert.deepEqual(await previewBinding({ ...host, hold: () => undefined }, [choice]), unavailable);
    let live = true, reads = 0;
    const pending = previewBinding({ ...host, hold: () => ({ scope, ...principal, current: () => live }),
      snapshots: () => { reads++; return [consumer.files, one.files]; } }, [choice]);
    live = false;
    assert.deepEqual(await pending, unavailable);
    assert.equal(reads, 0);
    let current = true;
    assert.deepEqual(await previewBinding({ ...host, hold: () => ({ scope, ...principal, current: () => current }),
      snapshots: () => { current = false; return [consumer.files, one.files]; } }, [choice]), unavailable);
  });
  assert.deepEqual(await installedOff(store), before);
});
