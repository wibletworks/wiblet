import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { candidate } from '../../internal/publishing/build.ts';
import { canonical, digestOf, sha256 } from '../../internal/publishing/delivery.ts';
import { fixture, home, image, missing, reviewed } from './fixture.mts';
import { inspect, pack, plan, type Inputs } from './archive.mts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
test('portable bytes round trip only public objects with an independent trust key', () => {
  const bytes = pack(fixture(), reviewed, privateKey);
  const input = fixture();
  input.delivery.files = new Map([...input.delivery.files].reverse());
  assert.deepEqual(pack(input, reviewed, privateKey), bytes);
  const { manifest, files } = inspect(bytes, reviewed, publicKey);
  assert.deepEqual(manifest, plan(input));
  assert.equal(files.size, 3);
  for (const file of [Buffer.from(home), Buffer.from(missing), image]) assert.deepEqual(files.get(sha256(file)), file);
  for (const value of ['privateplugin', 'private-canary', Buffer.from('private-canary').toString('base64')])
    assert.ok(!bytes.includes(value));
  assert.throws(() => inspect(bytes, reviewed, generateKeyPairSync('ed25519').publicKey));
  assert.throws(() => inspect(bytes, sha256('other approval'), publicKey));
});

test('recheck stage, candidate, runtime, provenance and exact public bytes before signing', () => {
  const changes: ((input: Inputs) => void)[] = [
    ...(['dev', 'production'] as const).map(stage => (i: Inputs) => { i.target.stage = stage; }),
    i => { i.target.site = sha256('other'); }, i => { i.target.epoch++; },
    i => { i.target.release = sha256('other'); }, i => { i.target.binding = sha256('other'); },
    i => { i.target.candidate = sha256('draft'); }, i => { i.runtime.site = 'latest'; },
    i => { i.runtime.sbom = sha256('other'); }, i => { i.runtime.lock = sha256('other'); },
    i => { i.runtime.notices = sha256('other'); }, i => { i.runtime.source = sha256('other'); },
    i => { i.inventory.contracts = []; }, i => { i.inventory.enabled = []; },
    i => { i.inventory.enabled = [{ ...i.inventory.enabled[0]!, version: '1.0.1' }]; },
    i => { i.delivery.files.delete(sha256(image)); }, i => { i.delivery.files.set(sha256(home), Buffer.from('draft')); },
  ];
  for (const change of changes) {
    const input = fixture();
    change(input);
    assert.throws(() => pack(input, reviewed, privateKey));
  }
});

test('refuse unsupported inputs even before plan review', () => {
  for (const path of ['/../private', '/-/ask', '//other', '/%2e', '/media/art.png']) {
    const input = fixture(), pages = input.delivery.manifest;
    pages.pages.push({ path, file: sha256(home), label: 'Bad' });
    input.delivery.digest = digestOf(pages);
    input.target.candidate = candidate(input.build, pages, null).digest;
    assert.throws(() => plan(input));
  }
  const input = fixture();
  Object.assign(input.runtime, { credentials: 'private-canary' });
  assert.throws(() => plan(input));
});

test('deny noncanonical, truncated, altered and extra archive data', () => {
  const bytes = pack(fixture(), reviewed, privateKey);
  const archive = JSON.parse(bytes.toString());
  const variants = [
    { ...archive, files: archive.files.slice(1) }, { ...archive, files: [...archive.files, 'WA=='] },
    { ...archive, files: archive.files.map(() => 'WA==') }, { ...archive, signature: archive.signature + '=' },
    { ...archive, extra: true }, { ...archive, manifest: { ...archive.manifest, contract: 2 } },
    { ...archive, signature: Buffer.alloc(64).toString('base64url') },
  ];
  for (const bad of [bytes.subarray(1), Buffer.concat([bytes, Buffer.from(' ')]), Buffer.alloc(8388609),
    ...variants.map(value => Buffer.from(canonical(value)))])
    assert.throws(() => inspect(bad, reviewed, publicKey), /archive refused/);
});

test('inspection checks the public profile even with a fresh signature and matching review', () => {
  const { files } = JSON.parse(pack(fixture(), reviewed, privateKey).toString());
  function signed(manifest: object) {
    const text = canonical(manifest);
    const signature = sign(null, Buffer.from('wiblet deployment preview 1\n' + text), privateKey).toString('base64url');
    return inspect(Buffer.from(canonical({ manifest, files, signature })), sha256(text), publicKey);
  }
  const valid = plan(fixture());
  const pins = Array.from({ length: 32 }, (_, index) => sha256(String(index)));
  assert.deepEqual(signed({ ...valid, plugins: pins }).manifest.plugins, pins);
  assert.deepEqual(signed({ ...valid, plugins: [] }).manifest.plugins, []);
  const delivery = valid.delivery;
  for (const change of [
    { plugins: [...pins, sha256('extra')] }, { plugins: [pins[0], pins[0]] }, { plugins: ['latest'] },
    { plugins: [], delivery: { ...delivery, pages: [{ ...delivery.pages[0], sends: true }] } },
    { contract: 2 }, { format: 'other' }, { private: true },
    { target: { ...valid.target, epoch: 0 } }, { target: { ...valid.target, site: 'other' } },
    { runtime: { ...valid.runtime, worker: sha256('unexpected') } },
    { runtime: { ...valid.runtime, platform: 'unknown' } },
    { delivery: { ...delivery, pages: [{ ...delivery.pages[0], sends: false }] } },
    { delivery: { ...delivery, media: [{ ...delivery.media[0], path: '/../private' }] } },
    { delivery: { ...delivery, media: [{ ...delivery.media[0], type: 'text/html' }] } },
  ]) assert.throws(() => signed({ ...valid, ...change }), /archive refused/);
});
