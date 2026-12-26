import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { memory, scratch } from './fixtures.mjs';
import { keychain, secretService, systemStore, vault } from './vault.mjs';

const value = (key, bearer = 'synthetic') => ({ key, bearer, until: Date.now() + 200_000 });

function contract(store, folder) {
  const v = vault(store, folder), key = JSON.stringify(['check', crypto.randomUUID()]);
  assert.equal(v.read(key), null);
  assert.equal(v.compareAndSwap(key, 'missing', value(key)), false);
  const first = value(key, 'a'.repeat(1500));
  assert.equal(v.compareAndSwap(key, null, { ...first, extra: 'dropped' }), true);
  const saved = v.read(key);
  assert.deepEqual(saved.value, first);
  assert.equal(v.compareAndSwap(key, null, value(key)), false);
  assert.equal(v.read(JSON.stringify(['check', 'another'])), null);
  assert.equal(v.compareAndSwap(key, saved.revision, value(key, 'second')), true);
  assert.equal(v.compareAndSwap(key, saved.revision, null), false);
  assert.equal(v.read(key).value.bearer, 'second');
  assert.equal(v.compareAndSwap(key, v.read(key).revision, null), true);
  assert.equal(v.read(key), null);
}

test('the contract, on a stand-in store', t => {
  const folder = join(scratch(t), 'own'), store = memory();
  contract(store, folder);
  assert.equal(lstatSync(folder).mode & 0o777, 0o700);
  assert.doesNotMatch(readFileSync(join(folder, 'lock'), 'latin1'), /synthetic|aaaa/);
  const v = vault(store, folder);
  for (const bad of [{ key: 'b' }, { bearer: '' }, { until: Date.now() - 1 }, { until: Date.now() + 400_000 }])
    assert.throws(() => v.compareAndSwap('a', null, { ...value('a'), ...bad }));
  const note = { key: 'a', claim: 'one', until: Date.now() + 60_000 };
  for (const bad of [{ ...value('a'), refresh: '' }, { ...value('a'), refresh: 1 }, { ...note, bearer: 'x' }, { ...note, refresh: 'x' }, { ...note, claim: '' }])
    assert.throws(() => v.compareAndSwap('a', null, bad));
  assert.equal(store.items.size, 0);
  assert.equal(v.compareAndSwap('a', null, { ...value('a'), refresh: 'synthetic-refresh' }), true);
  assert.equal(v.read('a').value.refresh, 'synthetic-refresh');
  assert.equal(v.compareAndSwap('a', v.read('a').revision, note), true);
  assert.deepEqual(v.read('a').value, note);
  assert.equal(v.compareAndSwap('a', v.read('a').revision, null), true);
  v.compareAndSwap('a', null, value('a'));
  const [[account, text]] = store.items;
  assert.match(account, /^[0-9a-f]{64}$/);
  store.items.set(account, Buffer.from(JSON.stringify({ revision: 'x', value: value('b') })).toString('base64'));
  assert.throws(() => v.read('a'));
  store.items.set(account, 'damaged');
  assert.throws(() => v.read('a'));
  store.items.set(account, text);
  const silent = vault({ ...memory(), set() {} }, folder);
  assert.throws(() => silent.compareAndSwap('a', null, value('a')));
  assert.throws(() => vault({ get() { throw Error('locked'); } }, folder).read('a'));
});

test('an unsafe folder is refused', t => {
  const root = scratch(t), open = join(root, 'open'), link = join(root, 'link');
  mkdirSync(open);
  chmodSync(open, 0o755);
  symlinkSync(open, link);
  for (const folder of [open, link]) assert.throws(() => vault(memory(), folder).compareAndSwap('a', null, value('a')));
  assert.throws(() => systemStore('win32'));
});

test('a missing or failing helper never looks like an empty store', () => {
  for (const make of [keychain, secretService]) {
    assert.throws(() => make({ file: '/nonexistent/helper' }).get('a'));
    assert.throws(() => make({ file: '/bin/ls' }).get('a'));
  }
  assert.throws(() => keychain({ file: '/bin/cat' }).set('a', 'x'.repeat(4096)));
  assert.throws(() => keychain({ keychain: '/tmp/a b' }));
});

