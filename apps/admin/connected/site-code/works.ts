// Everything that can be asked of the site’s own code in a browser. Each question is data and so is each answer. `SiteCode` asks, and looks at what comes
// back before it counts, because the site’s code could have written it.
import type { Body, Occurrence, PageLink } from '../../src/contracts.ts';
import { componentLines } from '../../src/components.ts';
import { PAGE, type SitePage, type WholeSite } from '../../src/site.ts';
import { NOWHERE, type Why } from '../site-preview.ts';
import { around, asVisitor, draw, lookIn, LeftOut, visited, type Base, type Drawable, type Named, type Round, type Seen, type Template } from './template.ts';

/** `site` and `lists` are numbers: what is large is sent once and called by its number from then on. `album` is the number of the screen’s own pictures, because two screens can have other names for the same one. `off` is a page that is drawn although it is off the site. */
interface About { of?: string | undefined; site: number; off?: string | undefined }
type Pictures = [id: string, seen: Seen][];
export type Fact = [kind: 'shows' | 'why' | 'fresh' | 'first' | 'on', id: string, of?: string | undefined];
/** What was drawn, or why there is nothing: that page has no template yet, or there is none. `asks` are pictures nobody has said anything of. */
type Page<T> = ({ html: string } & T | { needs: 'template' } | { none: true }) & { asks?: string[] };
export interface Works {
  /** Every page, and what menus lead to that has none. */
  site: [About, Pick<WholeSite, 'pages' | 'lost'>];
  /** The site around one entry. `links` is left out while it isn’t worked out. `plain`: without them. */
  around: [About & { entry: Entry; plain?: boolean }, { home?: string | undefined; pages: SitePage[]; links?: string[] | undefined }];
  /** One page as an editor has it, with a draft in it. */
  page: [About & { entry: Entry; path: string; /** There is nothing at an address that the site doesn’t have. */ strict?: boolean | undefined; body: Body; lists: number; album: number; pictures: Pictures }, Page<{ occurrences: Occurrence[] }>];
  /** One page to look at, as `as` has it. */
  look: [About & { path: string; as: 'visitor' | 'editor'; album: number; pictures: Pictures }, Page<{}>];
  /** Which of these pages show a field, from one on. */
  showing: [About & { entry: Entry; fieldId: string; body: Body; paths: string[]; from: number }, { found: string[]; next: number | null }];
  /** What the code says of its components, as it wrote it. Null for a site without any. */
  components: [{ site?: undefined }, string[] | null];
  /** As many of these as a moment allows, in their order, and one at least. */
  facts: [About & { asked: Fact[] }, (boolean | Why | PageLink | string[] | null)[]];
}
export type Entry = { id: string; collection: string };
export type Work = keyof Works;
export interface Question { n: number; work: Work; given: Works[Work][0]; /** What goes by a number from now on, and the numbers nobody uses any more. */ things?: [number, unknown][]; gone?: number[]; leave?: Leave }
/** Pages that didn’t end, by address, so that they aren’t drawn again where it is only looked for something: on the site as it is, and with invented entries. */
export interface Leave { real: string[]; tried: string[] }
/** What is being done now, said before it is begun: which of the facts that were asked for, and the page that is drawn for it. Should it never end, this is what never ended. */
export interface Now { fact?: number | undefined; path?: string | undefined }

/** In milliseconds. What can be done in parts stops after this, so that a page that someone types on is never far behind. */
const MOMENT = 12;
const moment = () => { const until = performance.now() + MOMENT; return () => performance.now() >= until; };

