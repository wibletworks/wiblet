import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareInstalled, privateListener } from '../src/installed-management.ts';

const contained = Object.freeze({ contained: true, port: 4320, publicPort: 5123, listen: '0.0.0.0' });

test('ordinary local and Compose launch keep their listener and published origin', () => {
  const local = { contained: false, port: 5123 };
  assert.equal(privateListener(local), local);
  assert.equal(privateListener(local, '1'), local);
  assert.equal(privateListener(contained), contained);
});

test('a supervised installation binds ephemeral loopback and inherits no published port', () => {
  const listener = privateListener(contained, '1');
  assert.deepEqual(listener, { contained: true, port: 0, listen: '127.0.0.1' });
  assert.equal('publicPort' in listener, false);
  for (const value of ['', '0', '01', 'true', '1 ']) {
    assert.throws(() => prepareInstalled(contained, value), /Expected WIBLET_PRIVATE_LOOPBACK=1/);
  }
});

test('only the contained listener with a published port accepts a wildcard address', () => {
  assert.equal(typeof prepareInstalled(contained), 'function');
  assert.equal(typeof prepareInstalled({ port: 4320 }), 'function');
  for (const listener of [{ ...contained, contained: false }, { ...contained, publicPort: 0 },
    { ...contained, publicPort: 65536 }, { ...contained, listen: '::' }]) {
    assert.throws(() => prepareInstalled(listener), /Expected local management/);
  }
});

test('installation settings cannot change the listener or inject another registry', () => {
  const start = prepareInstalled(contained, '1');
  const database = { database: 'example', port: 5432, identityPassword: '', draftsPassword: '' };
  // Reading the secret while spreading settings would reach the server boundary.
  for (const extra of [{ listen: '0.0.0.0' }, { port: 4320 }, { publicPort: 5123 },
    { contained: false }, { site: 'example' }, { forms: {} }, { manual: {} },
    { database: { ...database, adminPassword: '' } }]) {
    const settings = { database, ...extra, get secret(): string { throw Error('Unexpected launch'); } };
    assert.throws(() => start(settings as Parameters<typeof start>[0]), /Expected installed management settings/);
  }
});

test('the CLI checks supervised mode before opening an installation and never creates missing private state', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'wb-management-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../src/wiblet.ts', import.meta.url));
  for (const value of ['invalid', '1']) {
    const result = spawnSync(process.execPath, [cli, 'start'], { encoding: 'utf8', timeout: 15000,
      env: { HOME: dir, TMPDIR: dir, WIBLET_PRIVATE: dir, WIBLET_PRIVATE_LOOPBACK: value } });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, value === '1' ? /private files are missing/ : /Expected WIBLET_PRIVATE_LOOPBACK=1/);
    assert.deepEqual(await readdir(dir), []);
  }
});
