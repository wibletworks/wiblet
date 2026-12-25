// SPDX-License-Identifier: MIT
// What a site’s template gets of the collections that an owner made in the admin, for the admin, `check` and a release alike. It is
// compiled into the page design of a site whose code asks for any, so it may use nothing but what it is given.
import type { Body, DrawnCollection, Json, PageLink } from './contracts.ts';
import type { KeptPage, Site, SitePage } from './site.ts';

type Records = { [id: string]: Body };
/** One entry as a template gets it. `path` is null in a collection without pages. `titleField` is the field that names it, for a mark on that. `values` has only what the site’s code asks for, and lacks what this person may not see. */
export interface DrawnEntry { id: string; path: string | null; title: string; titleField: string; values: Body }
/** What there is of each collection: its entries, and which of their fields is their name. */
export interface HeldEntries { [collectionId: string]: { name: string; entries: Records } }
/** The entries of one collection by name, with the fields that the code asks for. */
export interface DrawnEntries { titleField: string; fields: { id: string; label: string; type: string }[]; entries: DrawnEntry[] }
/** A template that asks for collections gets them beside the site’s own parts, and with the page of an entry which one that is. */
export interface WithEntries { site: Site & { collections: { [collectionId: string]: DrawnEntries } }; entry: (DrawnEntry & { collection: string }) | null }

const words = (v: Json | undefined) => typeof v === 'string' ? v.trim() : '';
const folded = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Letters that are no plain one with a mark on it. */
const SPELT: { [letter: string]: string } = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h', ı: 'i' };
/** The part of an address that some words become: small letters, digits and hyphens. Empty when most of their letters can’t be in one, because what is left would say nothing: a year, from a name in Cyrillic. */
export function inAddress(s: string): string {
  const spelt = folded(s).replace(/[ßæœøłđðþħı]/g, c => SPELT[c]!), letters = spelt.match(/\p{L}/gu) ?? [];
  if (letters.filter(c => !/[a-z]/.test(c)).length * 2 > letters.length) return '';
  return spelt.replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '');
}

/** The entries of one collection, by name. One with a page has its address from the field the code says, or else from its name. With nothing there to make one of, it is the entry’s ID. */
export function drawn(c: DrawnCollection, held: HeldEntries[string] | undefined): DrawnEntry[] {
  return Object.entries(held?.entries ?? {}).map(([id, body]): DrawnEntry => {
    const title = words(body[held!.name]), own = c.path === undefined ? null : inAddress(words(c.address === undefined ? undefined : body[c.address])) || inAddress(title) || id;
    return { id, title, titleField: held!.name, path: own === null ? null : `${c.path === '/' ? '' : c.path}/${own}`, values: Object.fromEntries(c.fields.filter(f => Object.hasOwn(body, f.id)).map(f => [f.id, body[f.id]!])) };
  }).sort((a, b) => { const [x, y] = [folded(a.title), folded(b.title)]; return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; });
}

interface Drawing { path: string; site: Site; page: KeptPage | null }
/** The template with these entries in what it gets, and the pages of theirs in its list. */
export function withEntries<R extends Drawing, T>(template: { pages(records: Records, site: Site): PageLink[]; render(request: R): T }, collections: DrawnCollection[], held: HeldEntries): { pages(records: Records, site: Site): SitePage[]; render(request: R): T } {
  const all = new Map(collections.map((c): [string, DrawnEntries] => { const its = Object.hasOwn(held, c.id) ? held[c.id] : undefined; return [c.id, { titleField: its?.name ?? '', fields: c.fields.map(({ id, label, type }) => ({ id, label, type })), entries: drawn(c, its) }]; }));
  // A new copy each time: a template that fills a gap in what it gets must not fill it in anything else.
  const of = (site: Site): WithEntries['site'] => ({ ...site, collections: structuredClone(Object.fromEntries(all)) });
  const paged = [...all].flatMap(([collection, { entries }]) => entries.flatMap(e => e.path === null ? [] : [{ ...e, collection, path: e.path }]));
  return {
    pages: (records, site) => [...template.pages(records, of(site)), ...paged.map(({ id, path, title }) => ({ path, label: title || 'Without a name', entry: id }))],
    render(request) {
      // A page that people keep there comes first in the list of pages, and so it does here.
      const entry = request.page ? undefined : paged.find(e => e.path === request.path);
      return template.render({ ...request, site: of(request.site), entry: entry ? structuredClone(entry) : null });
    },
  };
}
