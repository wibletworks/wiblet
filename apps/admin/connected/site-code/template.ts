// What is done with the site’s own template. All of it runs behind the wall (inside.ts), or in a test. The admin’s own page asks for it through `SiteCode`,
// and never has a template in its hands.
import type { Body, DrawnCollection, Field, Json, PageLink, RenderedPage } from '../../src/contracts.ts';
import { withEntries, type HeldEntries, type WithEntries } from '../../src/entry-pages.ts';
import { PAGE, wholeSite, type KeptPage, type Site, type SitePage } from '../../src/site.ts';
import type { Collection, SiteContent } from '../connection.ts';
import { aboutFile } from '../../../../internal/files/kinds.ts';
import { film, drawnOn, pageOf, entriesOf, fieldOf, NOWHERE, ownerOf, recordOf, titleOf, type Everything } from '../site-preview.ts';
import { lower } from '../words.ts';
import { factsOf } from './facts.ts';

/** Finds what a field names: something to draw, or words to show an editor in its place. */
export interface Look { (fieldId: string, value: string): { label: string; src?: string; about?: string } | string; /** The frame for a film. The preview shows what it is and plays nothing. */ film?(value: Json): string }
type Records = { [id: string]: Body };
interface Asked { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null; /** Whose page is wanted, of the entries that the site’s code draws. Two can have one address until someone settles that, and the address alone gives the first. The template never gets this. */ of?: string | undefined }
/** What an imported template exports. One made before a site could have pages of its own ignores `site` and `page`. */
export interface Template {
  pages(records: Records, site: Site): PageLink[];
  render(request: Asked): RenderedPage;
  /** What people edit of it. The server read that when the site came in, so only the list of components is taken from here. */
  parts?: unknown;
  /** What its code asks for of the collections that an owner makes. The server says so with the site. */
  draws?: DrawnCollection[] | undefined;
}
/** A page that didn’t end before isn’t drawn again only to look for something on it. */
export class LeftOut extends Error {}
/** So many pages are drawn at most to find where something shows. The site’s own come before those of its entries. */
const MOST = 40;

/** Everything on the site, with the template that draws it. */
export interface Drawable extends Everything { code: Template; template: Template; /** What the template gets to draw one page. */ at(path: string): { site: Site; page: KeptPage | null } }
/** The page of the entry that was asked for, whatever else has its address. */
const byEntry = (code: Template): Template => ({ ...code, render({ of, ...asked }) {
  const { collections = {} } = asked.site as WithEntries['site'], its = of === undefined ? undefined : Object.entries(collections).flatMap(([collection, { entries }]) => entries.filter(e => e.id === of && e.path === asked.path).map(e => ({ ...e, collection })))[0];
  return code.render(its ? { ...asked, page: null, entry: its } as Asked : asked);
} });
export function everything(template: Template, collections: Collection[], content: Pick<Everything, 'entries'>, open?: { id: string; collection: string; body: Body }): Drawable {
  const entries: Everything['entries'] = open ? { ...content.entries, [open.id]: open } : content.entries, { records, parts } = entriesOf(collections, entries);
  const kinds = drawnOn(collections, template.draws), held: HeldEntries = {};
  // A release has none of a field that only owners get, so a preview has none either: there is no room to fill it in.
  for (const c of kinds) if (c.drawn && c.nameField !== undefined) { const shut = c.fields.filter(f => f.shared === false).map(f => f.id); held[c.id] = { name: c.nameField, entries: Object.fromEntries(Object.entries(entries).filter(([, e]) => e.collection === c.id).map(([id, { body }]) => [id, Object.fromEntries(Object.entries(body).filter(([f]) => !shut.includes(f)))])) }; }
  const given: Template = template.draws?.length ? withEntries(byEntry(template), template.draws, held) : template;
  const all: Drawable = { ...wholeSite(given, collections.find(c => c.part === 'pages')?.templates ?? [], records, parts), records, entries, template: given, code: template, draws: template.draws, collections: kinds, facts: factsOf(() => all) };
  return all;
}
export const draw = (all: Drawable, path: string, look: Look, purpose: 'preview' | 'public' = 'preview', of?: string) => all.template.render({ path, records: all.records, purpose, look, ...all.at(path), ...(all.draws?.length && of !== undefined ? { of } : {}) });
/** With a page that is drawn, but still off the site: no menu leads there. */
const unlisted = (all: Drawable): Drawable => ({ ...all, at(path) { const given = all.at(path); for (const m of Object.keys(given.site.menus)) given.site.menus[m] = given.site.menus[m]!.filter(l => l.href !== NOWHERE); return given; } });

