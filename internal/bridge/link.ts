import { createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual, verify } from 'node:crypto';
import { request } from 'node:http';
import { canonical } from '../publishing/delivery.ts';

// How the admin and one stage's Bridge talk. The admin asks, always. Each side has a key pair of its own (Ed25519) and the
// other's public half, so whatever carries the words between them can neither change nor invent any.

/** Both halves as text, in the forms Node reads back. */
export interface Pair { private: string; public: string }
export function newPair(): Pair {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { private: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'), public: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url') };
}
export const newOnce = () => randomBytes(18).toString('base64url');

/** The word keeps an answer from ever passing for a question. */
type Word = 'ask' | 'answer';
const words = (word: Word, text: string) => Buffer.from(`wiblet bridge ${word}\n${text}`);
export const signed = (key: Pair, word: Word, text: string) => sign(null, words(word, text), createPrivateKey({ key: Buffer.from(key.private, 'base64url'), format: 'der', type: 'pkcs8' })).toString('base64url');
export function isFrom(publicKey: string, word: Word, text: string, signature: unknown): boolean {
  if (typeof signature !== 'string') return false;
  try { return verify(null, words(word, text), createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' }), Buffer.from(signature, 'base64url')); } catch { return false; }
}

/** What each shows the other once, to prove that it has the same single-use token. The token itself is never sent. */
export const proof = (token: string, who: 'admin' | 'bridge', said: object) => createHmac('sha256', token).update(`${who}\n${canonical(said)}`).digest('base64url');
export const proves = (given: unknown, wants: string) => typeof given === 'string' && given.length === wants.length && timingSafeEqual(Buffer.from(given), Buffer.from(wants));

export interface Ask { format: 1; stage: string; epoch: number; /** From the Bridge, so that only its own clock counts. */ moment: string; once: string; call: string; given: unknown }
export type Answer = { format: 1; once: string; moment: string } & ({ value: unknown } | { refused: string; says: string });
export const SIGNATURE = 'x-wiblet-signature', MOST = 1_000_000;

/** `refused` is a word for a program. The message is for a person. */
export class Refusal extends Error {
  refused: string;
  constructor(refused: string, says: string) { super(says); this.refused = refused; }
}
/** Nobody answered, or what answered isn't this Bridge. What was asked may have happened all the same. */
export class NoAnswer extends Error {}

/** One request to a socket in a folder. No port, so nothing but those who share the folder can get there. */
export function post(socket: string, path: string, text: string, headers: Record<string, string> = {}, wait = 5000): Promise<{ status: number; text: string; signature: string | undefined }> {
  return new Promise((ok, no) => {
    const failed = (why: string) => no(new NoAnswer(why));
    const asked = request({ socketPath: socket, path, method: 'POST', headers: { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, answer => {
      const parts: Buffer[] = []; let size = 0;
      answer.on('data', (part: Buffer) => { if ((size += part.length) > 32 * MOST) asked.destroy(new Error('too long')); else parts.push(part); });
      answer.on('end', () => ok({ status: answer.statusCode!, text: Buffer.concat(parts).toString(), signature: answer.headers[SIGNATURE] as string | undefined }));
      answer.on('error', error => failed(error.message));
    });
    const timer = setTimeout(() => asked.destroy(new Error('no answer in time')), wait);
    asked.on('close', () => clearTimeout(timer)).on('error', (error: NodeJS.ErrnoException) => failed(error.code ?? error.message)).end(text);
  });
}

/** What the admin knows of the Bridge it is paired with. */
export interface Paired { stage: string; epoch: number; key: Pair; bridge: string }
/** Asks one paired Bridge. Nothing it says counts unless it is signed, and answers this very question. */
export function asking(socket: string, { stage, epoch, key, bridge }: Paired) {
  let moment = '';
  return async function ask<T = unknown>(call: string, given: unknown = null, wait?: number): Promise<T> {
    for (let again = false; ; again = true) {
      const once = newOnce(), text = JSON.stringify({ format: 1, stage, epoch, moment, once, call, given } satisfies Ask);
      const said = await post(socket, '/ask', text, { [SIGNATURE]: signed(key, 'ask', text) }, wait);
      if (!isFrom(bridge, 'answer', said.text, said.signature)) throw new NoAnswer('what answered isn’t this Bridge');
      const answer = JSON.parse(said.text) as Answer;
      if (answer.once !== once) throw new NoAnswer('that answers something else');
      moment = answer.moment;
      if (!('refused' in answer)) return answer.value as T;
      // It ran out, or the Bridge has started again. That alone was never carried out, so asking again is safe.
      if (answer.refused !== 'moment' || again) throw new Refusal(answer.refused, answer.says);
    }
  };
}
