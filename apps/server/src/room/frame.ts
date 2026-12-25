import type { Readable } from 'node:stream';

// One message each way, and nothing a reader has to run or trust: how long the first part is, that part as JSON, and then bytes such as pictures.

export interface Message { said: unknown; bytes: Buffer[] }
export function framed({ said, bytes }: Message): Buffer[] {
  const text = Buffer.from(JSON.stringify({ said, sizes: bytes.map(b => b.length) })), size = Buffer.alloc(4);
  size.writeUInt32BE(text.length);
  return [size, text, ...bytes];
}
/** Null if it isn’t whole, or not one of these. */
export function unframed(all: Buffer): Message | null {
  if (all.length < 4) return null;
  const end = 4 + all.readUInt32BE(0);
  if (all.length < end) return null;
  let read: { said?: unknown; sizes?: unknown };
  try { read = JSON.parse(all.toString('utf8', 4, end)); } catch { return null; }
  if (!Array.isArray(read?.sizes) || !read.sizes.every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  const bytes: Buffer[] = []; let at = end;
  for (const size of read.sizes as number[]) bytes.push(all.subarray(at, at += size));
  return at === all.length ? { said: read.said, bytes } : null;
}
export async function whole(from: Readable, most: number): Promise<Buffer | null> {
  const parts: Buffer[] = []; let size = 0;
  for await (const part of from) { if ((size += (part as Buffer).length) > most) return null; parts.push(part as Buffer); }
  return Buffer.concat(parts);
}