/** A picture, or why there is none. */
export type Seen = { label: string; src: string } | null | 'reading' | 'failed';
/** What an entry’s own lists say of a value. `src` stands for a picture’s bytes. */
export interface Named { [fieldId: string]: { value: string; label: string; src?: string; about?: string }[] }
/** What a field names, out of what was read with the site and, for the entry that is open, its own lists. `picture` knows of each picture. */
export function lookIn(all: Everything, names: SiteContent['names'], lists: Named, picture: (id: string) => Seen, files: SiteContent['files'] = {}): Look {
  return Object.assign((fieldId: string, value: string) => {
    const { f } = fieldOf(all, fieldId) ?? {}, called = lower(f?.label ?? 'one'), picked = lists[fieldId]?.find(o => o.value === value);
    const missing = `This ${called} isn’t available to you`;
    if (f?.type === 'image') {
      const found = picked?.src ? { label: picked.label, src: picked.src } : picture(value);
      return found === 'reading' ? `Reading the ${called}…` : found === 'failed' ? `Can’t show this ${called} now` : found ?? missing;
    }
    const label = names[fieldId]?.[value] ?? picked?.label ?? (Object.hasOwn(all.entries, value) ? titleOf(all, value) : undefined);
    if (f?.type === 'document' && label !== undefined) { const its = files[value], about = its ? aboutFile(its.type, its.bytes) : picked?.about; return { label, src: `/files/${value}/document.pdf`, ...(about ? { about } : {}) }; }
    return label === undefined ? missing : { label };
  }, { film });
}
/** The same words for the same thing, and no bytes, to tell whether two drawings differ. */
export const plainly: Look = Object.assign((fieldId: string, value: string) => ({ label: `${fieldId} ${value}`, src: `data:,${encodeURIComponent(value)}` }), { film });

/** Another value of the same kind, to see whether a page changes with it. */
const another = (f: Field | undefined, value: Json | undefined): Json => f?.type === 'colour' ? (value === '#010203' ? '#030201' : '#010203')
  : f?.type === 'option' ? f.of.find(o => o.value !== value)?.value ?? null : f?.type === 'menu' ? [] : null;

/** What the whole site is made from, as the admin sent it. */
export interface Base { draws?: DrawnCollection[] | undefined; collections: Collection[]; entries: Everything['entries']; names: SiteContent['names']; files?: SiteContent['files'] }
/** The site for someone who looks at a page that is off it: that one has an address of its own. */
const placing = (base: Base, off: string | undefined): Base => { const page = off === undefined ? undefined : base.entries[off]; return page && off !== undefined ? { ...base, entries: { ...base.entries, [off]: { ...page, body: { ...page.body, [PAGE.path]: NOWHERE } } } } : base; };
/** Everything on the site for someone who looks at it as a visitor. `off` is a page to draw although it is off the site, at an address of its own. */
export function visited(template: Template, base: Base, off?: string): Drawable { const { collections, entries } = placing(base, off); return unlisted(everything({ ...template, draws: base.draws ?? template.draws }, collections, { entries })); }

