import type { Host } from '../../../internal/persistence/gateway.ts';
import { usable } from './agents.ts';
import { drawing, SVG_REASONS, type SvgReason } from './svg.ts';

/** As a picture of an imported project. A larger one belongs in the browser, which makes it smaller before it is sent. */
export const LARGEST = 1_000_000;
/** A drawing program can leave far more in an SVG than the drawing. That is left out, and then the same limit holds. */
const SENT = 4_000_000;
const PIXELS = 50_000_000;
export const PICTURES = '/api/pictures';

/** Why a file can’t be added, for the person who chose it. */
const REASONS = {
  kind: 'This isn’t a PNG, JPEG, WebP or SVG picture.',
  damaged: 'This file is damaged or cut off, so nobody could see it.',
  pixels: 'This picture has more than 50 million pixels. Make it smaller first.',
  'too-large': 'A picture can take up 1 MB at most.',
  name: 'Give the picture a name of 200 characters or fewer, on one line.',
} as const;
type Reason = keyof typeof REASONS | `svg-${SvgReason}`;
const words = (reason: Reason): string => reason.startsWith('svg-') ? SVG_REASONS[reason.slice(4) as SvgReason] : REASONS[reason as keyof typeof REASONS];

/** What a file is and how large, from its own bytes. Its name and what the sender calls it are never asked. An `svg` is for `drawing` to read. */
export function inspect(b: Buffer): { type: 'image/png' | 'image/jpeg' | 'image/webp'; width: number; height: number } | 'svg' | 'kind' | 'damaged' | 'pixels' {
  const starts = (text: string, at = 0) => b.toString('latin1', at, at + text.length) === text;
  const type = starts('\x89PNG\r\n\x1a\n') ? 'image/png' : starts('\xff\xd8\xff') ? 'image/jpeg' : starts('RIFF') && starts('WEBP', 8) ? 'image/webp' : null;
  if (!type) return /<(?:[\w.-]{1,60}:)?svg[\s>/]/i.test(b.toString('latin1', 0, 20_000)) ? 'svg' : 'kind';
  let size: readonly [number, number] | null;
  try { size = { 'image/png': ofPng, 'image/jpeg': ofJpeg, 'image/webp': ofWebp }[type](b); } catch { size = null; } // It ended before it should.
  if (!size || size[0] < 1 || size[1] < 1) return 'damaged';
  return size[0] * size[1] > PIXELS ? 'pixels' : { type, width: size[0], height: size[1] };
}
/** What a picture’s own first bytes say it is, whatever its name says. */
export function kindOf(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  // A drawing can have a declaration, comments and a document type before it, and the last can hold names of its own.
  const text = bytes.toString('utf8').replace(/^\ufeff/, '');
  for (let at = 0; ;) {
    while (/\s/.test(text[at] ?? '')) at++;
    const next = text.slice(at, at + 9), ends = next.startsWith('<?') ? '?>' : next.startsWith('<!--') ? '-->' : /^<!doctype/i.test(next) ? '>' : undefined;
    if (!ends) return /^<svg[\s/>]/i.test(next) ? 'image/svg+xml' : undefined;
    const bracket = ends === '>' ? text.indexOf('[', at) : -1, from = bracket >= 0 && bracket < text.indexOf('>', at) ? text.indexOf(']', bracket) : at, end = from < 0 ? -1 : text.indexOf(ends, from);
    if (end < 0) return undefined;
    at = end + ends.length;
  }
}
/** Whether it is a picture that ends as it should. A drawing can be in another encoding, and call its parts what it likes. */
export function whole(bytes: Buffer): boolean {
  if (/^image\/(?:png|jpeg|webp)$/.test(kindOf(bytes) ?? '')) return inspect(bytes) !== 'damaged';
  const text = /^(?:\xff\xfe|\xfe\xff)/.test(bytes.toString('latin1', 0, 2)) ? new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes) : bytes.toString('utf8');
  return /<(?:[\w-]+:)?svg[\s/>]/i.test(text) && /(?:<\/(?:[\w-]+:)?svg\s*>|\/>)\s*(?:<!--[^]*?-->\s*)*$/i.test(text);
}
/** Its parts follow each other, each with its length. The first has the size, and the last says that the file is whole. */
function ofPng(b: Buffer): [number, number] | null {
  if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
  for (let at = 8; ; at += b.readUInt32BE(at) + 12) if (b.toString('latin1', at + 4, at + 8) === 'IEND') return at + 12 > b.length ? null : [b.readUInt32BE(16), b.readUInt32BE(20)];
}
/** The size is in the frame, after the camera’s details. Those can hold a small picture with a frame of its own, so step over each part whole. */
function ofJpeg(b: Buffer): [number, number] | null {
  for (let at = 2; ; ) {
    if (b.readUInt8(at) !== 0xff) return null;
    const mark = b.readUInt8(at + 1);
    if (mark === 0xff) { at++; continue; } // Padding.
    if (mark === 0xd9 || mark === 0xda) return null; // The picture itself, without a frame before it.
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return b.indexOf('\xff\xd9', at, 'latin1') < 0 ? null : [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    at += 2 + b.readUInt16BE(at + 2);
  }
}
function ofWebp(b: Buffer): [number, number] | null {
  if (b.readUInt32LE(4) + 8 > b.length) return null;
  switch (b.toString('latin1', 12, 16)) {
    case 'VP8X': return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    case 'VP8L': { const n = b.readUInt32LE(21); return b[20] === 0x2f ? [(n & 0x3fff) + 1, (n >>> 14 & 0x3fff) + 1] : null; }
    case 'VP8 ': return b.toString('latin1', 23, 26) === '\x9d\x01\x2a' ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff] : null;
    default: return null;
  }
}

