import { catalogueOf, type ComponentCatalogue } from '../../src/components.ts';
import type { ChoiceState } from '../../src/choice-lists.ts';
import type { Body, DrawnCollection, Occurrence, PageLink } from '../../src/contracts.ts';
import type { Collection, SiteContent } from '../connection.ts';
import type { Around, Everything, Facts, SitePreviewOptions, Why } from '../site-preview.ts';
import { entriesOf } from '../site-preview.ts';
import { aroundIn, drawingIn, factsIn, Odd, showingIn, siteIn, type Drawing } from './answers.ts';
import type { Answer } from './inside.ts';
import type { Named, Seen } from './template.ts';
import type { Entry, Fact, Leave, Now, Question, Work, Works } from './works.ts';

/** One end of a line to a place where the site’s code runs. */
export interface Line { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; close(): void }
/** Makes such a place. It says once that it is there, or that it can’t be. What is given back takes it away with whatever still runs in it. `in-frame.ts` is the real one. */
export type Open = (on: { here(line: Line): void; failed(): void }) => () => void;

/** The site’s code stopped, or gave something else than it was asked for. */
export class Stopped extends Error {}
/**
 * It was still at it when its time was up. `stuck` tells whoever shows a page that this one took that long. `fact` is which of the facts that were asked for it
 * was at, by its place among them. `left`: it was at a page that is left out from now on, so asking once more can lead further. `listing`: it had not even
 * listed the site’s pages.
 */
export class NoAnswer extends Error {
  readonly stuck: boolean; readonly fact: number | undefined; readonly left: boolean; readonly listing: boolean;
  constructor(message: string, stuck = false, { fact, left = false, listing = false }: { fact?: number | undefined; left?: boolean; listing?: boolean } = {}) { super(message); this.stuck = stuck; this.fact = fact; this.left = left; this.listing = listing; }
}
/** There is no place for it to run in now. */
export class NoPlace extends NoAnswer {}
/**
 * In milliseconds: for one question, for the place to be there with the code in it, and until another is tried where there was none. Until that one is there, every question is refused at once. `rest`: a page
 * that didn’t end is left alone for so long, and twice as long if it does it again. */
export const LIMITS = { answer: 5000, start: 15_000, again: 10_000, rest: 600_000 };

