// SPDX-License-Identifier: MIT
// What a site’s template gets of its pages, menus and settings, for the admin and for a release alike. It is compiled into the
// page design a release keeps, so it may use nothing but what it is given.
import type { Body, Field, Json, PageLink, PageTemplate } from './contracts.ts';

type Records = { [id: string]: Body };
/** The fields of Wiblet’s own in a page and in a menu. A project’s own can’t have these IDs. */
export const PAGE = { title: 'page_title', path: 'page_path', template: 'page_template' } as const;
export const MENU = { name: 'menu_name', items: 'menu_items' } as const;
export const DETAILS = 'site_details', DESIGN = 'site_design', MENUS = 'menu_';

export type Part = 'pages' | 'menus' | 'details' | 'design';
/** Which part an entry of one is. Setup names them, and no page’s ID has an underscore. */
export const partOf = (id: string): Part => id === DETAILS ? 'details' : id === DESIGN ? 'design' : id.startsWith(MENUS) ? 'menus' : 'pages';

/** A page someone edits here. `values` has only what its template shows. A key that is missing is one this person may not see. */
export interface KeptPage { id: string; path: string; title: string; template: string; values: Body }
/** `here` marks the page being drawn. */
export interface MenuLink { label: string; href: string; here: boolean }
export interface Site { pages: { [id: string]: KeptPage }; menus: { [id: string]: MenuLink[] }; details: Body; design: Body }
/** A page of the site. `entry` is whose it is, for one that is edited here. */
export interface SitePage extends PageLink { entry?: string }

export interface WholeSite {
  /** The kept pages, the front page first and then by address, and after them what the template lists. */
  pages: SitePage[];
  /** What the template gets to draw one of them. */
  at(path: string): { site: Site; page: KeptPage | null };
  /** What menus link to that has no page here. Such an item is left out of what is drawn. */
  lost: { menu: string; label: string; entry: string }[];
}

const words = (v: Json | undefined) => typeof v === 'string' ? v : '';
/** The fields of one page: Wiblet’s own and those its template shows, in the project’s order. */
export const pageFields = (fields: Field[], templates: PageTemplate[], template: Json | undefined): Field[] => {
  const shown = templates.find(t => t.id === template)?.fields ?? [], own: string[] = Object.values(PAGE);
  return fields.filter(f => own.includes(f.id) || shown.includes(f.id));
};
/** The address of an entry’s own page among these: the first with its ID in the path. */
export const addressIn = (pages: PageLink[], entry: string) => pages.find(p => p.path.split('/').includes(entry))?.path;

/** `parts` are the entries of all four parts, by the names they are stored under. A page without an address or a template is off the site. */
export function wholeSite(template: { pages(records: Records, site: Site): PageLink[] }, templates: PageTemplate[], records: Records, parts: Records): WholeSite {
  const of = (part: Part) => Object.entries(parts).filter(([id]) => partOf(id) === part).sort(([a], [b]) => a < b ? -1 : 1);
  const kept = of('pages').flatMap(([id, body]): KeptPage[] => {
    const path = words(body[PAGE.path]), design = templates.find(t => t.id === body[PAGE.template]);
    return path && design ? [{ id, path, title: words(body[PAGE.title]), template: design.id, values: Object.fromEntries(design.fields.filter(f => Object.hasOwn(body, f)).map(f => [f, body[f]!])) }] : [];
  }).sort((a, b) => a.path === b.path ? 0 : a.path === '/' || b.path !== '/' && a.path < b.path ? -1 : 1);
  const about = { pages: Object.fromEntries(kept.map(p => [p.id, p])), details: { ...parts[DETAILS] }, design: { ...parts[DESIGN] } };
  const menus = of('menus'), id = (name: string) => name.slice(MENUS.length);
  const others = template.pages(records, structuredClone({ ...about, menus: Object.fromEntries(menus.map(([name]) => [id(name), []])) }));
  const lost: WholeSite['lost'] = [], links = menus.map(([name, body]): [string, { label: string; href: string }[]] => [id(name), (Array.isArray(body[MENU.items]) ? body[MENU.items] as Json[] : []).flatMap(item => {
    const { label, entry, href } = Object(item) as { [part: string]: Json }, to = typeof entry === 'string' ? about.pages[entry]?.path ?? addressIn(others, entry) : words(href);
    if (to) return [{ label: words(label), href: to }];
    lost.push({ menu: name, label: words(label), entry: words(entry) });
    return [];
  })]);
  return {
    pages: [...kept.map(p => ({ path: p.path, label: p.title || 'Page without a title', entry: p.id })), ...others], lost,
    // A new copy each time: a template that fills a gap in what it gets must not fill it in anything else.
    at: path => structuredClone({ site: { ...about, menus: Object.fromEntries(links.map(([menu, items]) => [menu, items.map(i => ({ ...i, here: i.href === path }))])) }, page: kept.find(p => p.path === path) ?? null }),
  };
}