/** Stops after a moment, so that a page that someone waits for never waits long for this. */
export type Enough = () => boolean;
/** The whole site around one entry’s open draft. */
export interface Round {
  now: Drawable;
  /** The entry’s own page, under the address it was listed at, whatever is typed meanwhile. */
  home: string | undefined;
  /** The site with this in the draft, and where in it the page is that was listed at an address. */
  with(body: Body): Drawable; at(all: Drawable, path: string): string;
  /** Whether that page has a template to be drawn with. */
  kept: boolean;
  /** The pages that it shows on, besides its own. Undefined while that isn’t worked out: ask again. */
  links(enough: Enough): string[] | undefined;
  /** Which of these pages show a field, from one on. `next` is where to go on. */
  showing(fieldId: string, body: Body, paths: string[], from: number, enough: Enough): { found: string[]; next: number | null };
}
export function around(template: Template, given: Base, entry: { id: string; collection: string }, off?: string): Round {
  template = { ...template, draws: given.draws ?? template.draws };
  const base = placing(given, off), { collections, entries } = base, part = collections.find(c => c.id === entry.collection)?.part, kept = part === 'pages', stored = entries[entry.id]?.body ?? {};
  /** A page that is off the site gets an address of its own here, and only here. */
  const placed = (body: Body): Body => kept && !body[PAGE.path] ? { ...body, [PAGE.path]: NOWHERE } : body;
  const with_ = (body: Body): Drawable => unlisted(everything(template, collections, { entries }, { ...entry, body: placed(body) }));
  const homeOf = (all: Drawable) => kept ? String(all.entries[entry.id]!.body[PAGE.path]) : pageOf(all, entry.id);
  const now = with_(stored), home = homeOf(now), at = (all: Drawable, path: string) => path === home ? homeOf(all) ?? path : path;
  const mine = (all: Drawable, page: RenderedPage) => page.occurrences.filter(o => ownerOf(all, o) === entry.id);
  /** Pages it could show on. Of those of other entries there can be a thousand, all alike: a menu or a setting gets one of them, at the end, and anything else none. */
  const others = () => { const more = now.pages.filter(p => p.path !== home), its = (p: SitePage) => recordOf(now, p.path, entry.id); return [...more.filter(p => its(p) === undefined).slice(0, MOST), ...(part && !kept ? more.filter(its).slice(0, 1) : [])].map(p => p.path); };
  /** `without` is the site without this entry. */
  let found: string[] | undefined, trying: { left: string[]; showing: string[]; without: Drawable; there: Set<string> } | undefined;
  return {
    now, home, with: with_, at, kept,
    links(enough) {
      if (found) return found;
      if (!trying) {
        const { [entry.id]: _, ...rest } = entries;
        // A template that can’t do without it says nothing of where it shows.
        try { const without = everything(template, collections, { entries: rest }); trying = { left: others(), showing: [], without, there: new Set(without.pages.map(p => p.path)) }; } catch { return found = []; }
      }
      const { left, showing, without, there } = trying;
      for (let path; (path = left[0]) !== undefined;) {
        try { const page = draw(now, path, plainly); if (mine(now, page).length > 0 || !there.has(path) || page.html !== draw(without, path, plainly).html) showing.push(path); } catch { /* Then it isn’t one of them. */ }
        left.shift();
        if (left.length && enough()) return undefined;
      }
      return found = part && !kept && !showing.length ? others() : showing;
    },
    showing(fieldId, body, paths, from, enough) {
      const all = with_(body), not = with_({ ...body, [fieldId]: another(fieldOf(all, fieldId)?.f as Field | undefined, body[fieldId]) }), found: string[] = [];
      for (let n = from; n < paths.length; n++) {
        const path = paths[n]!;
        try {
          const page = draw(all, at(all, path), plainly, 'preview', path === home ? entry.id : undefined);
          if (mine(all, page).some(o => o.fieldIds.includes(fieldId)) || (Object.hasOwn(body, fieldId) && not.pages.some(p => p.path === at(not, path)) && page.html !== draw(not, at(not, path), plainly, 'preview', path === home ? entry.id : undefined).html)) found.push(path);
        } catch (error) { if (!(error instanceof LeftOut)) throw error; }
        if (n + 1 < paths.length && enough()) return { found, next: n + 1 };
      }
      return { found, next: null };
    },
  };
}

/** The entries whose fields the page at this address shows, in its order. */
export function shownOn(all: Drawable, path: string, of?: string): string[] {
  try { return [...new Set(draw(all, path, plainly, 'preview', of).occurrences.map(o => ownerOf(all, o)).filter(id => id !== undefined))]; } catch { return []; }
}

/** What a release has for that when the template has no whole page for it. */
export const MISSING = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found</title></head><body><h1>Page not found</h1></body></html>';
/**
 * A page as visitors would have it if the whole draft were published now: without marks, and without words for what is missing.
 * Where there is none, it is what the site gives for that. A template that stops at something unfinished is asked for the editor’s drawing.
 */
export function asVisitor(all: Drawable, path: string, see: Look, of?: string): string {
  const taken = new Set(all.pages.map(p => p.path));
  let nowhere = '/not-found';
  while (taken.has(nowhere)) nowhere += '-'; // As a release finds it.
  if (taken.has(path)) try { return draw(all, path, see, 'public', of).html; } catch { return draw(all, path, see, 'preview', of).html; }
  try { const { html } = draw(all, nowhere, see, 'public'); return /^<!doctype html>/i.test(html) ? html : MISSING; } catch { return MISSING; }
}