/** The pictures of one site, for one signed-in person. Who may do what is decided in the database, never here. */
export function picturesOf(host: Host, actor: string, site: string) {
  return {
    list: (): Promise<object> => host.transact(async value => JSON.parse((await value('SELECT list_pictures($1, $2)', [site, actor]))!)),
    /** Keeps these bytes as a new picture, and of an SVG the drawing alone. The same request again gets the same one. `words`: it has text, which each visitor sees in a font of their own. */
    async add(sent: Buffer, given: unknown, operationId: unknown): Promise<{ id: string; label: string; words?: true } | Reason | 'denied' | 'mismatch' | 'operation'> {
      const { bytes, seen, has } = read(sent), label = typeof given === 'string' ? given.trim() : '';
      if (typeof seen === 'string') return seen;
      if (bytes.length > LARGEST) return 'too-large';
      if (label.length > 200 || !visible(label)) return 'name';
      if (!usable(operationId)) return 'operation';
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '6s', true)", []);
        const said = await value('SELECT add_picture($1, $2, $3, $4, $5, $6::int, $7::int)', [site, actor, operationId as string, label, `data:${seen.type};base64,${bytes.toString('base64')}`, String(seen.width), String(seen.height)]) ?? '';
        if (said === 'denied' || said === 'mismatch') return said;
        const [, id] = /^(?:new|again) (\S+)$/.exec(said) ?? [];
        if (!id) throw new Error('add_picture gave an unexpected reply');
        return { id, label, ...(has ? { words: true as const } : {}) };
      });
    },
    /** Corrects the name, the credit and the suggested description. The picture itself never changes. */
    async correct(id: string, sent: unknown): Promise<object> {
      const { base, label, credit, alt, ...more } = Object(sent) as { [part: string]: unknown };
      const words = [label, credit, alt].map(w => typeof w === 'string' ? w.trim() : null);
      if (Object.keys(more).length || !Number.isSafeInteger(base) || words.includes(null) || words.some(w => /[\0\p{Surrogate}]/u.test(w!))) return { status: 'invalid' };
      if (!visible(words[0]!)) return { status: 'invalid', issues: { label: 'Give this a name.' } };
      return host.transact(async value => {
        await value("SELECT set_config('transaction_timeout', '5s', true)", []);
        return JSON.parse((await value('SELECT correct_picture($1, $2, $3, $4::bigint, $5::jsonb)', [site, actor, id, String(base), JSON.stringify({ label: words[0], credit: words[1], alt: words[2] })]))!);
      });
    },
  };
}
/** What is kept of a file, or why it isn’t. */
function read(bytes: Buffer): { bytes: Buffer; seen: { type: string; width: number; height: number } | Reason; has?: boolean } {
  const seen = inspect(bytes);
  if (seen === 'kind' && /^(?:\xff\xfe|\xfe\xff)/.test(bytes.toString('latin1', 0, 2)) && /<svg[\s>]/i.test(bytes.toString('latin1', 0, 20_000).replaceAll('\0', ''))) return { bytes, seen: 'svg-encoding' };
  if (seen !== 'svg') return { bytes, seen };
  if (bytes.length > SENT) return { bytes, seen: 'too-large' };
  const is = drawing(bytes);
  return typeof is === 'string' ? { bytes, seen: is === 'kind' ? 'kind' : `svg-${is}` } : { bytes: is.bytes, seen: { type: 'image/svg+xml', width: is.width, height: is.height }, has: is.words };
}
/** Something to see, on one line. */
export const visible = (text: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(text) && !/[\p{Cc}\p{Zl}\p{Zp}\p{Surrogate}]/u.test(text);

export interface Asked { method: string | undefined; path: string; query: URLSearchParams; /** The body, or null if there is more than this. */ bytes(limit: number): Promise<Buffer | null>; json(): Promise<unknown> }
/** Answers the list, a new picture and corrected words. Null for any other address. One picture’s bytes are `picture`’s in gateway.ts. */
export async function askPictures(pictures: ReturnType<typeof picturesOf>, { method, path, query, bytes, json }: Asked): Promise<{ status: number; answer: unknown } | null> {
  const id = path === PICTURES ? '' : /^\/api\/pictures\/([\w-]{1,100})$/.exec(path)?.[1];
  if (method === 'GET' && id === '') return { status: 200, answer: await pictures.list() };
  if (id === undefined || method !== 'POST') return null;
  if (id) return { status: 200, answer: await pictures.correct(id, await json()) };
  const file = await bytes(SENT), made = file ? await pictures.add(file, query.get('name'), query.get('operationId')) : 'too-large';
  if (typeof made !== 'string') return { status: 201, answer: made };
  const message = made in REASONS || made.startsWith('svg-') ? words(made as Reason) : undefined;
  return { status: made === 'denied' ? 403 : made === 'mismatch' ? 409 : made === 'too-large' ? 413 : 422, answer: { error: made, ...(message ? { message } : {}) } };
}
