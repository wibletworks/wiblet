import { canonical, sha256 } from '../publishing/delivery.ts';

// What a plugin, or the site’s own live code, says about a secret it can’t do without. An owner sees this and allows it. Nothing here is a value.

/** How a request carries it. */
export type As = 'bearer' | { basic: /** The user that goes with this password. */ string } | { header: string };
export interface Mac { hash: 'sha256' | 'sha512'; as: 'hex' | 'base64' }
export interface Need {
  /** The plugin’s ID, or `site` for the site’s own live code. */
  plugin: string; /** What people call it, such as Mail. */ of: string;
  name: string; /** What people call this one, such as API key. */ title: string;
  /** What it is for, as an end to “It is for”. */
  for: string;
  /** The plugin can do without. Then only what needs it is off. */
  optional?: true;
  /** How the service’s keys for testing begin. */
  test?: string;
  /** Requests to these addresses, and to no other. One that ends with a / stands for everything under it. `try` is one of them, which answers well only to the right key. */
  call?: { as: As; to: string[]; try?: string };
  /** What we sign for the service. */
  signs?: Mac;
  /** What the service signs for us. */
  checks?: Mac;
}
export const ID = /^[a-z][a-z0-9-]{0,40}$/, HEADER = /^[a-z][a-z0-9-]{1,60}$/;
/** Of the connection itself, or with a meaning that a service or a program on the way would act on. */
const NOT_OURS = /^(host|connection|content-|transfer-|accept-encoding|te$|trailer|upgrade|expect|proxy-|cookie|keep-alive|date|via)/;
export const mayBeHeader = (name: string) => HEADER.test(name) && !NOT_OURS.test(name);

/** An address that a request may go to, without anything that could be read in two ways. Null for any other. */
export function addressOf(given: unknown): URL | null {
  if (typeof given !== 'string' || given.length > 2000 || !/^https:\/\/[^\s\\]+$/.test(given) || !URL.canParse(given)) return null;
  const url = new URL(given);
  return !/^([a-z0-9.-]+|\[[0-9a-f:.]+\])$/.test(url.hostname) || url.username || url.password || url.hash || given.includes('#') || !isPlain(url.pathname) ? null : url;
}
/**
 * Whether every service reads this path as we do. One could take an encoded slash or dot for a real one, leave out what is behind a `;`, end at a zero, or
 * decode twice, and so get out of the part that was allowed.
 */
function isPlain(path: string): boolean {
  if (/%(25)*(2f|5c|2e)|\/\//i.test(path)) return false;
  const slashes = path.split('/').length;
  for (let turn = 0, now = path; turn < 5; turn++) {
    let read: string;
    try { read = decodeURIComponent(now); } catch { return turn > 0; } // A percent sign that stands for itself, once it has been read.
    const same = read.normalize('NFKC');
    if (/[\p{Cc}\\]/u.test(same) || same.split('/').length !== slashes || same.split('/').some(part => /^\.{1,2}(;|$)/.test(part))) return false;
    if (same === now) return true;
    now = same;
  }
  return false; // Still changing. A service might decode another layer.
}
/** Whether a request to this address was allowed. */
export const goesTo = (url: URL, to: string[]) => to.some(allowed => { const a = new URL(allowed); return url.origin === a.origin && (a.pathname.endsWith('/') ? url.pathname.startsWith(a.pathname) : url.pathname === a.pathname); });

const words = (v: unknown, most: number): v is string => typeof v === 'string' && v.trim() === v && v !== '' && v.length <= most && !/\p{C}/u.test(v);
const only = (v: unknown, ...keys: string[]): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k));
const isMac = (v: unknown) => only(v, 'hash', 'as') && (v.hash === 'sha256' || v.hash === 'sha512') && (v.as === 'hex' || v.as === 'base64');
const isAs = (v: unknown) => v === 'bearer' || only(v, 'basic') && words(v.basic, 200) && !v.basic.includes(':') || only(v, 'header') && typeof v.header === 'string' && mayBeHeader(v.header);
/** What an address may be allowed as: whole, on its own, and without a question that would be compared with nothing. */
const isAllowed = (v: unknown) => { const url = addressOf(v); return url !== null && url.href === v && !url.search; };
function isCall(v: unknown): boolean {
  if (!only(v, 'as', 'to', 'try') || !isAs(v.as) || !Array.isArray(v.to) || !v.to.length || v.to.length > 20 || !v.to.every(isAllowed)) return false;
  const first = v.try === undefined ? null : addressOf(v.try);
  return v.try === undefined || first !== null && goesTo(first, v.to as string[]);
}
/** Whether it is one, whole and with nothing more in it. Asked by whoever keeps it, wherever it came from. */
export function isNeed(v: unknown): v is Need {
  return only(v, 'plugin', 'of', 'name', 'title', 'for', 'optional', 'test', 'call', 'signs', 'checks') && [v.plugin, v.name].every(id => typeof id === 'string' && ID.test(id)) && words(v.of, 60) && words(v.title, 60) && words(v.for, 300)
    && (v.optional === undefined || v.optional === true) && (v.test === undefined || words(v.test, 40)) && (v.call !== undefined || v.signs !== undefined || v.checks !== undefined)
    && (v.call === undefined || isCall(v.call)) && (v.signs === undefined || isMac(v.signs)) && (v.checks === undefined || isMac(v.checks));
}
/** Names what can be done with the secret. It is sealed along with a value, and a yes to one thing is no yes to another. Other words for the same thing change nothing. */
export const digestOf = ({ plugin, name, call, signs, checks }: Need) => sha256(canonical({ plugin, name, call, signs, checks }));

