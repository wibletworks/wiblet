import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

// Invented pictures, made here byte by byte: one flat colour, or only as much of a file as says how large it is.
const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
/** Large dimension checks omit pixel data unless includeRows is set. `padding` makes the file that much larger, in a part that programs skip. */
export function png(width: number, height: number, { grey = 128, padding = 0, includeRows = width * height <= 1e6 } = {}): Buffer {
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8;
  const rows = includeRows ? Buffer.alloc((width + 1) * height, grey) : Buffer.alloc(0);
  for (let i = 0; i < rows.length; i += width + 1) rows[i] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), ...(padding ? [chunk('tEXt', randomBytes(padding))] : []), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const two = (n: number) => Buffer.from([n >> 8, n & 255]);
/** A JPEG as a camera writes one: its details first, with a small picture inside them that has a size of its own. */
export function jpeg(width: number, height: number, frame = 0xc0): Buffer {
  const size = (w: number, h: number) => [Buffer.from([0xff, frame, 0, 11, 8]), two(h), two(w), Buffer.from([1, 1, 0x11, 0])], inner = Buffer.concat([Buffer.from([0xff, 0xd8]), ...size(160, 120), Buffer.from([0xff, 0xd9])]);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), two(inner.length + 2), inner, Buffer.from([0xff, 0xff, 0xc4, 0, 3, 0]), ...size(width, height), Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 1, 2, 3, 0xff, 0xd9])]);
}
export function webp(kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number): Buffer {
  const data = Buffer.alloc(kind === 'VP8L' ? 6 : 10), all = Buffer.alloc(20);
  if (kind === 'VP8 ') { data.set([0x10, 0, 0, 0x9d, 0x01, 0x2a]); data.writeUInt16LE(width, 6); data.writeUInt16LE(height, 8); }
  else if (kind === 'VP8L') { data[0] = 0x2f; data.writeUInt32LE((width - 1) | (height - 1) << 14, 1); }
  else { data.writeUIntLE(width - 1, 4, 3); data.writeUIntLE(height - 1, 7, 3); }
  all.write('RIFF'); all.writeUInt32LE(12 + data.length, 4); all.write('WEBP', 8); all.write(kind, 12); all.writeUInt32LE(data.length, 16);
  return Buffer.concat([all, data]);
}
export const dataUrl = (bytes: Buffer, type = 'image/png') => `data:${type};base64,${bytes.toString('base64')}`;
