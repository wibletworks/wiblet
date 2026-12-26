// Standalone local integration. The normal unit suite has no checkout-history dependency.
import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decision, signedFixture } from '../../tools/analytics-fixture/owner.mts';
import { mount, resource } from '../../tools/analytics-fixture/mount.mts';
import { store, sqliteWriter } from '../../tools/analytics-fixture/store.mts';
import { installOffExample } from './install-off.mjs';
import { bindings, declaration } from './reference.mts';

// Read only the reviewed blobs, never worktree files or the network. Verify the bytes
// before importing them. Keep the two distinct catalogue versions in separate roots.
function snapshot(root, commit, files) {
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  for (const [path, expected] of Object.entries(files)) {
    const data = execFileSync('git', ['--no-replace-objects', '--no-lazy-fetch', 'cat-file', 'blob', commit + ':' + path], { cwd });
    const digest = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');
    assert.equal(digest, expected);
    const file = join(root, commit, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
  }
  return import(pathToFileURL(join(root, commit, Object.keys(files)[0])).href);
}

async function stdio(handle, body) {
  const proc = fork(new URL('../../tools/analytics-fixture/stdio.mjs', import.meta.url), [], {
    stdio: ['pipe', 'pipe', 'inherit', 'ipc'],
  });
  const exit = once(proc, 'close');
  let output = '';
  proc.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  proc.on('message', line => proc.send(handle(line) ?? null));
  proc.stdin.end(JSON.stringify(body) + '\n');
  assert.deepEqual(await exit, [0, null]);
  return output ? JSON.parse(output) : undefined;
}

test('ordinary registry and source host share an isolated analytics mount', { timeout: 30000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'analytics-preflight-'));
  const db = new DatabaseSync(join(root, 'test.sqlite'));
  t.after(() => { db.close(); rmSync(root, { recursive: true }); });
  const { sourceEvents } = await snapshot(root, 'a38a92a1149c54be8027548553a134c77c97a69c', {
    'apps/server/src/source-events.ts': '1228c2a94862b11f402f4b30b9d50cecfdda41f3',
    'internal/operations/catalogue.mts': '382dc3c79d8db56e939ba5e55f4534f6247e05e3',
    'internal/plugin/providers.mts': 'de7b626ad52eabecb943ddb6c697b13efccda127',
  });
  const { inventory, resourceInventory } = await snapshot(root, '792f54776c72aa9d046f58db1f9d918aa7991869', {
    'internal/operations/registration.mts': '0e5f06f4d6572766af7d471257365e26e7541b65',
    'internal/operations/catalogue.mts': '02fd7a94d90e50d8f5666f848112aa97bed571e4',
  });
  const id = n => n.toString(16).padStart(32, '0');
  const scope = { installation: id(1), site: id(2), stage: 'test', instance: id(3) };
  const page = { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) };
  const consumer = { id: 'forms', publisher: 'wiblet-works', version: '1.0.4', contract: 1,
    digest: 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd' };
  const revision = 'a'.repeat(64);
  const reviewed = { scope, page, provider: declaration, consumer, workspace: 'lab', packageDigest: 'b'.repeat(64), revision };
  const origin = { db, scope, writer: sqliteWriter(db, sourceEvents(db, () => null)) };
  let now = 1;
  const accept = (host, n, extra = {}) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const receipt = host.intake({ ...scope, consumer, kind: 'forms.submission.accepted', major: 1,
        record: 'receipt' + n, revision: 'one', event: id(n), ...extra });
      db.exec('COMMIT');
      return receipt;
    } catch (error) { if (db.isTransaction) db.exec('ROLLBACK'); throw error; }
  };
  const absent = mount(origin);
  assert.equal(absent.connect(), null);
  assert.equal(accept(absent, 10).queue, 'off');
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'analytics_%'").get(), undefined);

  const unprovisioned = mount(origin, { reviewed, collector: { actor: id(12), grant: 'synthetic' },
    current: () => reviewed, consent: () => null }, () => now);
  assert.equal(unprovisioned.connect(), null);
  assert.equal(accept(unprovisioned, 11).queue, 'off');
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'analytics_%'").get(), undefined);
  const stage = store(db, declaration, scope, page, consumer, revision, () => now, { ...reviewed, existingOnly: false });
  const epochs = new Map();
  const collector = stage.grant(id(12), ['collect'], 200);
  let installed = reviewed;
  const registration = { reviewed, collector,
    current() { assert.ok(db.isTransaction); return installed; },
    consent(event) { assert.ok(db.isTransaction); return epochs.get(event) ?? null; },
  };
  for (const foreign of [{ ...reviewed, workspace: 'other' }, { ...reviewed, packageDigest: 'd'.repeat(64) }]) {
    const mismatch = mount(origin, { ...registration, reviewed: foreign, current: () => foreign }, () => now);
    assert.equal(mismatch.connect(), null);
  }
  let revokeAtCommit = false;
  const host = mount(origin, registration, () => now);
  const candidates = inventory(bindings(revision)).descriptors;
  const registry = resourceInventory(bindings(revision));
  const operations = ['inspect', 'plan', 'configure'];
  const connect = mask => {
    const ticket = stage.grant(id(13), operations, 200);
    const descriptors = candidates.filter((_, index) => mask & (1 << index));
    const principal = { ticket, sponsor: 'owner', restrictions: 'c'.repeat(64),
      approved: { grantId: id(100 + mask), descriptors } };
    const saved = registry.review(resource(reviewed, principal), 'granular', descriptors, 100);
    return host.connect(principal, (context, time) => {
      assert.equal(db.isTransaction, true);
      if (revokeAtCommit && db.prepare('SELECT generation FROM analytics_changes').get()) return null;
      return { grantId: principal.approved.grantId, descriptors: registry.visible(context, saved, time) };
    });
  };
  const api = async (c, input) => {
    const response = await c.api(new Request('https://fixture.invalid/api/analytics', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const rpc = (c, operation, args = {}) => stdio(c.mcp, { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'plugin_posthog_' + operation + '_v1', arguments: args } });
  const inspect = { operation: 'inspect' };
  const change = { expected: 1, mode: 'capture' };
  for (let mask = 0; mask < 8; mask++) {
    if (!(mask & 1)) { assert.throws(() => connect(mask)); continue; }
    const c = connect(mask);
    const list = await stdio(c.mcp, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.deepEqual(list.result.tools.map(t => t.name), candidates.filter((_, i) => mask & (1 << i)).map(d => d.name));
    assert.equal((await api(c, inspect)).data.mode, 'off');
    for (const [i, operation] of operations.entries()) {
      if (mask & (1 << i)) continue;
      const body = { operation, change };
      assert.equal((await api(c, body)).status, 'denied');
      assert.equal((await stdio(c.cli, body)).status, 'denied');
      assert.equal((await rpc(c, operation, change)).error.code, -32602);
    }
  }
  const c = connect(7);
  const plan = { operation: 'plan', change };
  assert.deepEqual(await api(c, plan), await stdio(c.cli, plan));
  assert.deepEqual((await rpc(c, 'plan', change)).result.structuredContent, c.admin(plan).result);
  assert.equal((await api(c, { operation: 'configure', change, sponsor: 'other' })).status, 'invalid');
  revokeAtCommit = true;
  assert.equal((await api(c, { operation: 'configure', change })).status, 'denied');
  assert.equal(db.prepare('SELECT generation FROM analytics_changes').get(), undefined);
  revokeAtCommit = false;
  assert.equal((await api(c, { operation: 'configure', change })).data.mode, 'capture');
  assert.equal(accept(host, 10).queue, 'replay');
  assert.equal(accept(host, 20).queue, 'off');
  epochs.set(id(20), stage.consent());
  assert.equal(accept(host, 20).queue, 'replay');
  assert.throws(() => accept(host, 21, { instance: id(99) }));
  let reads = 0;
  const changing = mount(origin, { ...registration, consent(event) {
    return ++reads === 1 ? epochs.get(event) : null;
  } }, () => now);
  epochs.set(id(26), stage.consent());
  const preserved = accept(changing, 26);
  assert.equal(preserved.queue, 'unavailable');
  assert.deepEqual(accept(host, 26), { ref: preserved.ref, queue: 'replay' });
  assert.equal(db.prepare('SELECT ref FROM analytics_sources WHERE event=?').get(id(26)), undefined);
  epochs.set(id(22), stage.consent());
  assert.equal(accept(host, 22).queue, 'queued');
  stage.withdraw(epochs.get(id(22)));
  epochs.set(id(23), stage.consent());
  assert.equal(accept(host, 23).queue, 'queued');
  epochs.set(id(23), stage.consent());
  epochs.set(id(24), stage.consent());
  assert.equal(accept(host, 24).queue, 'queued');
  installed = { ...reviewed, packageDigest: 'd'.repeat(64) };
  assert.equal(host.next(), 'off');
  assert.equal((await api(c, inspect)).status, 'denied');
  epochs.set(id(25), stage.consent());
  assert.equal(accept(host, 25).queue, 'off');
  installed = reviewed;
  assert.equal(accept(host, 25).queue, 'replay');
  reads = 0;
  const interrupted = mount(origin, { ...registration, consent(event) {
    return event === id(24) && ++reads > 1 ? null : epochs.get(event);
  } }, () => now);
  assert.equal(interrupted.next(), 'unavailable');
  assert.equal(db.prepare('SELECT captured FROM analytics_sources WHERE event=?').get(id(24)).captured, 0);
  assert.equal(host.next(), 'captured');
  assert.equal(host.next(), 'idle');
  assert.equal(accept(host, 24).queue, 'replay');
  assert.throws(() => accept(host, 24, { revision: 'two' }));
  const report = c.admin(inspect).result;
  assert.deepEqual(report.data.captures, [{ ...scope, ...page, event: id(24), major: 1, name: 'conversion' }]);
  assert.deepEqual(await api(c, inspect), report);
  assert.deepEqual(await stdio(c.cli, inspect), report);
  assert.deepEqual((await rpc(c, 'inspect')).result.structuredContent, report);
  assert.equal((await stdio(c.cli, { operation: 'configure', change: { mode: 'off', expected: 2 } })).data.mode, 'off');
  assert.equal((await rpc(c, 'configure', { mode: 'capture', expected: 3 })).result.structuredContent.data.mode, 'capture');
  now = 100;
  assert.equal((await api(c, inspect)).status, 'denied');
  assert.equal((await stdio(c.cli, inspect)).status, 'denied');
  assert.equal((await rpc(c, 'inspect')).error.code, -32602);
  assert.equal(c.admin(inspect).model, null);
  assert.equal(db.prepare('SELECT count(*) n FROM notice_reservations').get().n, 0);
});

test('signed Test projections guard the final sink and preserve the historical SDK refusal', t => exercise(t, false));
test('installed OFF offer gates the separately authorised synthetic host under custody', t => exercise(t, true));

async function exercise(t, install) {
  const root = mkdtempSync(join(tmpdir(), 'analytics-owner-'));
  const db = new DatabaseSync(join(root, 'test.sqlite'));
  const observer = new DatabaseSync(join(root, 'test.sqlite'), { readOnly: true });
  t.after(() => { observer.close(); db.close(); rmSync(root, { recursive: true }); });

  const { sourceEvents } = await snapshot(root, 'a38a92a1149c54be8027548553a134c77c97a69c', {
    'apps/server/src/source-events.ts': '1228c2a94862b11f402f4b30b9d50cecfdda41f3',
    'internal/operations/catalogue.mts': '382dc3c79d8db56e939ba5e55f4534f6247e05e3',
    'internal/plugin/providers.mts': 'de7b626ad52eabecb943ddb6c697b13efccda127',
  });
  const runtime = '6ffd91d0319b934b8a3239f741bdb04ec55b7e47';
  const { validatePlugins } = await snapshot(root, runtime, {
    'internal/plugin/validate.mts': '9cb112ed659046c2c9240f50624004e996a6631f',
    'internal/plugin/declarations.mts': '3056d927b1a967973a1faba10eda2aa08a586cea',
  });
  const { inventory, resourceInventory } = await import('../../internal/operations/registration.mts');
  const { id: name, publisher, version, provides } = declaration;
  const manifest = { id: name, publisher, version, contract: 1, name: 'Analytics', says: 'Synthetic capture only',
    guides: ['use.md', 'setup.md'], needs: [], provides };
  const files = new Map([['plugin.json', Buffer.from(JSON.stringify(manifest))],
    ['use.md', Buffer.from('Inspect synthetic counts.')], ['setup.md', Buffer.from('Keep off.')]]);
  // Never turn unsupported service metadata into a different sort of package.
  assert.throws(() => validatePlugins([files]), /Invalid plugin declaration at provides/);
  const id = n => n.toString(16).padStart(32, '0');
  const scope = { installation: id(1), site: 'a'.repeat(32), stage: 'test', instance: id(3) };
  const page = { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) };
  const offer = install ? await installOffExample(root, scope.site) : null;
  const consumer = { ...(offer?.consumer ?? { id: 'forms', publisher, version: '1.0.4',
    digest: 'b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd' }), contract: 1 };
  const revision = offer?.revision ?? 'a'.repeat(64);
  const packageDigest = offer?.pin.digest ?? createHash('sha256').update(JSON.stringify(declaration)).digest('hex');
  const review = { scope, page, provider: declaration, consumer, workspace: 'lab', packageDigest, revision };
  let now = 1;
  const stage = store(db, declaration, scope, page, consumer, revision, () => now, { ...review, existingOnly: false });
  const collector = stage.grant(id(12), ['collect'], 200);
  const ticket = stage.grant(id(13), ['inspect', 'plan', 'configure'], 200);
  const descriptors = inventory(bindings(revision)).descriptors;
  const principal = { ticket, sponsor: 'owner', restrictions: 'c'.repeat(64), approved: { grantId: id(14), descriptors } };
  const registry = resourceInventory(bindings(revision));
  const saved = registry.review(resource(review, principal), 'granular', descriptors, 120);
  const resolve = (scope, time) => ({ grantId: id(14), descriptors: registry.visible(scope, saved, time) });
  const keys = {}, records = new Map(), issuers = new Map();
  function issue(role, serial, value) {
    if (!issuers.has(role)) issuers.set(role, generateKeyPairSync('ed25519'));
    const { privateKey, publicKey } = issuers.get(role);
    keys[role] = publicKey;
    const proof = { serial, expires: 100 };
    proof.signature = sign(null, decision(role, review, value, proof), privateKey).toString('base64url');
    records.set(role, proof);
  }
  issue('registration', id(15), collector);
  function approve(role, data) {
    issue(role, id(14), [id(15), principal, data]);
    records.get(role).data = data;
  }
  for (const role of ['actor', 'sponsor']) approve(role, 'all');
  const epoch = stage.consent();
  issue('consent', id(16), [id(15), 'conversion', id(20), epoch]);
  records.get('consent').epoch = epoch;
  let blockOutput = false;
  const owner = { keys, now: () => now, read(role) {
    assert.ok(db.isTransaction);
    // A separate connection sees generation two only after the writer commits.
    if (blockOutput && role === 'sponsor'
      && observer.prepare('SELECT 1 FROM analytics_changes WHERE generation=2').get()) return null;
    return records.get(role);
  } };
  const writer = sqliteWriter(db, sourceEvents(db, () => null));
  const inputs = [{ db, scope, writer }, review, collector, owner, id(15)];
  if (!offer) return run(signedFixture(...inputs));
  const evidence = { pin: offer.pin, revision, scope };
  const lease = { management: offer.management, stage: offer.stage, current: () => evidence };
  const empty = join(root, 'empty');
  mkdirSync(empty, { mode: 0o700 });
  for (const mismatch of [{ stage: empty }, { stage: offer.management },
    { current: () => ({ ...evidence, revision: '0'.repeat(64) }) },
    { current: () => ({ ...evidence, scope: { ...scope, stage: 'dev' } }) }]) {
    await offer.withInstalledOffer({ ...lease, ...mismatch }, inputs, async host => {
      assert.equal(host.connect(principal, resolve), null);
      assert.equal(host.next(), 'off');
    });
  }
  const returned = await offer.withInstalledOffer(lease, inputs, run);
  now = 1;
  assert.equal(returned.cli('{"operation":"inspect"}', () => assert.fail('Expired custody')), false);

  async function run(host) {
    const c = host.connect(principal, resolve);
    const inspect = { operation: 'inspect' };
    const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'plugin_posthog_inspect_v1', arguments: {} } });
    const request = input => new Request('https://fixture.invalid/api/analytics', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    const replies = [];
    const send = bytes => { assert.ok(db.isTransaction); replies.push(JSON.parse(bytes)); return true; };
    const visit = n => ({ ...scope, ...page, event: id(n), kind: 'page.served', major: 1, surface: 'public' });
    function allowView(n, period = epoch) {
      issue('consent', id(100 + n), [id(15), 'pageview', id(n), period]);
      records.get('consent').epoch = period;
    }
    assert.equal(host.served(visit(22)), 'off');
    const enable = { operation: 'configure', change: { mode: 'capture', expected: 1 } };
    for (const role of ['actor', 'sponsor']) {
      approve(role, 'own');
      assert.equal(c.cli(JSON.stringify(enable), send), false);
      assert.equal(c.mcp(call, send), false);
      assert.equal(c.mcp(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), send), false);
      assert.equal(await c.api(request(inspect), send), false);
      assert.equal(c.admin(inspect, send), false);
      assert.equal(db.prepare('SELECT generation FROM analytics_changes').get(), undefined);
      records.get(role).data = 'all';
      assert.equal(c.cli(JSON.stringify(inspect), send), false);
      approve(role, 'all');
    }
    assert.deepEqual(replies, []);
    assert.equal(c.cli(JSON.stringify(enable), send), true);
    assert.equal(replies.pop().data.mode, 'capture');
    function accept(event) {
      db.exec('BEGIN IMMEDIATE');
      const result = host.intake({ ...scope, consumer, kind: 'forms.submission.accepted', major: 1,
        event, record: 'receipt', revision: 'one' });
      db.exec('COMMIT');
      return result.queue;
    }
    assert.equal(accept(id(21)), 'off');
    assert.equal(accept(id(20)), 'queued');
    assert.equal(host.next(), 'captured');
    assert.equal(host.served(visit(20)), 'conflict');
    allowView(22);
    assert.equal(host.served(visit(22)), 'replay');
    assert.equal(host.served(visit(23)), 'off');
    allowView(23);
    assert.equal(host.served(visit(23)), 'replay');
    for (const extra of [{ surface: 'preview' }, { query: '?private' }, { release: id(99) }, { stage: 'dev' }]) {
      assert.equal(host.served({ ...visit(24), ...extra }), 'off');
    }
    allowView(24);
    assert.equal(host.served(visit(24)), 'queued');
    assert.equal(host.served(visit(24)), 'replay');
    if (offer) {
      let held = true;
      await offer.withInstalledOffer({ ...lease, current: () => held ? evidence : null }, inputs, async stale => {
        const old = stale.connect(principal, resolve);
        held = false;
        assert.equal(stale.next(), 'off');
        held = true;
        assert.equal(old.mcp(call, send), false);
        assert.equal(stale.next(), 'off');
      });
    }
    assert.equal(host.next(), 'captured');
    assert.equal(host.next(), 'idle');
    allowView(25);
    assert.equal(accept(id(25)), 'off'); // page consent cannot authorise a conversion
    const revoked = stage.consent();
    allowView(26, revoked);
    assert.equal(host.served(visit(26)), 'queued');
    stage.withdraw(revoked);
    assert.equal(host.next(), 'idle');
    assert.equal(await c.api(request(inspect), send), true);
    const report = replies.pop();
    assert.deepEqual(report.data.captures, [
      { ...scope, ...page, event: id(20), name: 'conversion', major: 1 },
      { ...scope, ...page, event: id(24), name: 'pageview', major: 1 },
    ]);
    assert.equal(c.cli(JSON.stringify(inspect), send), true);
    assert.deepEqual(replies.pop(), report);
    assert.equal(c.mcp(call, send), true);
    assert.deepEqual(replies.pop().result.structuredContent, report);
    assert.equal(c.admin(inspect, send), true);
    assert.deepEqual(replies.pop().result, report);
    for (const role of ['registration', 'actor', 'sponsor']) {
      const original = records.get(role);
      records.set(role, { ...original, expires: 101 }); // unchanged signature cannot extend a decision
      assert.equal(c.cli(JSON.stringify(inspect), send), false);
      assert.equal(c.mcp(call, send), false);
      assert.equal(await c.api(request(inspect), send), false);
      assert.equal(c.admin(inspect, send), false);
      records.set(role, original);
    }
    blockOutput = true;
    const disable = { operation: 'configure', change: { mode: 'off', expected: 2 } };
    assert.equal(await c.api(request(disable), send), false);
    assert.equal(observer.prepare('SELECT mode FROM analytics_changes WHERE generation=2').get().mode, 'off');
    assert.equal(c.mcp(call, send), false);
    blockOutput = false;
    now = 100;
    assert.equal(c.mcp(call, send), false);
    assert.deepEqual(replies, []);
    return c;
  }
}
