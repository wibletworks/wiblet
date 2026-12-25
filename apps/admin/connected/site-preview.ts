import { aboutFile } from '../../../internal/files/kinds.ts';
import { filmFrame, isFilm } from '../../../internal/publishing/players.ts';
import { drawn, inAddress, withEntries, type HeldEntries, type WithEntries } from '../src/entry-pages.ts';
import type { Body, ChoiceState, DrawnCollection, Field, Json, Occurrence, PageLink, PreviewAdapter, RenderedPage } from '../src/index.ts';
import { addressIn, DESIGN, DETAILS, PAGE, wholeSite, type KeptPage, type Site, type SitePage, type WholeSite } from '../src/site.ts';
import type { Collection, SiteContent } from './connection.ts';
import type { Pictures } from './site-content.ts';
import { lower } from './words.ts';

/** Finds what a field names: something to draw, or words to show an editor in its place. */
export interface Look { (fieldId: string, value: string): { label: string; src?: string; about?: string } | string; /** The frame for a film. The preview shows what it is and plays nothing. */ film?(value: Json): string }
export const film = (value: Json): string => isFilm(value) ? filmFrame(value) : '';
type Records = { [id: string]: Body };
interface Asked { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site: Site; page: KeptPage | null; /** Whose page is wanted, of the entries that the site’s code draws. Two can have one address until someone settles that, and the address alone gives the first. The template never gets this. */ of?: string | undefined }
/** What an imported template exports. One made before a site could have pages of its own ignores `site` and `page`. */
export interface Template {
  pages(records: Records, site: Site): PageLink[];
  render(request: Asked): RenderedPage;
  /** What its code asks for of the collections that an owner makes. The server says so with the site. */
  draws?: DrawnCollection[] | undefined;
}
/** The collections, each with what the site’s pages show of it. Nothing of one that only owners can see: that never goes out. */
export const drawnOn = (collections: Collection[], draws: DrawnCollection[] | undefined): Collection[] => draws?.length ? collections.map(c => { const drawn = c.main || c.part || c.seenBy === 'owners' ? undefined : draws.find(d => d.id === c.id); return drawn ? { ...c, drawn } : c; }) : collections;

/** Where a page that is off the site is drawn, so that it can still be worked on. Nobody else can have this address. */
export const NOWHERE = '/not-on-the-site-yet_';
/** So many pages are drawn at most to find where something shows. The site’s own come before those of its entries. */
const MOST = 40;

