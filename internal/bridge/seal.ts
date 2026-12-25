// How a secret is closed so that only one stage’s Bridge can open it. This very file runs in the browser and in Node, so it uses nothing but WebCrypto:
// a new AES-256-GCM key for each value, and that key sealed with the stage’s RSA-OAEP key (3072 bits, SHA-256).

/** What a value is for. It is sealed along, so one that was moved to another place doesn’t open there. */
export interface Bound {
  installation: string; stage: string; plugin: string; name: string;
  /** Names where it goes and how it is used: `digestOf` in need.ts. So whoever has the admin’s server later can’t have it sent somewhere else. */
  use: string;
}
/** Both halves as text, in the forms WebCrypto reads back. */
export interface SealingPair { private: string; public: string }

const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' } as const;
/** Every value is filled up to this many bytes, so what is sealed doesn’t say how long it was. Two of them hold the length. */
const SIZE = 4096;
export const LONGEST = SIZE - 2, SHORTEST = 8;
/** The sealed key, a number used once and the sealed value. Their lengths are always the same. */
export const SEALED = /^v1\.[\w-]{512}\.[\w-]{16}\.[\w-]{5483}$/, SEALING_KEY = /^[\w-]{500,600}$/, FINGERPRINT = /^[0-9a-f]{64}$/;

type Bytes = Uint8Array<ArrayBuffer>;
const text = (bytes: Bytes) => { let all = ''; for (const b of bytes) all += String.fromCharCode(b); return btoa(all).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''); };
const bytes = (given: string): Bytes => Uint8Array.from(atob(given.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const about = ({ installation, stage, plugin, name, use }: Bound) => new TextEncoder().encode(JSON.stringify(['wiblet secret', 1, installation, stage, plugin, name, use]));

/** Whether this place can seal at all. A browser does it only over HTTPS and on the computer itself. */
export const canSeal = (): boolean => typeof globalThis.crypto?.subtle?.encrypt === 'function';

export async function newSealingPair(): Promise<SealingPair> {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  return { private: text(new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))), public: text(new Uint8Array(await crypto.subtle.exportKey('spki', publicKey))) };
}

/** For whoever has a stage’s public key. Nobody without the private one can open it again, not even who sealed it. */
export async function seal(publicKey: string, value: string, bound: Bound): Promise<string> {
  const said = new TextEncoder().encode(value), full = new Uint8Array(SIZE), key = crypto.getRandomValues(new Uint8Array(32)), once = crypto.getRandomValues(new Uint8Array(12)), of = about(bound);
  if (said.length > LONGEST) throw new RangeError('too long to be sealed');
  try {
    new DataView(full.buffer).setUint16(0, said.length); full.set(said, 2);
    const to = await crypto.subtle.importKey('spki', bytes(publicKey), RSA, false, ['encrypt']), by = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: once, additionalData: of }, by, full), lock = await crypto.subtle.encrypt({ name: 'RSA-OAEP', label: of }, to, key);
    return `v1.${text(new Uint8Array(lock))}.${text(once)}.${text(new Uint8Array(box))}`;
  } finally { said.fill(0); full.fill(0); key.fill(0); }
}

/** The value, or null if it was sealed for another key or another place, or was changed. Fill it with zeros after use. */
export async function unseal(privateKey: string, sealed: string, bound: Bound): Promise<Bytes | null> {
  if (!SEALED.test(sealed)) return null;
  const [, lock = '', once = '', box = ''] = sealed.split('.'), of = about(bound);
  try {
    const mine = await crypto.subtle.importKey('pkcs8', bytes(privateKey), RSA, false, ['decrypt']);
    const key = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP', label: of }, mine, bytes(lock))), by = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    key.fill(0);
    const full = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(once), additionalData: of }, by, bytes(box))), size = new DataView(full.buffer).getUint16(0), said = full.slice(2, 2 + size);
    full.fill(0);
    return size <= LONGEST ? said : null;
  } catch { return null; }
}

/** SHA-256 of the public key. It names the key that a value was sealed with. */
export async function fingerprintOf(publicKey: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(publicKey)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** In groups of four, for people. */
export const grouped = (fingerprint: string) => fingerprint.replace(/.{4}(?=.)/g, '$& ');