type How = { of?: string | undefined; off?: string | undefined; strict?: true; still?: (() => boolean) | undefined };
type Given = Pick<SitePreviewOptions, 'collections' | 'content'>;
/** `soon` is for a page that someone waits for. The rest is worked out when there is none. */
interface Job { work: Work; given: () => Works[Work][0]; soon: boolean; still?: (() => boolean) | undefined; /** The question in words, to know it by. */ key(): string; /** The page it is about, if it is about one. */ path?: string | undefined; ok(v: unknown): void; no(e: Error): void }
interface Place { line: Line | null; ready: boolean; end(): void; /** What it has been told, by number and in the order of use, and of which pictures of which screen. */ told: Map<number, true>; pictures: Set<string>; timer?: ReturnType<typeof setTimeout> | undefined; n: number; /** What it says that it is doing. Null before it says anything. */ now: Now | null }
const AGAIN = 'it had no answer to that before';
/** So many sites and lists are kept in there. */
const KEEP = 6;
/** Once so many pages didn’t end, no more are tried where it is only looked for something: each costs whoever types a wait. */
const ENOUGH = 3;
/** A number that nobody can know before it is used. An answer that was sent ahead of its question would otherwise count. */
const unknown = () => { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); return a! * 2 ** 20 + (b! >>> 12) + 1; };
/** Pages that didn’t end, each until when it is left out. One that somebody has seen end since is tried again at once, but only the first time. */
class Slow {
  readonly #all = new Map<string, { times: number; until: number }>(); readonly #rest: number;
  constructor(rest: number) { this.#rest = rest; }
  /** Whether that is news. */
  add(path: string): boolean { if (this.has(path)) return false; const times = (this.#all.get(path)?.times ?? 0) + 1; this.#all.set(path, { times, until: performance.now() + this.#rest * 2 ** (times - 1) }); return true; }
  ended(path: string) { const was = this.#all.get(path); if (was?.times === 1) was.until = 0; }
  has(path: string) { return (this.#all.get(path)?.until ?? 0) > performance.now(); }
  get out(): string[] { return [...this.#all.keys()].filter(path => this.has(path)); }
}

/** What the admin asks of the site’s own code, wherever that runs. */
export interface SiteCode {
  readonly draws?: DrawnCollection[] | undefined;
  subscribe(l: () => void): () => void;
  /** Goes up whenever more is known of a site. */
  count(): number;
  /** There is no place now where it could run, which is no fault of its own. It is tried again by itself. */
  away(): boolean;
  /** Everything on the site. Undefined until it is known, and null when there is none: the code stops while it lists its pages, which only its developer can mend, or it is `away`. */
  whole(collections: Collection[], content: SiteContent): Everything | null | undefined;
  /** The site around one entry. Undefined until it is known, and null when it can’t be. */
  around(collections: Collection[], content: SiteContent, entry: Entry): Around | null | undefined;
  /** What it says of its components. Undefined until that is known, and null when there are none or it can’t be said. */
  components(): ComponentCatalogue | null | undefined;
  /** Which of these pages show a field of this entry, with what is in its draft. */
  showing(given: Given, entry: Entry, fieldId: string, body: Body, paths: string[], still?: () => boolean): Promise<string[]>;
  /** One page with a draft in it. Null, with `strict`, where the site has none. */
  page(o: SitePreviewOptions, path: string, body: Body, how: How): Promise<Drawn | 'needs a template' | null>;
  /** One page to look at. */
  look(o: Pick<SitePreviewOptions, 'collections' | 'content' | 'pictures'>, path: string, as: 'visitor' | 'editor', how: How): Promise<Drawn | 'needs a template'>;
}
type Drawn = { html: string; occurrences: Occurrence[]; pictures: { [standIn: string]: string } };

/**
 * The site’s own code, which never runs in the admin’s page. This asks it, one question at a time, and looks at every answer. A page that never ends is
 * stopped with the place it runs in, and the next question gets a new one. Whoever drew a page before still has it on screen.
 */
export class WalledCode implements SiteCode {
  readonly #code: string; readonly #open: Open; readonly #limits: typeof LIMITS;
  #jobs: Job[] = []; #now: Job | null = null; #place: Place | null = null; #over = false;
  /** What goes by a number, and what the question that is being written needs of that. */
  readonly #numbers = new WeakMap<object, number>(); #named = 0; #needs = new Map<number, () => object>();
  /** For each state of the site the newest two, because its fields are read again and again, and a page can still be drawn with the ones before. */
  readonly #sites = new WeakMap<object, Whole[]>();
  /** What each entry is being asked about with. An older state of the site is of no use any more. */
  readonly #newest = new Map<string, SiteContent>();
  /** The pictures of each screen: a number for them, and those that pages have shown and that weren’t there yet. */
  readonly #albums = new WeakMap<object, { n: number; lacking: Set<string> }>();
  /** Questions that had no answer. They aren’t asked again in the same words. */
  readonly #hung = new Set<string>();
  /** Pages that didn’t end while something was looked for, on the site as it is and with invented entries. */
  readonly #slow: { real: Slow; tried: Slow };
  /** The code can’t even be loaded. */
  #useless: Error | null = null;
  /** There is no place for it, until one is there again. Then all of these ask once more. */
  #away: Error | null = null; readonly #without = new Set<Whole>(); #again: ReturnType<typeof setTimeout> | undefined;
  /** It is the same for as long as this code is here. */
  #components: ComponentCatalogue | null | undefined; #listing = false;
  readonly #listeners = new Set<() => void>(); #count = 0;

  readonly draws: DrawnCollection[] | undefined;
  constructor(code: string, open: Open, limits: Partial<typeof LIMITS> = {}, draws?: DrawnCollection[]) { this.draws = draws; this.#code = code; this.#open = open; this.#limits = { ...LIMITS, ...limits }; this.#slow = { real: new Slow(this.#limits.rest), tried: new Slow(this.#limits.rest) }; this.#begin(); }

  subscribe = (l: () => void) => { this.#listeners.add(l); return () => { this.#listeners.delete(l); }; };
  count = () => this.#count;
  away = () => !!this.#away;
  #tell() { if (this.#over) return; this.#count++; for (const l of [...this.#listeners]) l(); }
  /** Whoever still waits hears that nothing comes. What the screens know stays, and nobody is told that the code stopped. */
  end(): void { this.#over = true; this.#stop(); clearTimeout(this.#again); const now = this.#now; this.#now = null; for (const j of [...now ? [now] : [], ...this.#jobs.splice(0)]) j.no(new NoAnswer('it was put away')); }

  // ---- One question after another ----
  #ask<W extends Work>(work: W, given: () => Works[W][0], { soon = false, still, path, key = () => '' }: Partial<Pick<Job, 'soon' | 'still' | 'key' | 'path'>> = {}): Promise<unknown> {
    const no = this.#useless ?? this.#away ?? (this.#over ? new NoAnswer('it was put away') : this.#hung.size && this.#hung.has(key()) ? new NoAnswer(AGAIN, true) : null);
    if (no) return Promise.reject(no);
    return new Promise((ok, no) => { this.#jobs.push({ work, given, soon, still, key, path, ok, no }); this.#next(); });
  }
  #begin(): void {
    const place: Place = { line: null, ready: false, end: () => {}, told: new Map(), pictures: new Set(), n: 0, now: null }, mine = () => this.#place === place, none = () => { if (mine() && !place.ready) this.#broken(new NoPlace('it couldn’t be started')); };
    this.#place = place;
    place.timer = setTimeout(none, this.#limits.start);
    place.end = this.#open({
      here: line => { if (!mine() || place.line) return line.close(); place.line = line; line.onmessage = ({ data }) => { if (mine()) this.#hear(place, data as Answer); }; line.postMessage({ n: 0, code: this.#code }); },
      failed: none,
    });
  }
  #stop() { const place = this.#place; this.#place = null; clearTimeout(place?.timer); place?.line?.close(); place?.end(); }
  /** This place is of no use any more. The one question that it had goes with it, or all of them if it never began. */
  #broken(why: Error) {
    const began = this.#place?.ready, now = this.#now;
    this.#stop(); this.#now = null;
    if (!began) {
      if (why instanceof Stopped) this.#useless = why; else { this.#away = why; this.#again = setTimeout(() => this.#begin(), this.#limits.again); }
      for (const j of this.#jobs.splice(0)) j.no(why);
      return this.#tell();
    }
    const key = now?.key();
    if (key) this.#hung.add(key);
    now?.no(why);
    this.#begin(); this.#next();
  }
  /** Its time is up. The page that it was at is left out from now on. */
  #late(place: Place, job: Job) {
    const { fact, path = job.path } = place.now ?? {}, slow = job.work === 'facts' && (job.given() as Works['facts'][0]).asked[fact!]?.[0] !== 'on' ? this.#slow.tried : this.#slow.real;
    this.#broken(new NoAnswer(`it had no answer within ${this.#limits.answer / 1000} seconds`, true, { fact, left: path !== undefined && slow.add(path), listing: !place.now && job.path === undefined }));
  }
  #next(): void {
    const place = this.#place;
    if (this.#now || this.#over || !this.#jobs.length || !place?.ready) return;
    const at = Math.max(0, this.#jobs.findIndex(j => j.soon)), [job] = this.#jobs.splice(at, 1) as [Job];
    if (job.still?.() === false) { job.no(new NoAnswer('nobody waits for it any more')); return this.#next(); }
    if (this.#hung.size && this.#hung.has(job.key())) { job.no(new NoAnswer(AGAIN, true)); return this.#next(); } // The same was asked twice before it was known.
    this.#now = job;
    this.#needs.clear();
    const n = place.n = unknown(), given = job.given(), things: [number, unknown][] = [], gone: number[] = [], leave: Leave = { real: this.#slow.real.out, tried: this.#slow.tried.out };
    place.now = null;
    for (const one of ['site', 'lists'] as const) { const id = (given as { site?: number; lists?: number })[one]; if (id === undefined) continue; if (!place.told.delete(id)) things.push([id, this.#needs.get(id)!()]); place.told.set(id, true); }
    for (const id of place.told.keys()) { if (place.told.size <= KEEP) break; place.told.delete(id); gone.push(id); }
    place.timer = setTimeout(() => this.#late(place, job), this.#limits.answer);
    place.line!.postMessage({ n, work: job.work, given, ...(things.length ? { things } : {}), ...(gone.length ? { gone } : {}), ...(leave.real.length || leave.tried.length ? { leave } : {}) } satisfies Question);
  }
  /** Only the answer to the one question that is out is heard, once. What it says that it is doing counts only for that one, and only if it never ends. */
  #hear(place: Place, said: Answer) {
    if (said === null || typeof said !== 'object' || said.n !== place.n || place.ready !== !!this.#now) return;
    if ('now' in said) { const { fact, path } = Object(said.now) as Now; place.now = { fact: Number.isSafeInteger(fact) ? fact : undefined, path: typeof path === 'string' && path.length <= 2000 ? path : undefined }; return; }
    const message = 'stopped' in said ? said.stopped?.message : undefined;
    const stopped = 'stopped' in said ? new Stopped(typeof message === 'string' ? message.slice(0, 2000) : 'Invalid failure message') : null, job = this.#now;
    clearTimeout(place.timer);
    if (!job) { // It is there, with the code in it.
      if (stopped || (said as { value: unknown }).value !== true) return this.#broken(stopped ?? new Stopped('it said something else'));
      place.ready = true; place.n = -1;
      if (this.#away) { this.#away = null; for (const whole of this.#without) whole.again(); this.#without.clear(); this.#tell(); }
      return this.#next();
    }
    this.#now = null; place.n = -1;
    if (stopped) job.no(stopped); else { if (job.path !== undefined) this.#slow.real.ended(job.path); job.ok((said as { value: unknown }).value); }
    this.#next();
  }
  #number(key: object, make: () => object): number {
    let n = this.#numbers.get(key);
    if (n === undefined) this.#numbers.set(key, n = ++this.#named);
    this.#needs.set(n, make);
    return n;
  }

  // ---- What is asked ----
  #whole({ collections, content }: Given): Whole {
    const all = this.#sites.get(content) ?? [], had = all.find(w => w.base.collections === collections);
    if (had && had === all[0]) return had;
    const whole: Whole = had ?? new Whole(collections, content, this.draws, (asked, alone) => this.#facts(whole, asked, alone), () => this.#tell());
    this.#sites.set(content, [whole, ...all.filter(w => w !== whole)].slice(0, 2));
    return whole;
  }
  #site(whole: Whole): number { return this.#number(whole, () => whole.base); }
  whole(collections: Collection[], content: SiteContent): Everything | null | undefined {
    const whole = this.#whole({ collections, content });
    if (!this.#over && whole.asks()) void this.#list(whole);
    return whole.all;
  }
  async #list(whole: Whole) {
    try { if (whole.endless) throw new NoAnswer(AGAIN); whole.is(siteIn(await this.#ask('site', () => ({ site: this.#site(whole) })), whole.base)); }
    catch (error) { if (!this.#over) { this.#failed(whole, error); whole.isNot(); } }
  }
  /** Where nothing was found out, because there was no place for it, it is asked again once there is. A list of pages that never ends isn’t begun again for the same site. */
  #failed(whole: Whole, error: unknown) { if (error instanceof NoPlace) this.#wait(whole); else if (error instanceof NoAnswer && error.listing) whole.endless = true; }
  /** Only the newest few, because someone can go on saving for hours without such a place. */
  #wait(whole: Whole) { this.#without.delete(whole); this.#without.add(whole); for (const old of this.#without) { if (this.#without.size <= 4) break; this.#without.delete(old); } }
  /** The answers there are now, each with its place in what was asked. None: it is worth asking again. Null: nobody can say anything now. */
  async #facts(whole: Whole, asked: Fact[], alone: boolean): Promise<[number, unknown][] | 'alone' | null> {
    const words = ([kind, id, of]: Fact) => JSON.stringify([kind, id, kind === 'why' ? whole.base.entries[id]?.body : null]), hopeless = asked.flatMap((fact, n): [number, null][] => this.#hung.has(words(fact)) || (fact[0] === 'on' ? this.#slow.real.has(fact[1]) : fact[0] === 'shows' && this.#slow.tried.out.length >= ENOUGH) ? [[n, null]] : []);
    if (hopeless.length) return hopeless;
    const some = alone ? asked.slice(0, 1) : asked;
    try { return factsIn(await this.#ask('facts', () => ({ site: this.#site(whole), asked: some })), some, whole.base).map((v, n) => [n, v]); }
    catch (error) {
      if (this.#over) return null;
      if (error instanceof NoPlace) { this.#wait(whole); return null; }
      const stuck = error instanceof NoAnswer && error.stuck, at = stuck && some[error.fact ?? -1] ? error.fact! : some.length === 1 ? 0 : undefined;
      if (stuck && error.left) return [];
      if (at === undefined) return 'alone';
      if (stuck) this.#hung.add(words(some[at]!));
      return [[at, null]];
    }
  }
  around(collections: Collection[], content: SiteContent, entry: Entry): Around | null | undefined {
    const whole = this.#whole({ collections, content }), { rounds } = whole, key = JSON.stringify([entry.id, entry.collection]);
    if (!rounds.has(key) && !this.#over) {
      const still = () => this.#newest.get(key) === content;
      this.#newest.set(key, content); rounds.set(key, undefined);
      void this.#round(whole, entry, still).then(r => { if (this.#over) return; if (still()) { this.#newest.delete(key); rounds.set(key, r); } else rounds.delete(key); this.#tell(); });
    }
    return rounds.get(key);
  }
  async #round(whole: Whole, entry: Entry, still: () => boolean): Promise<Around | null> {
    for (const words = `without ${entry.id}`;;) {
      // Pages that never end don’t take the others with them. After a few of those, where it shows isn’t looked for any more.
      const plain = this.#slow.real.out.length >= ENOUGH || this.#hung.has(words);
      try {
        if (whole.endless) return null;
        const { links, ...r } = aroundIn(await this.#ask('around', () => ({ site: this.#site(whole), entry, plain }), { still }), whole.base);
        if (links) return { ...r, links };
      } catch (error) {
        if (!still()) return null;
        // Looking for where it shows takes the site without it too, and even listing that one’s pages can be what never ends.
        if (error instanceof NoAnswer && error.stuck && !error.listing && !plain) { if (!error.left) this.#hung.add(words); continue; }
        this.#failed(whole, error); return null;
      }
    }
  }
  components(): ComponentCatalogue | null | undefined {
    if (this.#components === undefined && !this.#listing && !this.#over) {
      this.#listing = true;
      // Where there was no place for it, whoever shows it asks again once there is one, as they do for the site.
      this.#ask('components', () => ({}), { key: () => 'components' }).then(catalogueOf, error => error instanceof NoPlace ? undefined : null).then(found => { this.#listing = false; if (found === undefined || this.#over) return; this.#components = found; this.#tell(); });
    }
    return this.#components;
  }
  async showing(given: Given, entry: Entry, fieldId: string, body: Body, paths: string[], still?: () => boolean): Promise<string[]> {
    const all: string[] = [], whole = this.#whole(given);
    for (let from: number | null = 0; from !== null && paths.length;) {
      const at: number = from, { found, next } = showingIn(await this.#ask('showing', () => ({ site: this.#site(whole), entry, fieldId, body, paths, from: at }), { still, key: () => JSON.stringify(['showing', this.#site(whole), entry, fieldId, body, at]) }), paths, at);
      all.push(...found); from = next;
    }
    return all;
  }
  page(o: SitePreviewOptions, path: string, body: Body, { off, of, strict, still }: How) {
    const { collections, entry, lists, pictures } = o, whole = this.#whole(o), entries = { ...whole.base.entries, [entry.id]: { collection: entry.collection, body } };
    return this.#drawn(o, 'page', path, (album, pictures) => ({ site: this.#site(whole), off, of, strict, entry, path, body, lists: this.#listsOf(lists, o.pictures), album, pictures }), { entries, collections }, () => JSON.stringify(['page', this.#site(whole), off, of, entry, path, body]), still,
      standIn => { for (const l of Object.values(lists)) for (const c of l.choices) if (c.src && pictures.standIn(c.value) === standIn) return c.src; return undefined; });
  }
  async look(o: Pick<SitePreviewOptions, 'collections' | 'content' | 'pictures'>, path: string, as: 'visitor' | 'editor', { off, of, still }: How) {
    const whole = this.#whole(o), page = await this.#drawn(o, 'look', path, (album, pictures) => ({ site: this.#site(whole), off, of, path, as, album, pictures }), whole.base, () => JSON.stringify(['look', off, of, path, as, this.#site(whole)]), still);
    if (!page) throw new Odd('no page came');
    return page;
  }
  /** Twice when there is a picture on it that nobody has said anything of yet: that is asked for first. Its bytes never go in there. */
  async #drawn(o: Pick<SitePreviewOptions, 'pictures'>, work: 'page' | 'look', path: string, given: (album: number, pictures: [string, Seen][]) => Works['page'][0] | Works['look'][0], site: Pick<Everything, 'entries' | 'collections'>, key: () => string, still?: () => boolean, listed: (standIn: string) => string | undefined = () => undefined): Promise<Drawn | 'needs a template' | null> {
    const { pictures } = o, album = this.#albums.get(pictures) ?? { n: ++this.#named, lacking: new Set<string>() }, seen = (id: string): Seen => { const found = pictures.peek(id); return found && typeof found === 'object' ? { label: found.label, src: pictures.standIn(id) } : found; };
    // One that is still on its way isn’t told, so that this drawing asks for it and waits too, also when another one asked first.
    const tell = (): [string, Seen][] => [...album.lacking].flatMap(id => { const now = seen(id), key = `${album.n} ${id}`; if (now === 'reading') return []; if (!now || typeof now !== 'object') return [[id, now] as [string, Seen]]; if (this.#place!.pictures.has(key)) return []; this.#place!.pictures.add(key); return [[id, now] as [string, Seen]]; });
    let page: Drawing | 'needs a template' | null = null;
    this.#albums.set(pictures, album);
    for (let turn = 0; turn < 2; turn++) {
      page = drawingIn(await this.#ask(work, () => given(album.n, tell()), { soon: true, still, path, key }), site);
      if (!page || page === 'needs a template') return page;
      if (!page.asks.length) break;
      const known = new Set(Object.values(site.entries).flatMap(e => Object.values(e.body)).flatMap(v => { const { asset } = Object(v) as { asset?: unknown }; return typeof asset === 'string' ? [asset] : []; })), asks = page.asks.filter(id => known.has(id));
      if (!asks.length) break; // Nothing on the site has such a picture.
      for (const id of asks) album.lacking.add(id);
      await pictures.want(asks);
    }
    const { html, occurrences } = page as Drawing, used: { [standIn: string]: string } = {};
    for (const [standIn] of html.matchAll(/data:image\/x-wiblet,\d+-end/g)) { if (used[standIn]) continue; const src = pictures.behind(standIn) ?? listed(standIn); if (src) used[standIn] = src; }
    return { html, occurrences, pictures: used };
  }
  /** What an entry’s own lists call each thing, without the bytes of pictures. */
  #listsOf(lists: ChoiceState, pictures: SitePreviewOptions['pictures']): number {
    return this.#number(lists, () => Object.fromEntries(Object.entries(lists).map(([f, { choices }]) => [f, choices.map(({ value, label, src, about }) => ({ value, label, ...(about ? { about } : {}), ...(src ? { src: pictures.standIn(value) } : {}) }))])) satisfies Named);
  }
}

/** One state of the site, and what is known of it by now. */
class Whole {
  readonly base: { draws: DrawnCollection[] | undefined; collections: Collection[]; entries: SiteContent['entries']; names: SiteContent['names']; files?: SiteContent['files'] };
  readonly rounds = new Map<string, Around | null | undefined>();
  readonly #facts: Known; readonly #tell: () => void;
  #asked = false;
  /** Even listing its pages never ends. */
  endless = false;
  all: Everything | null | undefined;
  constructor(collections: Collection[], content: SiteContent, draws: DrawnCollection[] | undefined, ask: AskFacts, tell: () => void) {
    this.base = { draws, collections, entries: content.entries, names: content.names, ...(content.files ? { files: content.files } : {}) }; this.#tell = tell;
    this.#facts = new Known(ask, () => { if (this.all) this.all = { ...this.all }; tell(); }); // Another one, so that whoever worked something out from it does so again.
  }
  /** Whether it is time to ask. True once. */
  asks(): boolean { return !this.#asked && (this.#asked = true); }
  is(found: Pick<Everything, 'pages' | 'lost'>) { const { entries, collections } = this.base; this.all = { ...found, draws: this.base.draws, records: entriesOf(collections, entries).records, entries, collections, facts: this.#facts }; this.#tell(); }
  isNot() { this.all = null; this.#tell(); }
  /** Something of it wasn’t found out. Whoever worked something out from the rest does so again, and then asks for it. */
  again() { this.rounds.clear(); if (this.all) this.all = { ...this.all }; else this.#asked = false; }
}

type AskFacts = (asked: Fact[], alone: boolean) => Promise<[number, unknown][] | 'alone' | null>;
/** What only the template can say of one site, as far as it has been asked. Whatever isn’t known when someone wants it is asked for, all of one moment together. */
export class Known implements Facts {
  missed = 0;
  readonly #ask: AskFacts; readonly #tell: () => void; readonly #found = new Map<string, unknown>(); readonly #wanted = new Map<string, Fact>(); readonly #used = new Map<string, Fact>();
  #out = false;
  constructor(ask: AskFacts, tell: () => void) { this.#ask = ask; this.#tell = tell; }
  #get<T>(kind: Fact[0], id: string, none: T, of?: string): T {
    const key = JSON.stringify([kind, id, of]);
    this.#used.set(key, [kind, id, of]);
    if (this.#has(key, [kind, id, of])) return this.#found.get(key) as T ?? none;
    this.missed++;
    return none;
  }
  #has(key: string, fact: Fact): boolean {
    if (this.#found.has(key)) return true;
    this.#wanted.set(key, fact);
    if (!this.#out) { this.#out = true; queueMicrotask(() => void this.#go()); }
    return false;
  }
  /** `alone`: one after the other, once something went wrong and nobody can tell with which. Only that one can’t be told then. */
  async #go() {
    for (let alone = false; this.#wanted.size;) {
      const wanted = [...this.#wanted], said = await this.#ask(wanted.map(([, fact]) => fact), alone);
      if (said === null) { this.#wanted.clear(); this.#out = false; return; } // It is wanted again as soon as it can be told.
      if (said === 'alone') { alone = true; continue; }
      for (const [n, v] of said) { const [key] = wanted[n]!; this.#found.set(key, v); this.#wanted.delete(key); }
    }
    this.#out = false; this.#tell();
  }
  /** Whether it knows all that was read of `other`. What it doesn’t is asked for. */
  knows(other: Facts): boolean { return !(other instanceof Known) || other === this || [...other.#used].map(([key, fact]) => this.#has(key, fact)).every(Boolean); }
  shows(fieldId: string) { return this.#get<boolean | undefined>('shows', fieldId, undefined); }
  why(id: string) { return this.#get<Why | null>('why', id, null); }
  fresh() { return this.#get('fresh', '', false); }
  first(id: string) { return this.#get<PageLink | undefined>('first', id, undefined); }
  on(path: string, of?: string) { return this.#get<string[]>('on', path, [], of); }
}