/** Everything on the site as this person has it, with an entry’s open draft in place of what is stored. */
export interface Everything extends WholeSite { records: Records; entries: { [id: string]: { collection: string; body: Body } }; template: Template; /** The template as the site’s code has it, without the entries of owners’ collections in what it gets. */ code: Template; collections: Collection[] }
/** The page of the entry that was asked for, whatever else has its address. */
const byEntry = (code: Template): Template => ({ ...code, render({ of, ...asked }) {
  const { collections = {} } = asked.site as WithEntries['site'], its = of === undefined ? undefined : Object.entries(collections).flatMap(([collection, { entries }]) => entries.filter(e => e.id === of && e.path === asked.path).map(e => ({ ...e, collection })))[0];
  return code.render(its ? { ...asked, page: null, entry: its } as Asked : asked);
} });
export function everything(template: Template, collections: Collection[], content: Pick<Everything, 'entries'>, open?: { id: string; collection: string; body: Body }): Everything {
  const entries: Everything['entries'] = open ? { ...content.entries, [open.id]: open } : content.entries, records: Records = {}, parts: Records = {};
  const main = collections.find(c => c.main)?.id, part = new Set(collections.filter(c => c.part).map(c => c.id));
  for (const [id, e] of Object.entries(entries)) if (e.collection === main) records[id] = e.body; else if (part.has(e.collection)) parts[id] = e.body;
  const kinds = drawnOn(collections, template.draws), held: HeldEntries = {};
  // A release has none of a field that only owners get, so a preview has none either: there is no room to fill it in.
  for (const c of kinds) if (c.drawn && c.nameField !== undefined) { const shut = c.fields.filter(f => f.shared === false).map(f => f.id); held[c.id] = { name: c.nameField, entries: Object.fromEntries(Object.entries(entries).filter(([, e]) => e.collection === c.id).map(([id, { body }]) => [id, Object.fromEntries(Object.entries(body).filter(([f]) => !shut.includes(f)))])) }; }
  const given: Template = template.draws?.length ? withEntries(byEntry(template), template.draws, held) : template;
  return { ...wholeSite(given, collections.find(c => c.part === 'pages')?.templates ?? [], records, parts), records, entries, template: given, code: template, collections: kinds };
}
/** Whether a page in the list is that of an entry an owner’s collection has, and not one that is edited as a page. */
const drawnIn = (all: Everything, id: string) => all.collections.some(c => c.drawn && c.id === all.entries[id]?.collection), ofEntry = (all: Everything, p: SitePage) => p.entry !== undefined && drawnIn(all, p.entry);
/** The entry whose own page is at this address, but for `except`. */
export const recordOf = (all: Everything, path: string, except?: string) => all.pages.find(p => p.path === path && p.entry !== except && ofEntry(all, p))?.entry ?? path.split('/').find(part => part !== except && Object.hasOwn(all.records, part));
/** The address that the page of an entry with these words would have, and the field it is made from. Null for one of a collection that the site’s code gives no pages. */
export function madeAddress(c: Collection | undefined, id: string, body: Body): { path: string; field: string } | null {
  if (c?.drawn?.path === undefined || c.nameField === undefined) return null;
  // One that only owners get never goes out, so it is no part of an address either.
  const its = c.drawn.address, own = its !== undefined && !c.fields.some(f => f.id === its && f.shared === false) && typeof body[its] === 'string' && inAddress(body[its]) !== '' ? its : c.nameField;
  return { path: drawn(c.drawn, { name: c.nameField, entries: { [id]: Object.fromEntries([c.nameField, ...(own === c.nameField ? [] : [own])].map(f => [f, body[f] ?? null])) } })[0]!.path!, field: own };
}
/** Where an entry has its own page. */
export const pageOf = (all: Everything, id: string) => all.pages.find(p => p.entry === id)?.path ?? (Object.hasOwn(all.records, id) ? addressIn(all.pages, id) : undefined);
const draw = (all: Everything, path: string, look: Look, purpose: 'preview' | 'public' = 'preview', of?: string) => all.template.render({ path, records: all.records, purpose, look, ...all.at(path), ...(of !== undefined && Object.hasOwn(all.entries, of) && drawnIn(all, of) ? { of } : {}) });
/** With a page that is drawn, but still off the site: no menu leads there. */
const unlisted = (all: Everything): Everything => ({ ...all, at(path) { const given = all.at(path); for (const m of Object.keys(given.site.menus)) given.site.menus[m] = given.site.menus[m]!.filter(l => l.href !== NOWHERE); return given; } });

/** What to call an entry: its name, or what kind of thing it is. */
export const titleOf = (all: Pick<Everything, 'entries' | 'collections'>, id: string): string => {
  const e = all.entries[id], c = all.collections.find(c => c.id === e?.collection);
  if (id === DETAILS || id === DESIGN) return c?.label ?? id;
  const name = c?.nameField ? e?.body[c.nameField] : undefined;
  return typeof name === 'string' && name.trim() ? name : `Untitled ${lower(c?.label ?? 'entry')}`;
};
const fieldOf = (all: Everything, id: string) => { for (const c of all.collections) { const f = c.fields.find(f => f.id === id); if (f) return { c, f }; } return undefined; };

/** Whose a marked part of a page is: what the template says, or the end of the mark’s ID, or the one entry that has such a field. */
export function ownerOf(all: Everything, { id, fieldIds, entry }: Occurrence): string | undefined {
  const last = id.slice(id.lastIndexOf(':') + 1), named = [entry, last].find(x => x !== undefined && Object.hasOwn(all.entries, x));
  if (named !== undefined) return named;
  const part = fieldOf(all, fieldIds[0] ?? '')?.c.part, only = part === 'details' ? DETAILS : part === 'design' ? DESIGN : undefined;
  return only && Object.hasOwn(all.entries, only) ? only : undefined;
}

