import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installedOff, installOff, lookPlugin } from './store.mts';

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(join(tmpdir(), 'wiblet-off-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), store = join(root, 'store');
  for (const path of [store, source, join(source, 'site'), join(source, 'guides')]) await fs.mkdir(path, { mode: 0o700 });
  const guide = await fs.readFile(new URL('../../docs/architecture/02a-plugin-system.md', import.meta.url), 'utf8');
  const data = JSON.parse(guide.split('```json\n')[1]!.split('```')[0]!);
  const manifest = join(source, 'plugin.json');
  await fs.writeFile(manifest, JSON.stringify(data));
  for (const name of data.guides) await fs.writeFile(join(source, name), '# Example');
  await fs.writeFile(join(source, 'site/test.js'), 'throw Error("must not execute")');
  const pin = await lookPlugin(source);
  return { root, source, store, manifest, data, pin, saved: join(store, 'off-' + pin.digest) };
}

test('look is read-only, install once, recheck after reopening, never follow later source edits', async t => {
  const { source, store, saved, pin, manifest, data } = await fixture(t);
  assert.deepEqual(await installedOff(store), []);
  const off = { ...pin, state: 'off' };
  assert.deepEqual(await installOff(store, source, pin.digest), off);
  const file = join(saved, 'plugin.json'), stat = await fs.stat(file);
  assert.equal(stat.mode & 0o777, 0o400);
  assert.deepEqual(await installOff(store, source, pin.digest), off);
  assert.equal((await fs.stat(file)).ino, stat.ino);
  await fs.writeFile(manifest, JSON.stringify({ ...data, name: 'Edited' }));
  await assert.rejects(installOff(store, source, pin.digest), /changed since review/);
  await assert.rejects(installOff(store, source, (await lookPlugin(source)).digest), /Different bytes/);
  await fs.writeFile(manifest, JSON.stringify({ ...data, version: '2.0.0', publisher: 'other' }));
  await assert.rejects(installOff(store, source, (await lookPlugin(source)).digest), /publisher conflict/);
  assert.deepEqual(await installedOff(store), [off]);
  await fs.writeFile(manifest, JSON.stringify({ ...data, version: '2.0.0' }));
  await installOff(store, source, (await lookPlugin(source)).digest);
  assert.equal((await installedOff(store)).length, 2);
});

test('reject malformed, linked, excessive and overlapping sources before publication', async t => {
  const { source, store, pin, manifest, data, root } = await fixture(t);
  await assert.rejects(installOff(store, source, '../escape'), /reviewed/);
  await assert.rejects(installOff(source, source, pin.digest), /separate/);
  const link = join(root, 'link');
  await fs.symlink(source, link);
  await assert.rejects(lookPlugin(link), /private/);
  const item = join(source, 'more');
  await fs.symlink(store, item);
  await assert.rejects(lookPlugin(source), /links/);
  await fs.unlink(item);
  await fs.link(manifest, item);
  await assert.rejects(lookPlugin(source), /links/);
  await fs.unlink(item);
  await fs.writeFile(item, Buffer.alloc(1048577));
  await assert.rejects(lookPlugin(source), /size limit/);
  await fs.unlink(item);
  await fs.writeFile(manifest, JSON.stringify({ ...data, guides: ['../bad.md', 'guides/build.md'] }));
  await assert.rejects(lookPlugin(source), /guides/);
  data.operations.delete.by = 'visitor';
  await fs.writeFile(manifest, JSON.stringify(data));
  await assert.rejects(installOff(store, source, pin.digest), /delete.by/);
  assert.deepEqual(await fs.readdir(store), []);
});

test('losing installer cannot clear another lock or replace its version', async t => {
  const { source, store, pin, root, data, saved } = await fixture(t);
  const second = join(root, 'second');
  await fs.cp(source, second, { recursive: true });
  await fs.writeFile(join(second, 'plugin.json'), JSON.stringify({ ...data, name: 'Other' }));
  const other = await lookPlugin(second);
  const results = await Promise.allSettled([installOff(store, source, pin.digest), installOff(store, second, other.digest)]);
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
  const [winner] = await installedOff(store);
  assert.equal(winner!.digest, results[0]!.status === 'fulfilled' ? pin.digest : other.digest);
  await assert.rejects(winner!.digest === pin.digest ? installOff(store, second, other.digest) : installOff(store, source, pin.digest), /Different bytes/);
  const work = join(store, '.installing');
  await fs.mkdir(work);
  await fs.writeFile(join(work, 'partial'), 'untouched');
  await assert.rejects(installOff(store, source, pin.digest), { code: 'EEXIST' });
  await assert.rejects(installedOff(store), /interrupted/);
  assert.equal(await fs.readFile(join(work, 'partial'), 'utf8'), 'untouched');
  assert.equal((await fs.stat(winner!.digest === pin.digest ? saved : join(store, 'off-' + other.digest))).isDirectory(), true);
});

test('refuse damage on list and retry, even with read-only permissions restored', async t => {
  const { source, store, pin, saved } = await fixture(t);
  await installOff(store, source, pin.digest);
  const file = join(saved, 'site/test.js');
  await fs.chmod(file, 0o600);
  await assert.rejects(installedOff(store), /mode/);
  await fs.writeFile(file, 'changed');
  await fs.chmod(file, 0o400);
  await assert.rejects(installedOff(store), /digest mismatch/);
  await assert.rejects(installOff(store, source, pin.digest), /digest mismatch/);
  assert.equal(await fs.readFile(file, 'utf8'), 'changed');
  await fs.unlink(file);
  await fs.symlink(join(source, 'site/test.js'), file);
  await assert.rejects(installedOff(store), /links/);
});

test('retain exact consumer and provider bytes off without stripping capabilities or loading code', async t => {
  const { source, store, data, manifest, saved, pin } = await fixture(t);
  await installOff(store, source, pin.digest);
  const guide = await fs.readFile(new URL('../../docs/plugins/declarations.md', import.meta.url), 'utf8');
  const [mail, provider] = guide.split('```json\n').slice(1).map(block => JSON.parse(block.split('```')[0]!));
  const consumer = { ...data, ...mail, version: '1.1.0' };
  const profile = join(source, 'provider.json');
  for (const declaration of [consumer, provider]) {
    if (declaration === provider) {
      await fs.writeFile(profile, 'synthetic restrictions');
      await fs.writeFile(join(source, 'adapter.ts'), 'throw Error("must never load")');
    }
    const text = JSON.stringify(declaration, null, 2);
    await fs.writeFile(manifest, text);
    const reviewed = await lookPlugin(source);
    const record = await installOff(store, source, reviewed.digest);
    assert.deepEqual(record, { ...reviewed, state: 'off' });
    const copy = join(store, 'off-' + reviewed.digest);
    assert.equal(await fs.readFile(join(copy, 'plugin.json'), 'utf8'), text);
    if (declaration === provider) {
      assert.equal(await fs.readFile(join(copy, 'provider.json'), 'utf8'), 'synthetic restrictions');
      await fs.writeFile(profile, 'different restrictions');
      await assert.rejects(installOff(store, source, reviewed.digest), /changed since review/);
      await assert.rejects(installOff(store, source, (await lookPlugin(source)).digest), /Different bytes/);
    }
  }
  assert.equal((await installedOff(store)).length, 3);
  assert.equal(await fs.readFile(join(saved, 'plugin.json'), 'utf8'), JSON.stringify(data));
});

test('deny executable fields, extra authority, malformed dependencies and incomplete envelopes', async t => {
  const { source, store, data, manifest, pin } = await fixture(t);
  const guide = await fs.readFile(new URL('../../docs/plugins/declarations.md', import.meta.url), 'utf8');
  const provider = JSON.parse(guide.split('```json\n')[2]!.split('```')[0]!);
  for (const invalid of [
    { ...provider, code: 'adapter.ts' }, { ...provider, extra: true },
    { ...provider, provides: [{ ...provider.provides[0], active: true }] },
    { ...provider, secrets: { key: { ...provider.secrets.key, value: 'fake' } } },
    { ...provider, addresses: { send: { ...provider.addresses.send, redirect: true } } },
    { ...provider, site: 'site/' }, { ...provider, operations: data.operations },
    { ...provider, guides: ['guides/use.md', 'missing.md'] },
    { ...data, needs: [{ id: 'other', publisher: 'example', version: '1.0.0' }] },
  ]) {
    await fs.writeFile(manifest, JSON.stringify(invalid));
    await assert.rejects(installOff(store, source, pin.digest), /Invalid plugin declaration/);
  }
  assert.deepEqual(await fs.readdir(store), []);
});

test('a pre-existing digest path cannot be overwritten, including an empty directory or symlink', async t => {
  const { source, store, pin, saved } = await fixture(t);
  await fs.mkdir(saved, { mode: 0o700 });
  await assert.rejects(installOff(store, source, pin.digest), /empty directory/);
  assert.deepEqual(await fs.readdir(saved), []);
  await fs.rmdir(saved);
  await fs.symlink(source, saved);
  await assert.rejects(installOff(store, source, pin.digest), /private/);
  assert.equal(await fs.readlink(saved), source);
  await fs.unlink(saved);
  await fs.chmod(store, 0o755);
  await assert.rejects(installOff(store, source, pin.digest), /private/);
  assert.deepEqual(await fs.readdir(store), []);
});
