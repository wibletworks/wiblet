import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonical, sha256 } from '../../../internal/publishing/delivery.ts';
import { example } from './example.fixture.mts';
import { capture, compare, encode, preflight, recover, type Custody } from './recovery.mts';

const rows = [
  { id: 1, body: 'Synthetic 001', effect: 'queued' },
  { id: 2, body: 'Synthetic 002', effect: 'attempted' },
  { id: 3, body: 'Synthetic 003', effect: 'confirmed' },
] satisfies Custody['management']['rows'];
function drill() {
  const old = example(), next = example('test', true);
  const key = randomBytes(32);
  const { encrypted, checkpoint } = capture(encode(old.shipment), old.destination, rows, key);
  const bytes = encode(next.shipment);
  const binding = old.destination.target.binding;
  const custody: Custody = { checkpoint, oldBinding: binding, newReview: next.destination.approved,
    oldWriterRevoked: true, oldWriterStopped: true, management: { binding, rows: rows.slice(0, 2) },
    highWater: 4, erased: [] };
  return { encrypted, key, bytes, custody, destination: next.destination };
}

test('copy only private shipment bytes across a file boundary and reverify each stage', t => {
  const root = mkdtempSync(join(tmpdir(), 'wiblet-private-handoff-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const stage of ['dev', 'test', 'production'] as const) {
    const { shipment, destination } = example(stage);
    const bytes = encode(shipment);
    const file = join(root, stage + '.preview');
    writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    assert.equal(preflight(readFileSync(file), destination).state, 'verified-held');
    const wire = JSON.parse(bytes.toString());
    for (const change of [{ backup: 'private' }, { format: 'other' }, { archive: wire.archive + ' ' },
      { envelope: wire.recipe }, { recipe: 'abc' }])
      assert.throws(() => preflight(Buffer.from(canonical({ ...wire, ...change })), destination), /Import held/);
    if (stage !== 'test') assert.throws(() => capture(bytes, destination, rows, randomBytes(32)));
  }
});

test('new Test host merges acknowledged IDs once, applies erasure, keeps uncertain effects off and reports gaps', () => {
  const { encrypted, key, bytes, custody, destination } = drill();
  for (const payload of [bytes, encrypted]) {
    assert.ok(!payload.includes('Synthetic 001') && !payload.includes(key));
  }
  const replay = () => recover(Buffer.from(encrypted), key, bytes, destination, custody);
  const report = replay();
  assert.deepEqual(report, { state: 'quarantined', bridgeCut: 3, managementCut: 2,
    retained: 3, suppressed: 0, digest: sha256(canonical(rows)), unresolvedEffects: 2,
    knownMissing: 1, tail: 'unknown', sends: 0, intake: false, activation: false, execute: false });
  assert.deepEqual(replay(), report);
  custody.highWater = null;
  custody.erased = [2];
  custody.management.rows[0] = { ...rows[0]!, effect: 'confirmed' };
  const result = replay();
  assert.equal(result.retained, 2);
  assert.equal(result.suppressed, 1);
  assert.equal(result.unresolvedEffects, 0);
  assert.equal(result.knownMissing, null);
  assert.equal(result.digest, sha256(canonical([custody.management.rows[0], rows[2]])));
});

test('wrong key, tamper even with new checksum, stale checkpoint and bad writer evidence hold', () => {
  const { encrypted, key, bytes, custody, destination } = drill();
  const bad = Buffer.from(encrypted);
  bad[15] = bad[15]! ^ 1;
  assert.throws(() => recover(bad, key, bytes, destination, { ...custody, checkpoint: sha256(bad) }));
  assert.throws(() => recover(encrypted, randomBytes(32), bytes, destination, custody));
  for (const change of [{ checkpoint: 'other' }, { oldBinding: 'wrong' }, { newReview: 'other' },
    { oldWriterStopped: false }, { oldWriterRevoked: false }, { highWater: 2 }, { erased: [-1] },
    { management: { ...custody.management, binding: 'other' } },
    { management: { ...custody.management, rows: [{ ...rows[0], body: 'Synthetic 004' }] } }])
    assert.throws(() => recover(encrypted, key, bytes, destination, { ...custody, ...change } as Custody), /Recovery held/);
});

test('refuse incomplete or expanded journals, old epoch, sibling reuse and a combined upgrade', () => {
  const { encrypted, key, bytes, custody, destination } = drill();
  const old = example();
  for (const records of [rows.slice(1), [rows[0]!, rows[0]!], [{ ...rows[0]!, secret: 'x' }]])
    assert.throws(() => capture(encode(old.shipment), old.destination, records, key));
  for (const other of [old, example('dev', true), example('test', true, true)])
    assert.throws(() => recover(encrypted, key, encode(other.shipment), other.destination,
      { ...custody, newReview: other.destination.approved }));
  destination.host.production.volumes.identity = old.destination.host.test.volumes.identity;
  assert.throws(() => recover(encrypted, key, bytes, destination, custody));
});

test('an independently verified Bridge change only plans a trial and preserves the old shipment', () => {
  const old = example(), next = example('test', false, true);
  const a = encode(old.shipment), b = encode(next.shipment);
  assert.deepEqual(compare(a, old.destination, b, next.destination), { state: 'trial-required',
    current: sha256(a), proposed: sha256(b), compatibility: 'unknown', rollbackAfterWrites: 'unknown',
    activation: false, execute: false });
  const move = example('test', true, true);
  assert.throws(() => compare(a, old.destination, encode(move.shipment), move.destination));
  const partial = new Map(next.destination.artifacts);
  partial.delete(sha256('live-next'));
  next.destination.artifacts = partial;
  assert.throws(() => compare(a, old.destination, b, next.destination));
  assert.equal(preflight(a, old.destination).execute, false);
});
