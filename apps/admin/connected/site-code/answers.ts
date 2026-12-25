// What came back from behind the wall is looked at here before it counts. The site’s code could have written any of it, so each part is taken out by its name
// and has to be what was asked for: known fields, known entries, addresses that were listed. The rest is left behind. Text is only ever text on the admin’s own screens,
// and the page itself is drawn in a frame that can do nothing.
import type { Occurrence, PageLink } from '../../src/contracts.ts';
import type { SitePage } from '../../src/site.ts';
import type { Collection } from '../connection.ts';
import type { Around, Everything, Why } from '../site-preview.ts';
import type { Fact, Works } from './works.ts';

/** What came isn’t an answer to that question. */
export class Odd extends Error {}
/** The most of each: letters in a page with its fonts and pictures written into it, in an address, in a name, and areas. */
const PAGE = 40_000_000, PATH = 2000, NAME = 1000, MANY = 50_000;
/** Of pages: how many, how many parts an address has, and letters in all their addresses. The screens go through all of these. Then how many pages are listed for one entry, and how much one area or one page can have to do with. */
const FIELD_REFERENCES = 100_000;
const PAGES = 5000, PARTS = 50, LETTERS = 2_000_000, LINKS = 100, FEW = 1000;
const part = (v: unknown, name: string): unknown => v !== null && typeof v === 'object' && Object.hasOwn(v, name) ? (v as { [name: string]: unknown })[name] : undefined;
const text = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most;
function list(v: unknown, most = MANY): unknown[] { if (!Array.isArray(v) || v.length > most) throw new Odd('no list came where one was asked for'); return v; }
const texts = (v: unknown, most = NAME, many = FEW): string[] => [...new Set(list(v, many).filter(x => text(x, most)))];

type Site = Pick<Everything, 'entries' | 'collections'>;
/** A page without an address is left out, as an import would refuse it. */
const pagesIn = (v: unknown, { entries }: Site, letters = 0): SitePage[] => list(v, PAGES).flatMap((p): SitePage[] => {
  const path = part(p, 'path'), label = part(p, 'label'), entry = part(p, 'entry');
  if (text(path, PATH) && (letters += path.length) > LETTERS) throw new Odd('the addresses are too long');
  return text(path, PATH) && path.split('/', PARTS + 2).length <= PARTS + 1 ? [{ path, label: String(typeof label === 'string' || typeof label === 'number' ? label : '').slice(0, NAME), ...(text(entry, NAME) && Object.hasOwn(entries, entry) ? { entry } : {}) }] : [];
});
export const siteIn = (v: unknown, site: Site): Pick<Everything, 'pages' | 'lost'> => ({ pages: pagesIn(part(v, 'pages'), site), lost: list(part(v, 'lost'), PAGES).flatMap(l => {
  const menu = part(l, 'menu'), label = part(l, 'label'), entry = part(l, 'entry');
  return text(menu, NAME) && Object.hasOwn(site.entries, menu) && text(label, NAME) && text(entry, NAME) ? [{ menu, label, entry }] : [];
}) });
/** `links` is undefined while they aren’t all known. */
export function aroundIn(v: unknown, site: Site): Omit<Around, 'links'> & { links: string[] | undefined } {
  const pages = pagesIn(part(v, 'pages'), site), home = part(v, 'home'), links = part(v, 'links'), there = new Set(pages.map(p => p.path));
  return { pages, home: text(home, PATH) ? home : undefined, links: links === undefined ? undefined : texts(links, PATH, LINKS).filter(p => there.has(p)) };
}

export type Drawing = { html: string; occurrences: Occurrence[]; asks: string[] };
export function drawingIn(v: unknown, { entries, collections }: Site): Drawing | 'needs a template' | null {
  if (part(v, 'none') === true) return null;
  if (part(v, 'needs') === 'template') return 'needs a template';
  const html = part(v, 'html'), areas = part(v, 'occurrences'), asks = part(v, 'asks'), known = new Set(collections.flatMap(c => c.fields.map(f => f.id)));
  if (!text(html, PAGE)) throw new Odd('no page came where one was asked for');
  // A structured clone can share one array between many marks. Count each use before copying any of them.
  const marks = areas === undefined ? [] : list(areas);
  let remaining = FIELD_REFERENCES;
  for (const mark of marks) {
    const ids = part(mark, 'fieldIds');
    if (Array.isArray(ids) && (remaining -= ids.length) < 0) throw new Odd('too many field references');
  }
  return { html, asks: asks === undefined ? [] : texts(asks, NAME, MANY), occurrences: marks.flatMap((o): Occurrence[] => {
    const id = part(o, 'id'), fieldIds = part(o, 'fieldIds'), entry = part(o, 'entry'), its = Array.isArray(fieldIds) && fieldIds.length <= FEW ? texts(fieldIds).filter(f => known.has(f)) : [];
    return text(id, NAME) && its.length ? [{ id, fieldIds: its, ...(text(entry, NAME) && Object.hasOwn(entries, entry) ? { entry } : {}) }] : [];
  }) };
}
export function showingIn(v: unknown, paths: string[], from: number): { found: string[]; next: number | null } {
  const next = part(v, 'next');
  if (next !== null && !(Number.isSafeInteger(next) && (next as number) > from && (next as number) < paths.length)) throw new Odd('it doesn’t say where to go on');
  return { found: texts(part(v, 'found'), PATH, LINKS).filter(p => paths.includes(p)), next: next as number | null };
}

/** The answers to the first of what was asked, one at least. One that makes no sense is the same as none. */
export function factsIn(v: unknown, asked: Fact[], { entries, collections }: Site): Works['facts'][1] {
  const said = list(v).slice(0, asked.length), fields = new Set(collections.find(c => c.main)?.fields.map(f => f.id));
  if (!said.length) throw new Odd('nothing was answered');
  return said.map((s, n) => {
    switch (asked[n]![0]) {
      case 'shows': case 'fresh': return typeof s === 'boolean' ? s : null;
      case 'on': return Array.isArray(s) ? texts(s, NAME, MANY).filter(id => Object.hasOwn(entries, id)) : [];
      case 'first': { const path = part(s, 'path'), label = part(s, 'label'); return text(path, PATH) ? { path, label: text(label, NAME) ? label : '' } satisfies PageLink : null; }
      case 'why': return whyIn(s, fields);
    }
  });
}
function whyIn(s: unknown, known: Set<string>): Why | null {
  const why = part(s, 'why'), how = part(s, 'how'), path = part(s, 'path');
  if (why === 'unfilled') { const fields = texts(part(s, 'fields')).filter(f => known.has(f)); return fields.length ? { why, fields, sure: part(s, 'sure') === true } : null; }
  return why === 'unseen' ? { why } : why === 'left-out' && (how === 'beside' || how === 'unknown' || how === 'none') ? { why, how } : why === 'unnamed' && text(path, 200) && /^\/\S*$/.test(path) ? { why, path } : null;
}