/** What a field names, out of what was read with the site and, for the entry that is open, its own lists. `wanted` gets the pictures there are no bytes for yet, and `used` the bytes of the others. */
function lookIn(all: Everything, names: SiteContent['names'], pictures: Pictures, lists: ChoiceState, wanted: Set<string>, used: { [standIn: string]: string }, files: SiteContent['files'] = {}): Look {
  return Object.assign((fieldId: string, value: string) => {
    const { f } = fieldOf(all, fieldId) ?? {}, called = lower(f?.label ?? 'one'), picked = lists[fieldId]?.choices.find(o => o.value === value);
    const missing = `This ${called} isn’t available to you`;
    if (f?.type === 'image') {
      const found = picked?.src ? { label: picked.label, src: picked.src } : pictures.peek(value);
      if (found === 'reading') { wanted.add(value); return `Reading the ${called}…`; }
      if (found === null || found === 'failed') return found ? `Can’t show this ${called} now` : missing;
      const src = pictures.standIn(value);
      used[src] = found.src;
      return { label: found.label, src };
    }
    const label = names[fieldId]?.[value] ?? picked?.label ?? (Object.hasOwn(all.entries, value) ? titleOf(all, value) : undefined);
    if (f?.type === 'document' && label !== undefined) { const its = files[value], about = its ? aboutFile(its.type, its.bytes) : picked?.about; return { label, src: `/files/${value}/document.pdf`, ...(about ? { about } : {}) }; }
    return label === undefined ? missing : { label };
  }, { film });
}
/** The same words for the same thing, and no bytes, to tell whether two drawings differ. */
const plainly: Look = Object.assign((fieldId: string, value: string) => ({ label: `${fieldId} ${value}`, src: `data:,${encodeURIComponent(value)}` }), { film });

/** Another value of the same kind, to see whether a page changes with it. */
const another = (f: Field | undefined, value: Json | undefined): Json => f?.type === 'colour' ? (value === '#010203' ? '#030201' : '#010203')
  : f?.type === 'option' ? f.of.find(o => o.value !== value)?.value ?? null : f?.type === 'menu' ? [] : null;

export const blank = (words: string): RenderedPage => ({ occurrences: [], html: `<!doctype html><html lang="en"><head><title>${words}</title><style>body{display:grid;place-items:center;min-height:90vh;margin:0;padding:0 24px;font:16px/24px system-ui,sans-serif;text-align:center}</style></head><body><p>${words}</p></body></html>` });

export interface SitePreviewOptions {
  template: Template; collections: Collection[]; content: SiteContent; pictures: Pictures;
  /** The entry that is open. Its draft comes with each question. */
  entry: { id: string; collection: string }; lists: ChoiceState;
  /** Whose page is on screen, when that is another entry’s. */
  on?: string | undefined;
  /** Where an entry is edited. */
  address(id: string): string;
  /** What one destination serves at an address, from its own release. */
  served(path: string, destinationId: string): Promise<RenderedPage>;
}

