import { crc32, inflateSync } from 'node:zlib';
import { sha256 } from '../../internal/publishing/delivery.ts';
import type { inspect } from './archive.mts';

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Unsupported deployment content');
}

// Closed PNG subset. Decode every scanline and pin the reconstructed pixels.
// No metadata, extra streams, palettes, animations or interlacing.
function png(bytes: Buffer) {
  check(bytes.length <= 1_000_000 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  let at = 8;
  function chunk(kind: string) {
    check(at + 12 <= bytes.length);
    const end = at + 8 + bytes.readUInt32BE(at);
    check(end + 4 <= bytes.length && bytes.toString('latin1', at + 4, at + 8) === kind &&
      crc32(bytes.subarray(at + 4, end)) === bytes.readUInt32BE(end));
    const data = bytes.subarray(at + 8, end);
    at = end + 4;
    return data;
  }
  const header = chunk('IHDR');
  check(header.length === 13 && header[8] === 8 && header.readUIntBE(10, 3) === 0);
  const width = header.readUInt32BE(0), height = header.readUInt32BE(4);
  const channels = new Map([[0, 1], [2, 3], [4, 2], [6, 4]]).get(header[9]!);
  check(channels && width && height && width <= 4096 && height <= 4096 && width * height <= 1_000_000);
  const compressed = chunk('IDAT');
  check(chunk('IEND').length === 0 && at === bytes.length);
  const stride = width * channels, length = height * (stride + 1);
  // Node returns the inflater with info enabled, though the sync type omits this overload.
  const { buffer, engine } = inflateSync(compressed, { info: true, maxOutputLength: length }) as unknown as
    { buffer: Buffer; engine: { bytesWritten: number } };
  check(engine.bytesWritten === compressed.length && buffer.length === length);
  const pixels = Buffer.alloc(height * stride);
  for (let row = 0; row < height; row++) {
    const start = row * (stride + 1), filter = buffer[start]!;
    check(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const i = row * stride + x;
      const a = x >= channels ? pixels[i - channels]! : 0;
      const b = row ? pixels[i - stride]! : 0;
      const c = row && x >= channels ? pixels[i - stride - channels]! : 0;
      let prediction = 0;
      if (filter === 1) prediction = a;
      if (filter === 2) prediction = b;
      if (filter === 3) prediction = (a + b) >> 1;
      if (filter === 4) {
        const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
        prediction = da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      pixels[i] = buffer[start + x + 1]! + prediction;
    }
  }
  return { width, height, channels, pixels: sha256(pixels) };
}

// Only the inert gallery vocabulary is admitted here. Never attempt to repair
// arbitrary HTML, follow a URL or look for another copy outside the archive.
export function classify({ manifest, files }: ReturnType<typeof inspect>) {
  try {
    const { pages, missing, media } = manifest.delivery;
    check(pages.length <= 128 && media.length <= 16 && pages.every(page => !page.sends));
    const references = new Set<string>();
    const images = media.map(item => {
      check(item.type === 'image/png' && item.path.endsWith('.png'));
      return { file: item.file, ...png(files.get(item.file)!) };
    });
    const html = [...pages.map(page => page.file), missing].map(file => {
      const bytes = files.get(file)!;
      check(bytes.length <= 512);
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      const match = /^<h1>[A-Za-z0-9 .,!?-]{1,120}<\/h1>(?:<img src="(\/media\/[a-z0-9_-]+\.png)" alt="[A-Za-z0-9 .,!?-]{1,120}">)?$/.exec(text);
      check(match && match[0] === text);
      if (match[1]) {
        check(media.some(item => item.path === match[1]));
        references.add(match[1]);
      }
      return file;
    });
    check(references.size === media.length);
    return { profile: 'gallery-png-1', html, images };
  } catch {
    throw new Error('Unsupported deployment content');
  }
}
