import { same, type Body, type DraftSession } from '../src/index.ts';
import type { SiteContent } from './connection.ts';

// What someone types in one tab, for a full screen preview they have open in another. It never leaves this browser, and only that
// person’s tabs have the name it goes by. A tab that hears it shows it, and stores nothing.

/** One entry as it is on the screen of the tab called `from`. */
export interface Screened { from: string; entry: string; revision: number; body: Body; unsaved: string[] }
type Said = { ask: true } | { gone: string } | { on: Screened };
/** The part of a `BroadcastChannel` that is used. */
export interface Channel { postMessage(m: unknown): void; close(): void; onmessage: ((e: { data: unknown }) => void) | null }
type Open = (name: string) => Channel | null;
const web: Open = name => typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name) as unknown as Channel;
const named = (person: string) => `wiblet:screen:${person}`;

const plain = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScreened = (v: unknown): v is Screened => plain(v) && typeof v.from === 'string' && typeof v.entry === 'string' && Number.isInteger(v.revision) && plain(v.body) && Array.isArray(v.unsaved);

/** Tells this person’s other tabs what is on this screen, at each change and whenever one asks. Call what it gives when the entry closes. */
export function tellOthers(person: string, entry: string, session: Pick<DraftSession, 'get' | 'subscribe'>, open: Open = web): () => void {
  const channel = open(named(person)), from = crypto.randomUUID();
  if (!channel) return () => {};
  let there = false;
  const say = (m: Said) => channel.postMessage(m), gone = () => { if (there) say({ gone: from }); there = false; };
  const tell = () => {
    const { phase, body, revision, unsaved } = session.get();
    if (phase === 'loading' || phase === 'unavailable' || phase === 'denied' || phase === 'missing') return gone();
    there = true; say({ on: { from, entry, revision, body, unsaved } });
  };
  channel.onmessage = e => { if (plain(e.data) && e.data.ask) tell(); };
  const stop = session.subscribe(tell);
  // A page that comes back from the browser’s memory is asked again like any other.
  if (typeof addEventListener === 'function') addEventListener('pagehide', gone);
  tell();
  return () => { stop(); gone(); if (typeof removeEventListener === 'function') removeEventListener('pagehide', gone); channel.close(); };
}

/** What this person’s other tabs have on their screens. */
export class Elsewhere {
  readonly #channel: Channel | null;
  readonly #told: () => void;
  readonly #on = new Map<string, { is: Screened; round: number }>();
  #round = 0;
  #count = 0;
  /** `told` runs at each change. */
  constructor(person: string, told: () => void, open: Open = web) {
    this.#told = told; this.#channel = open(named(person));
    if (this.#channel) this.#channel.onmessage = e => this.#hear(e.data);
    this.#say({ ask: true });
  }
  /** Goes up at each change. */
  count = () => this.#count;
  /** Asks who is still there. A tab that has said nothing since it was last asked is gone, however it went. */
  ask(): void {
    const left = [...this.#on].filter(([, { round }]) => round < this.#round);
    for (const [from] of left) this.#on.delete(from);
    this.#round++; this.#say({ ask: true });
    if (left.length) this.#changed();
  }
  /** Whether a tab has saved something that `content` doesn’t have yet. */
  ahead = (content: Pick<SiteContent, 'entries'>): boolean => [...this.#on.values()].some(({ is }) => is.revision > (content.entries[is.entry]?.revision ?? -1));
  /** The content as those tabs have it. A field that isn’t in what the server gave here stays out, whatever a tab says. So does `except`, which is open here, and whose draft says what it has. */
  over<C extends Pick<SiteContent, 'entries'>>(content: C, except: string | null = null): C {
    let entries = content.entries;
    for (const { is } of this.#on.values()) {
      const stored = entries[is.entry], first = content.entries[is.entry];
      if (!stored || !first || is.entry === except) continue;
      const newer = Object.keys(stored.body).filter(f => Object.hasOwn(is.body, f) && (is.revision > first.revision || is.unsaved.includes(f)) && !same(is.body[f], stored.body[f]));
      if (newer.length) entries = { ...entries, [is.entry]: { ...stored, body: { ...stored.body, ...Object.fromEntries(newer.map(f => [f, is.body[f]!])) } } };
    }
    return entries === content.entries ? content : { ...content, entries };
  }
  close(): void { this.#channel?.close(); this.#on.clear(); }
  #say(m: Said): void { this.#channel?.postMessage(m); }
  #changed(): void { this.#count++; this.#told(); }
  #hear(m: unknown): void {
    if (!plain(m)) return;
    if (typeof m.gone === 'string') { if (this.#on.delete(m.gone)) this.#changed(); return; }
    const { on } = m;
    if (!isScreened(on)) return;
    const had = this.#on.get(on.from), news = !had || had.is.entry !== on.entry || had.is.revision !== on.revision || !same(had.is.body, on.body) || !same(had.is.unsaved, on.unsaved);
    // The one that changed last goes over the others.
    if (news) this.#on.delete(on.from);
    this.#on.set(on.from, { is: on, round: this.#round });
    if (news) this.#changed();
  }
}
