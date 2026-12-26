import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { candidate } from '../../internal/publishing/build.ts';
import { canonical, digestOf, sha256 } from '../../internal/publishing/delivery.ts';
import { inspect, pack, plan } from './archive.mts';
import { classify } from './content.mts';
import { fixture, home, image } from './fixture.mts';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
function classifyReviewed(picture = image, page = home, type = 'image/png') {
  const input = fixture(), { manifest, files } = input.delivery;
  manifest.media[0]!.file = sha256(picture);
  manifest.media[0]!.type = type;
  manifest.pages[0]!.file = sha256(page);
  files.set(sha256(picture), picture);
  files.set(sha256(page), Buffer.from(page));
  input.delivery.digest = digestOf(manifest);
  input.target.candidate = candidate(input.build, manifest, null).digest;
  const approval = sha256(canonical(plan(input)));
  return classify(inspect(pack(input, approval, privateKey), approval, publicKey));
}

function raster(raw: number[], extra = false) {
  const data = deflateSync(Buffer.from(raw));
  const compressed = extra ? Buffer.concat([data, data]) : data;
  const chunk = Buffer.alloc(compressed.length + 12);
  chunk.writeUInt32BE(compressed.length);
  chunk.write('IDAT', 4);
  compressed.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  const header = Buffer.from(image.subarray(0, 33));
  header.writeUInt32BE(2, 16);
  header.writeUInt32BE(2, 20);
  header[25] = 0;
  header.writeUInt32BE(crc32(header.subarray(12, 29)), 29);
  return Buffer.concat([header, chunk, image.subarray(-12)]);
}

test('decode the gallery PNG and reconstruct all five scanline filters', () => {
  assert.equal(classifyReviewed().images[0]!.pixels, sha256(Buffer.from([0, 255])));
  for (const [filter, x, y] of [[0, 30, 40], [1, 30, 10], [2, 20, 20], [3, 25, 15], [4, 20, 10]] as const) {
    const result = classifyReviewed(raster([0, 10, 20, filter, x, y]));
    assert.equal(result.images[0]!.pixels, sha256(Buffer.from([10, 20, 30, 40])));
  }
});

test('even freshly reviewed objects must decode completely and match their role', () => {
  const corrupt = Buffer.from(image);
  corrupt[30] = 0;
  for (const bytes of [Buffer.from(home), corrupt, image.subarray(0, -1), Buffer.concat([image, image]),
    raster([0, 1, 2, 5, 1, 2]), raster([0, 1, 2]), raster([0, 1, 2, 0, 1, 2, 3]),
    raster([0, 1, 2, 0, 1, 2], true)])
    assert.throws(() => classifyReviewed(bytes), /Unsupported deployment content/);
  assert.throws(() => classifyReviewed(image, home, 'image/jpeg'), /Unsupported deployment content/);
  for (const page of [home + '<script>', home.replace('art', 'other'), '<h1>Unreferenced image</h1>', home + '\0'])
    assert.throws(() => classifyReviewed(image, page), /Unsupported deployment content/);
});