/** The whole site, drawn around one entry’s open draft. Make a new one when what it is made from changes. */
export function sitePreview({ template, collections, content, pictures, entry, lists, on, address, served }: SitePreviewOptions): PreviewAdapter {
  const part = collections.find(c => c.id === entry.collection)?.part, kept = part === 'pages', stored = content.entries[entry.id]?.body ?? {};
  /** A page that is off the site gets an address of its own here, and only here. */
  const placed = (body: Body): Body => kept && !body[PAGE.path] ? { ...body, [PAGE.path]: NOWHERE } : body;
  const with_ = (body: Body): Everything => unlisted(everything(template, collections, content, { ...entry, body: placed(body) }));
  const now = with_(stored);
  const homeOf = (all: Everything) => kept ? String(all.entries[entry.id]!.body[PAGE.path]) : pageOf(all, entry.id);
  /** Its own page keeps the address it was listed under, whatever is typed meanwhile, until the site is read again. */
  const home = homeOf(now), own: PageLink[] = home === undefined ? [] : [{ path: home, label: home === NOWHERE ? 'This page, off the site' : kept ? 'This page' : 'Its own page' }];
  const at = (all: Everything, path: string) => path === home ? homeOf(all) ?? path : path;
  /** Whose page that is, because two entries can have one address. */
  const whose = (path: string) => path === home ? entry.id : on;
  const mine = (all: Everything, page: RenderedPage) => page.occurrences.filter(o => ownerOf(all, o) === entry.id);
  /** Pages it could show on. Of those of other entries there can be a thousand, all alike: a menu or a setting gets one of them, at the end, and anything else none. */
  const others = (all: Everything) => { const more = all.pages.filter(p => p.path !== homeOf(all)), its = (p: SitePage) => recordOf(all, p.path, entry.id); return [...more.filter(p => its(p) === undefined).slice(0, MOST), ...(part && !kept ? more.filter(its).slice(0, 1) : [])]; };
  const called = (all: Everything, { path, label }: PageLink) => { const id = recordOf(all, path, entry.id), one = collections.find(c => c.id === all.entries[id ?? '']?.collection); return id === undefined ? label : one && Object.values(all.entries).filter(e => e.collection === one.id).length > 1 ? `Each ${lower(one.label)}, such as ${titleOf(all, id)}` : titleOf(all, id); };
  let links: PageLink[] | undefined;
  const pagesOf = (): PageLink[] => {
    if (links) return links;
    const { [entry.id]: _, ...rest } = content.entries;
    let without: Everything;
    // A template that can’t do without it says nothing of where it shows.
    try { without = everything(template, collections, { entries: rest }); } catch { return links = own; }
    const there = new Set(without.pages.map(p => p.path));
    const showing = others(now).filter(p => { try { const page = draw(now, p.path, plainly); return mine(now, page).length > 0 || !there.has(p.path) || page.html !== draw(without, p.path, plainly).html; } catch { return false; } });
    return links = [...own, ...(part && !kept && !showing.length ? others(now) : showing).map(p => ({ path: p.path, label: called(now, p) }))];
  };
  return {
    pages: pagesOf,
    reach: path => now.pages.filter(p => p.path === path).map(({ path, label }) => ({ path, label }))[0],
    async render({ path, source }) {
      if (source.kind === 'served') return served(path, source.destinationId);
      if (source.kind !== 'draft') throw new Error('A fixed copy has its own screen');
      const all = with_(source.body), where = at(all, path);
      if (kept && path === home && !all.pages.some(p => p.path === where)) return blank('Choose a template to see this page.');
      const wanted = new Set<string>(), used = {}, look = lookIn(all, content.names, pictures, lists, wanted, used, content.files);
      let page = draw(all, where, look, 'preview', whose(path));
      if (wanted.size) { await pictures.want(wanted); page = draw(all, where, look, 'preview', whose(path)); }
      return { html: page.html, pictures: used, occurrences: page.occurrences.flatMap((o): Occurrence[] => {
        const id = ownerOf(all, o);
        if (id === entry.id) return [{ id: o.id, fieldIds: o.fieldIds }];
        if (id === undefined || content.mayChange && !content.mayChange.includes(id)) return []; // It isn’t theirs to change, so nothing offers it.
        const labels = o.fieldIds.map(f => fieldOf(all, f)?.f.label ?? f).join(', '), title = titleOf(all, id);
        return [{ id: o.id, fieldIds: o.fieldIds, other: { says: id === DETAILS || id === DESIGN ? `${labels} in ${title}` : `${labels} of ${title}`, href: address(id), entry: id } }];
      }) };
    },
    async showing({ fieldId, body }) {
      const all = with_(body), not = with_({ ...body, [fieldId]: another(fieldOf(all, fieldId)?.f as Field | undefined, body[fieldId]) });
      return pagesOf().filter(({ path }) => {
        const page = draw(all, at(all, path), plainly, 'preview', whose(path));
        return mine(all, page).some(o => o.fieldIds.includes(fieldId)) || (Object.hasOwn(body, fieldId) && not.pages.some(p => p.path === at(not, path)) && page.html !== draw(not, at(not, path), plainly, 'preview', whose(path)).html);
      });
    },
  };
}

/** One page as it stands, for a screen that only shows it. */
export async function look({ template, collections, content, pictures }: Pick<SitePreviewOptions, 'template' | 'collections' | 'content' | 'pictures'>, path: string): Promise<RenderedPage> {
  const all = everything(template, collections, content), wanted = new Set<string>(), used = {}, see = lookIn(all, content.names, pictures, {}, wanted, used, content.files), draws = () => ({ html: draw(all, path, see).html, pictures: used, occurrences: [] });
  const page = draws();
  if (!wanted.size) return page;
  await pictures.want(wanted);
  return draws();
}

/** Any page of the site to work on, whoever’s it is. `entry` is the one whose draft is open now, or nothing yet. Areas of entries that this person can’t change are plain page content. */
export function anyPage(o: SitePreviewOptions, off?: string): PreviewAdapter {
  const page = off === undefined ? undefined : o.content.entries[off];
  const inner = sitePreview({ ...o, content: page && off !== undefined ? { ...o.content, entries: { ...o.content.entries, [off]: { ...page, body: { ...page.body, [PAGE.path]: NOWHERE } } } } : o.content });
  return { ...inner, async render(ask) { const page = await inner.render(ask); return { ...page, occurrences: page.occurrences.filter(x => (o.content.mayChange ?? []).includes(x.other ? x.other.entry! : o.entry.id)) }; } };
}
/** The entries whose fields the page at this address shows, in its order. */
export function shownOn(all: Everything, path: string, of?: string): string[] {
  try { return [...new Set(draw(all, path, plainly, 'preview', of).occurrences.map(o => ownerOf(all, o)).filter(id => id !== undefined))]; } catch { return []; }
}

