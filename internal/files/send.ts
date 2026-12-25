import type { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// What a browser is told about a file that it gets, by whichever program sends it.

/** Sends it to someone who may leave at any moment, also before the first byte. The file is closed either way. */
export async function pour(from: Readable, to: Writable): Promise<void> {
  try { await pipeline(from, to); } catch (error) {
    from.destroy();
    if (!/^(?:ERR_STREAM_(?:PREMATURE_CLOSE|UNABLE_TO_PIPE|DESTROYED)|ECONNRESET|EPIPE)$/.test(String((error as NodeJS.ErrnoException).code))) throw error;
  }
}

/** What a download is called, for a `Content-Disposition` header. The name is a person's words, so nothing in it can end the header, name a folder or hide the ending. */
export function named(how: 'inline' | 'attachment', label: string, ending: string): string {
  const plain = label.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}\p{Surrogate}/\\:*?"<>|]/gu, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 150).replace(/\p{Surrogate}$/u, '').trim() || 'document';
  // The ending is said once, whatever the person called it.
  const whole = `${plain.toLowerCase().endsWith(`.${ending}`) ? plain.slice(0, -ending.length - 1).trim() || 'document' : plain}.${ending}`;
  return `${how}; filename="${whole.replace(/[^\x20-\x7e]|%/g, '_')}"; filename*=UTF-8''${encodeURIComponent(whole).replace(/['()*!]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** The last part of the address of a file: its name in letters that every address may have, so that a link says what it leads to. */
export const addressed = (label: string, ending: string): string => {
  const plain = (label.toLowerCase().endsWith(`.${ending}`) ? label.slice(0, -ending.length - 1) : label).normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 80).replace(/^-|-$/g, '');
  return `${plain || 'document'}.${ending}`;
};

/** The part of a file that a `Range` header asks for, both ends counted from 0. `null` is all of it: there is no such header, or one that nobody has to follow. `none` is outside the file. */
export function partOf(asked: string | undefined, size: number): { first: number; last: number } | null | 'none' {
  const [, from, to] = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(asked?.trim() ?? '') ?? [];
  if (from === undefined || to === undefined || !from && !to || from && to && Number(from) > Number(to)) return null;
  const first = from ? Number(from) : Math.max(0, size - Number(to)), last = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return first >= size || !from && Number(to) === 0 ? 'none' : { first, last };
}