// On its own message bus, because nothing without a screen can unlock a keyring again.
test('a locked Linux keyring stops the command', { skip: process.env.WIBLET_CONNECT_STORE !== 'secret-service' && 'needs the Secret Service' }, t => {
  const folder = scratch(t);
  const step = body => `'${process.execPath}' --input-type=module -e '
    import assert from "node:assert/strict";
    import { secretService, vault } from "${import.meta.dirname}/vault.mjs";
    const v = vault(secretService(), "${folder}/own"); ${body}'`;
  const script = `set -e
    printf 'synthetic\\n' | gnome-keyring-daemon --unlock --components=secrets > /dev/null
    ${step('assert.equal(v.compareAndSwap("a", null, { key: "a", bearer: "synthetic", until: Date.now() + 200000 }), true);')}
    dbus-send --session --print-reply --dest=org.freedesktop.secrets /org/freedesktop/secrets \\
      org.freedesktop.Secret.Service.Lock array:objpath:/org/freedesktop/secrets/aliases/default > /dev/null
    ${step('assert.throws(() => v.read("a")); assert.equal(v.read("b"), null); console.log("refused");')}`;
  const { DISPLAY, WAYLAND_DISPLAY, ...env } = process.env;
  const out = execFileSync('dbus-run-session', ['--', 'bash', '-c', script],
    { env: { ...env, XDG_RUNTIME_DIR: folder, XDG_DATA_HOME: folder }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 50_000 });
  assert.match(out, /refused/);
});

// The real stores. WIBLET_CONNECT_STORE says which this computer must have, so CI can't pass by skipping.
const real = process.env.WIBLET_CONNECT_STORE;
test('the real credential store', { skip: !real && 'set WIBLET_CONNECT_STORE' }, async t => {
  let options = {};
  const security = (...args) => execFileSync('/usr/bin/security', args, { stdio: 'pipe' });
  // These run in order. The keychain has to go before the folder it is in.
  t.after(() => { if (options.keychain) security('delete-keychain', options.keychain); });
  const folder = scratch(t);
  if (real === 'keychain') {
    const path = join(folder, 'check.keychain-db');
    security('create-keychain', '-p', 'synthetic', path);
    options = { keychain: path };
    security('unlock-keychain', '-p', 'synthetic', path);
  } else assert.equal(real, 'secret-service');
  const make = real === 'keychain' ? keychain : secretService;
  contract(make(options), join(folder, 'own'));

  // Eight processes ask for the same empty place. Exactly one may have it.
  const code = `import { ${make.name}, vault } from ${JSON.stringify(import.meta.dirname + '/vault.mjs')};
    const key = ${JSON.stringify('race-' + crypto.randomUUID())}, v = vault(${make.name}(${JSON.stringify(options)}), ${JSON.stringify(join(folder, 'own'))});
    if (process.argv[1] === 'end') v.compareAndSwap(key, v.read(key).revision, null);
    else console.log(v.compareAndSwap(key, null, { key, bearer: 'synthetic', until: Date.now() + 200000 }));`;
  const go = (...args) => new Promise(done => {
    let text = '';
    spawn(process.execPath, ['--input-type=module', '-e', code, ...args], { stdio: ['ignore', 'pipe', 'inherit'] })
      .on('close', status => done(status + text.trim())).stdout.on('data', part => { text += part; });
  });
  const results = await Promise.all(Array.from({ length: 8 }, () => go()));
  assert.deepEqual(results.sort(), [...Array(7).fill('0false'), '0true']);
  assert.equal(await go('end'), '0');

  // Our own helper's command line never carries the secret.
  const line = join(folder, 'args'), spy = join(folder, 'spy');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(spy, `#!/bin/sh\necho "$@" >> '${line}'\nexec /usr/bin/${real === 'keychain' ? 'security' : 'secret-tool'} "$@"\n`, { mode: 0o755 });
  contract(make({ ...options, file: spy }), join(folder, 'own'));
  assert.ok(existsSync(line));
  assert.doesNotMatch(readFileSync(line, 'utf8'), /[A-Za-z0-9+/=]{100}/);
});
