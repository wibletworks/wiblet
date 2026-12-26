import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { canonical, sha256 } from '../../internal/publishing/delivery.ts';
import { binding, graph, observe, requirements, seal, type RuntimeRecord } from './envelope.mts';
import { bridge, evidence, exporter, observation, signed } from './stage.fixture.mts';
import { readHold, recordHold } from './hold.mts';

test('detached record binds observed graph, exact runtime and complete pairing independently', () => {
  const input = evidence(), checked = observation(input);
  assert.equal(observe(input, checked).activation, false);
  for (const value of [input.pairing.database, input.pairing.bridgeSigning, input.pairing.clientCertificate,
    input.pairing.ownerDecision, input.runtime.images.site.archive, 'private-canary', 'socket'])
    assert.ok(!checked.envelope.includes(value));
  for (const key of Object.keys(input.pairing)) {
    const pairing = { ...input.pairing, [key]: key === 'epoch' ? 2 : key === 'stage' ? 'dev' : sha256('changed') };
    assert.throws(() => observe({ ...input, pairing }, checked));
  }
  for (const change of [
    (r: RuntimeRecord) => { r.images.site.manifest = sha256('other'); },
    (r: RuntimeRecord) => { r.images.live.layers.reverse(); },
    (r: RuntimeRecord) => { r.images.keeper.config = sha256('other'); },
    (r: RuntimeRecord) => { r.images.database.archive = sha256('other'); },
    (r: RuntimeRecord) => { r.sandboxWorker = sha256('other'); },
    (r: RuntimeRecord) => { r.composeBinary = sha256('other'); },
    (r: RuntimeRecord) => { r.template = sha256('other'); },
    (r: RuntimeRecord) => { r.builderImage = 'latest'; },
    (r: RuntimeRecord) => { Object.assign(r.images.relay, { endpoint: 'unexpected' }); },
  ]) {
    const runtime = structuredClone(input.runtime);
    change(runtime);
    assert.throws(() => observe({ ...input, runtime }, checked));
  }
  const model = JSON.parse(input.effective.toString());
  model.services.site.mounts.push('identity:ro');
  assert.throws(() => requirements({ ...input, effective: Buffer.from(canonical(model)) }));
  assert.throws(() => seal(input, sha256('other'), exporter.privateKey));
  assert.throws(() => observe({ ...input, archive: input.archive.subarray(1) }, checked));
});

test('rotation holds the old approval without renaming the storage project', () => {
  const input = evidence(), checked = observation(input);
  const next = { ...input.pairing, epoch: 2, serverCertificate: sha256('replacement') };
  assert.notEqual(binding(next), binding(input.pairing));
  assert.deepEqual(graph(next, input.runtime, 'linux/arm64'), input.effective);
  assert.notDeepEqual(graph({ ...next, stage: 'production' }, input.runtime, 'linux/arm64'), input.effective);
  assert.throws(() => observe({ ...input, pairing: next }, checked));
});

test('re-signed overrides, changed observation and other keys cannot open the hold', () => {
  const input = evidence(), checked = observation(input);
  const manifest = requirements(input);
  for (const override of [{ activation: 'open' }, { format: 'v1' }, { endpoint: 'private' }, { effective: sha256('other') }]) {
    const changed = { ...manifest, ...override };
    const envelope = signed(changed, 'wiblet deployment preview 2', exporter.privateKey);
    assert.throws(() => observe(input, { ...checked, envelope, review: sha256(canonical(changed)) }));
  }
  const status = JSON.parse(checked.response.toString()).manifest;
  for (const change of [{ open: true }, { call: 'publish' }, { binding: sha256('other') }, { token: 'extra' }]) {
    const response = signed({ ...status, ...change }, 'wiblet private status preview 2');
    assert.throws(() => observe(input, { ...checked, response }));
  }
  for (const change of [{ challenge: sha256('fresh') }, { exporter: bridge.publicKey }, { bridge: exporter.publicKey },
    { response: checked.envelope }, { envelope: checked.response }, { envelope: Buffer.alloc(8193) }])
    assert.throws(() => observe(input, { ...checked, ...change }));
});

test('only a private, create-once hold survives reinspection, never an activation', () => {
  const directory = mkdtempSync(join(tmpdir(), 'wiblet-held-'));
  try {
    const input = evidence(), checked = observation(input);
    assert.throws(() => recordHold(directory, input, { ...checked, response: Buffer.alloc(0) }));
    assert.deepEqual(readdirSync(directory), []);
    recordHold(directory, input, checked);
    assert.deepEqual(readdirSync(directory), ['held.json']);
    const file = join(directory, 'held.json');
    const bytes = readFileSync(file);
    assert.deepEqual(JSON.parse(bytes.toString()), { format: 2, review: checked.review, envelope: sha256(checked.envelope),
      state: 'held', activation: false });
    assert.throws(() => recordHold(directory, input, checked), /EEXIST/);
    assert.deepEqual(readFileSync(file), bytes);
    assert.equal(readHold(directory, input, observation(input)).state, 'held');
    writeFileSync(file, '{"activation":true}');
    assert.throws(() => readHold(directory, input, checked), /mismatch/);
  } finally { rmSync(directory, { recursive: true }); }
});