/** What a release has for that when the template has no whole page for it. */
export const MISSING = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Page not found</title></head><body><h1>Page not found</h1></body></html>';
/** Everything on the site for someone who looks at it as a visitor. `off` is a page to draw although it is off the site, at an address of its own. */
export function visited({ template, collections, content }: Pick<SitePreviewOptions, 'template' | 'collections' | 'content'>, off?: string): Everything {
  const page = off === undefined ? undefined : content.entries[off];
  return unlisted(everything(template, collections, content, page && off !== undefined ? { ...page, id: off, body: { ...page.body, [PAGE.path]: NOWHERE } } : undefined));
}
/**
 * A page as visitors would have it if the whole draft were published now: without marks, and without words for what is missing.
 * Where there is none, it is what the site gives for that. A template that stops at something unfinished is asked for the editor’s drawing.
 */
export async function asVisitor(all: Everything, { names }: SiteContent, pictures: Pictures, path: string, /** Whose page it is, if that is known. */ of?: string): Promise<RenderedPage> {
  const taken = new Set(all.pages.map(p => p.path)), wanted = new Set<string>(), used = {}, see = lookIn(all, names, pictures, {}, wanted, used);
  let nowhere = '/not-found';
  while (taken.has(nowhere)) nowhere += '-'; // As a release finds it.
  const html = (): string => {
    if (taken.has(path)) try { return draw(all, path, see, 'public', of).html; } catch { return draw(all, path, see, 'preview', of).html; }
    try { const { html } = draw(all, nowhere, see, 'public'); return /^<!doctype html>/i.test(html) ? html : MISSING; } catch { return MISSING; }
  };
  let page = html();
  if (wanted.size) { await pictures.want(wanted); page = html(); }
  return { html: page, pictures: used, occurrences: [] };
}

/** A page in the list of pages. */
export interface Listed extends SitePage { /** How many pages above it that it is under. */ level: number; /** The site’s own entry whose page this is. */ record?: string; /** Its design, for one that is edited here. */ template?: string; /** Another page has the same address. */ twice?: true }
/** Every page: those at an address, in its order and under each other, those of the site’s entries, and the ones that are off the site. */
export function listed(all: Everything): { site: Listed[]; records: Listed[]; off: Listed[] } {
  const templates = all.collections.find(c => c.part === 'pages')?.templates ?? [], pages = all.collections.find(c => c.part === 'pages')?.id;
  const paths = all.pages.map(p => p.path), designOf = (id: string) => templates.find(t => t.id === all.entries[id]?.body[PAGE.template])?.label;
  const order = (a: { path: string }, b: { path: string }) => a.path === b.path ? 0 : a.path === '/' || b.path !== '/' && a.path < b.path ? -1 : 1;
  const rows = all.pages.map((p): Listed => {
    const mine = ofEntry(all, p), record = mine ? p.entry : p.entry === undefined ? recordOf(all, p.path) : undefined, template = p.entry === undefined || mine ? undefined : designOf(p.entry);
    const above = p.path.split('/').slice(1, -1).map((_, i, parts) => `/${parts.slice(0, i + 1).join('/')}`);
    return { ...p, ...(record === undefined ? {} : { record, label: titleOf(all, record) }), ...(template ? { template } : {}), ...(paths.indexOf(p.path) !== paths.lastIndexOf(p.path) ? { twice: true as const } : {}), level: above.filter(a => paths.includes(a)).length };
  }).sort(order);
  const on = new Set(all.pages.flatMap(p => p.entry ?? []));
  const off = Object.keys(all.entries).filter(id => all.entries[id]!.collection === pages && !on.has(id)).map((id): Listed => {
    const { [PAGE.path]: path } = all.entries[id]!.body, template = designOf(id);
    return { path: typeof path === 'string' ? path : '', label: titleOf(all, id), entry: id, level: 0, ...(template ? { template } : {}) };
  }).sort((a, b) => a.label < b.label ? -1 : 1);
  return { site: rows.filter(r => r.record === undefined), records: rows.filter(r => r.record !== undefined), off };
}