/** For each connection that is on, whose key it uses and what each of its secrets is for now, by digest. One that isn’t in here is off. The admin says it with [the policy](../../apps/bridge/README.md#asking-it). */
export interface Connections { [plugin: string]: { as: 'separate' | 'same'; needs: { [name: string]: string } } }
export const areConnections = (v: unknown): v is Connections => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(v).every(([plugin, c]) => ID.test(plugin) && only(c, 'as', 'needs') && c.as === 'separate'
  && typeof c.needs === 'object' && c.needs !== null && Object.entries(c.needs).every(([name, digest]) => ID.test(name) && typeof digest === 'string' && /^[0-9a-f]{64}$/.test(digest)));

/** Who asked for something, as the admin knows them. */
export interface By { id: string; name: string }
/** What a stage’s Bridge says of one secret. Never the value, how long it is, how it ends or a digest of it. */
export interface Held {
  plugin: string; name: string;
  /** What an owner said yes to last, by digest, and its addresses. Only one that the server supplies goes by it. */
  allowed: string | null; to: string[];
  /** The one that is used. `again`: it was sealed for a key that is gone. */
  now: Typed & { again?: true } | null;
  /** A newer one that isn’t used, because the service refused it or hasn’t been asked. */
  next: Typed | null;
  /** Until when the one before is still believed, in what the service signs. */
  before: string | null;
  /** The server supplies it, so what was typed doesn’t count. */
  file: 'fine' | 'unusable' | null;
  /** The day of its last use. */
  used: string | null;
}
export interface Typed {
  /** One entry at one destination. Old shared entries can be removed but cannot be used. */
  typing: string; state: 'works' | 'refused' | 'untried'; shared: boolean; by: string; at: string;
  /** What it was typed for, by digest, and the addresses in that. It opens for nothing else. */
  use: string; to: string[];
}
export type Did = 'allowed' | 'typed' | 'works' | 'refused' | 'untried' | 'replaced' | 'removed' | 'same' | 'other' | 'echoed' | 'file' | 'no-file';
export interface Line { id: number; at: string; plugin: string; name: string; what: Did; by: string | null }

/** What a person chose for one connection on one stage. */
export type Uses = 'separate' | 'same' | 'off';
/** What the screen gets of one stage for one secret. */
export interface AtStage {
  /** Names what a yes would be to. */
  digest: string; to: string[]; tries: boolean; checks: boolean; signing?: true;
  /** Only letters, digits and signs without accents or spaces can go where it is sent. */
  plain: boolean;
  /** What the stage’s Bridge has, or null if it can’t be asked. */
  held: Held | null;
  waiting: Waits | null;
}
/** What a stage hasn’t done yet. `why` is what went wrong with it so far. `undone` never will be, because of `why`. */
export interface Waits { what: 'put' | 'remove' | 'undone'; why: string | null; by: string; at: string }
export interface Seen {
  status: 'ok'; installation: string;
  /** `key` is what to seal with, from when the stage was last reached. `trouble` is a word for why one that is there can’t be used. */
  stages: { id: string; label: string; reached: boolean; trouble: string | null; key: string | null; epoch: number | null }[];
  needs: (Pick<Need, 'plugin' | 'of' | 'name' | 'title' | 'for' | 'optional' | 'test'> & { at: { [stage: string]: AtStage } })[];
  uses: { [plugin: string]: { [stage: string]: Uses } };
  /** What a stage still has, although nothing there needs it any more. */
  kept: { stage: string; plugin: string; of: string; name: string; title: string; waiting: Waits | null }[];
  /** The newest first. `what` is `use` for a change of whose key it uses. */
  record: { id: string; at: string; by: string | null; stage: string; plugin: string; name: string | null; what: string; uses?: Uses }[];
}