interface Known { base: Base; whole: Map<string, Drawable>; rounds: Map<string, Round> }
/** One site’s code, and what has been told of the site. */
export function answering(code: Template, note: (about: Now) => void = () => {}): (question: Question) => unknown {
  const things = new Map<number, Known | Named>(), albums = new Map<number, Map<string, Seen>>();
  /** While something is only looked for, and not while a page is drawn for someone. */
  let looks: { leave: string[]; now: Now } | null = null;
  const template: Template = { pages: (...given) => code.pages(...given), render(given) {
    if (looks?.leave.includes(given.path)) throw new LeftOut();
    if (looks && looks.now.path !== given.path) note(looks.now = { ...looks.now, path: given.path });
    return code.render(given);
  } };
  const looking = <T>(leave: string[], work: () => T, fact?: number): T => { note((looks = { leave, now: { fact } }).now); try { return work(); } finally { looks = null; } };
  const known = (n: number) => things.get(n) as Known;
  const kept = <K, T>(all: Map<K, T>, key: K, make: () => T): T => { const had = all.get(key); if (had !== undefined) return had; const made = make(); all.set(key, made); return made; };
  const whole = ({ site, off }: About) => { const { base, whole } = known(site); return kept(whole, off ?? '', () => visited(template, base, off)); };
  const round = ({ site, off, entry }: About & { entry: Entry }) => { const { base, rounds } = known(site); return kept(rounds, JSON.stringify([off, entry.id, entry.collection]), () => around(template, base, entry, off)); };
  /** What is known of each picture. One without a word is asked about, and stands as if it were on its way. */
  const seeing = (album: number, told: Pictures) => {
    const now = new Map(told), asks = new Set<string>(), pictures = kept(albums, album, () => new Map<string, Seen>());
    for (const [id, seen] of told) if (seen && typeof seen === 'object') pictures.set(id, seen); // What an ID shows never changes.
    return { asks, of: (id: string): Seen => { const seen = pictures.get(id) ?? now.get(id); if (seen !== undefined) return seen; asks.add(id); return 'reading'; } };
  };
  const unready = (all: Drawable, off: string | undefined) => off !== undefined && Object.hasOwn(all.entries, off) && all.entries[off]!.body[PAGE.template] !== undefined && !all.pages.some(p => p.path === NOWHERE);

  const NONE: Leave = { real: [], tried: [] }, works: { [work in Work]: (given: Works[work][0], leave: Leave) => Works[work][1] } = {
    site: given => { const { pages, lost } = whole(given); return { pages, lost }; },
    around(given, { real }) { const { home, now, links } = round(given); return { home, pages: now.pages, links: given.plain ? [] : looking(real, () => links(moment())) }; },
    page(given) {
      const { site, off, path, body, lists, strict } = given, r = round(given);
      if (unready(r.now, off)) return { needs: 'template' };
      const all = r.with(body), where = r.at(all, path);
      if (r.kept && path === r.home && !all.pages.some(p => p.path === where)) return { needs: 'template' };
      if (strict && off === undefined && !r.now.pages.some(p => p.path === path)) return { none: true };
      const { asks, of } = seeing(given.album, given.pictures), { html, occurrences } = draw(all, where, lookIn(all, known(site).base.names, things.get(lists) as Named, of, known(site).base.files), 'preview', path === r.home ? given.entry.id : given.of);
      return { html, occurrences: occurrences.map(({ id, fieldIds, entry }) => ({ id, fieldIds: [...fieldIds], ...(entry === undefined ? {} : { entry }) })), asks: [...asks] };
    },
    look(given) {
      const all = whole(given), { path, off, as, site } = given;
      if (unready(all, off)) return { needs: 'template' };
      const { asks, of } = seeing(given.album, given.pictures), see = lookIn(all, known(site).base.names, {}, of, known(site).base.files);
      return { html: as === 'visitor' ? asVisitor(all, path, see, given.of) : draw(all, path, see, 'preview', given.of).html, asks: [...asks] };
    },
    components: () => componentLines(code.parts),
    showing: (given, { real }) => looking(real, () => round(given).showing(given.fieldId, given.body, given.paths, given.from, moment())),
    facts(given, { real, tried }) {
      const { facts } = whole(given), enough = moment(), said: Works['facts'][1] = [];
      for (const [n, [kind, id, of]] of given.asked.entries()) {
        try { said.push(looking(kind === 'on' ? real : tried, () => (kind === 'fresh' ? facts.fresh() : facts[kind](id, of)) ?? null, n)); } catch { said.push(null); }
        if (enough()) break;
      }
      return said;
    },
  };
  return ({ work, given, things: more = [], gone = [], leave = NONE }) => {
    for (const n of gone) things.delete(n);
    for (const [n, thing] of more) things.set(n, 'collections' in (thing as object) ? { base: thing as Base, whole: new Map(), rounds: new Map() } : thing as Named);
    return (works[work] as (given: unknown, leave: Leave) => unknown)(given, leave);
  };
}
