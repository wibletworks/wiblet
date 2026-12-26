// The signed Test host with invented decisions, and the same behind two retained OFF copies of the package. In process, in a private folder.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { inventory, resourceInventory } from '../../internal/operations/registration.mts';
import { resource } from '../../tools/analytics-fixture/mount.mts';
import { decision, signedFixture } from '../../tools/analytics-fixture/owner.mts';
import { sqliteWriter, store } from '../../tools/analytics-fixture/store.mts';
import { installOffExample } from './install-off.mjs';
import { bindings, declaration } from './reference.mts';

test('signed Test decisions guard every answer up to the last step', t => exercise(t, false));
test('two retained OFF copies gate the same host while they are held', t => exercise(t, true));

async function exercise(t, install) {
  const root = mkdtempSync(join(tmpdir(), 'analytics-owner-'));
  const db = new DatabaseSync(join(root, 'test.sqlite'));
  const observer = new DatabaseSync(join(root, 'test.sqlite'), { readOnly: true });
  t.after(() => { observer.close(); db.close(); rmSync(root, { recursive: true }); });

  // Stands in for the Forms writer, which keeps each accepted receipt once.
  db.exec('CREATE TABLE source_facts (source_key TEXT PRIMARY KEY, ref TEXT UNIQUE) STRICT');
  const source = { record(f) {
    const key = JSON.stringify([f.installation, f.site, f.stage, f.instance, f.event]);
    db.prepare('INSERT INTO source_facts VALUES (?,?) ON CONFLICT DO NOTHING').run(key, f.event);
    return f.event;
  } };
  const { publisher } = declaration;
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
  const writer = sqliteWriter(db, source);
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
