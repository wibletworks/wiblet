import assert from 'node:assert/strict';
import { sign } from 'node:crypto';
import test from 'node:test';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { release } from '../stage.fixture.mts';
import { closure, verifyImport, type Host } from './recipe.mts';
import { context, example, installer, inventory, files, shared, source } from './example.fixture.mts';

test('each stage round trips with dependency-first private verification and held status only', () => {
  for (const stage of ['dev', 'test', 'production'] as const) {
    const { destination, shipment } = example(stage);
    assert.deepEqual(closure(destination.shelf).pins.map(pin => pin.id), ['private-shared', 'forms']);
    const copy = { ...destination, shelf: { ...destination.shelf, files: [...destination.shelf.files].reverse() } };
    assert.deepEqual(verifyImport(shipment, copy), { state: 'verified-held', stage, review: destination.approved,
      packages: 'off', activation: false, execute: false });
    for (const bytes of Object.values(shipment)) for (const canary of ['private-use-guide', 'private-shared',
      'never execute', 'private-canary', destination.host[stage].pair.database, destination.host[stage].volumes.identity])
      assert.ok(!bytes.includes(canary));
    assert.throws(() => verifyImport(shipment, { ...destination, stage: stage === 'test' ? 'dev' : 'test' }));
  }
});

test('reject cross-stage storage and key reuse, epochs and changed release scope', () => {
  const { shipment, destination: d } = example();
  for (const change of [
    (h: Host) => { h.dev.volumes.control = h.production.volumes.identity; },
    (h: Host) => { h.production.pair.sealing = h.test.pair.sealing; },
    (h: Host) => { h.test.pair.epoch++; },
    (h: Host) => { h.test.volumes.releases = sha256('new'); },
    (h: Host) => { h.dev.pair.installation = sha256('other'); },
    (h: Host) => { h.dev.pair.database = h.test.pair.database; },
  ]) {
    const host = structuredClone(d.host);
    change(host);
    assert.throws(() => verifyImport(shipment, { ...d, host }), /Install held/);
  }
  const host = structuredClone(d.host);
  host.dev.pair.epoch++;
  assert.equal(verifyImport(shipment, { ...d, host }).activation, false);
  for (const change of [{ target: { ...d.target, release: sha256('draft') } }, { inventory: Buffer.alloc(1) },
    { context: context.subarray(1) }, { installer: release.publicKey }, { approved: sha256('other') }])
    assert.throws(() => verifyImport(shipment, { ...d, ...change }));
});

test('deny absent, extra, altered and cyclic dependencies or conflicting stage history', () => {
  const { destination: d, shipment } = example();
  const [main, dep] = d.shelf.files;
  const changed = files(shared);
  changed.set('guides/use.md', Buffer.from('new bytes'));
  for (const packages of [[main!], [main!, dep!, files({ id: 'extra' })], [main!, changed],
    [main!, files({ ...shared, version: '2.0.0' })], [main!, files({ ...shared, needs: [shared] })]])
    assert.throws(() => verifyImport(shipment, { ...d, shelf: { files: packages, history: [] } }), /Install held/);
  assert.throws(() => verifyImport(shipment, { ...d, shelf: { ...d.shelf, history: [{ ...shared, digest: sha256('old') }] } }));
});

test('even a re-signed recipe with matching approval cannot add an action or credential', () => {
  const { shipment, destination } = example();
  for (const change of [{ activation: true }, { command: 'start' }, { credentials: 'canary' }, { packages: sha256('other') }]) {
    const recipe = { ...JSON.parse(shipment.recipe.toString()).recipe, ...change };
    const signature = sign(null, Buffer.from('wiblet private install preview 1\n' + canonical(recipe)), installer.privateKey).toString('base64url');
    assert.throws(() => verifyImport({ ...shipment, recipe: Buffer.from(canonical({ recipe, signature })) },
      { ...destination, approved: sha256(canonical(recipe)) }), /Install held/);
  }
  for (const change of [{ backup: Buffer.from('private') }, { archive: Buffer.alloc(8) }, { envelope: Buffer.alloc(8) }])
    assert.throws(() => verifyImport({ ...shipment, ...change }, destination));
});

test('import rehashes every independent local artifact and refuses extras', () => {
  const { destination, shipment } = example();
  for (const key of destination.artifacts.keys()) {
    const artifacts = new Map(destination.artifacts);
    artifacts.set(key, Buffer.from('wrong'));
    assert.throws(() => verifyImport(shipment, { ...destination, artifacts }), /Install held/);
  }
  const artifacts = new Map(destination.artifacts);
  artifacts.delete(sha256('live'));
  assert.throws(() => verifyImport(shipment, { ...destination, artifacts }));
  artifacts.set(sha256('live'), Buffer.from('live'));
  artifacts.set(sha256('extra'), Buffer.from('extra'));
  assert.throws(() => verifyImport(shipment, { ...destination, artifacts }));
});

test('only the source that this destination approved passes, never the rehearsal by default', () => {
  const { destination: d, shipment } = example();
  const approve = (commit: string, bytes = inventory) => ({ ...source, commit, inventory: sha256(bytes) });
  const newer = 'a'.repeat(40);
  const record = Buffer.from(JSON.stringify({ ...JSON.parse(inventory.toString()), commit: newer }));
  const { source: _, ...none } = d;
  for (const change of [
    { source: approve(newer) }, // The right bytes under another commit's name.
    { source: approve(newer, record), inventory: record }, // A shipment of the old source where a newer one is approved.
    { source: { ...source, tree: source.commit } }, { source: { ...source, context: sha256('other') } },
  ]) assert.throws(() => verifyImport(shipment, { ...d, ...change }), /Install held/);
  assert.throws(() => verifyImport(shipment, none as typeof d), /Install held/);
  assert.equal(verifyImport(shipment, d).state, 'verified-held');
});
