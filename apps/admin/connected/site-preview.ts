import { filmFrame, isFilm } from '../../../internal/publishing/players.ts';
import type { Json, Body, DrawnCollection, ChoiceState, Occurrence, PageLink, PreviewAdapter, RenderedPage } from '../src/index.ts';
import { drawn, inAddress } from '../src/entry-pages.ts';
import { addressIn, DESIGN, DETAILS, PAGE, type SitePage, type WholeSite } from '../src/site.ts';
import type { Collection, SiteContent } from './connection.ts';
import type { Pictures } from './site-content.ts';
import type { SiteCode } from './site-code/site-code.ts';
import { lower } from './words.ts';

/** The collections, each with what the site’s pages show of it. Nothing of one that only owners can see: that never goes out. */
export const drawnOn = (collections: Collection[], draws: DrawnCollection[] | undefined): Collection[] => draws?.length ? collections.map(c => { const drawn = c.main || c.part || c.seenBy === 'owners' ? undefined : draws.find(d => d.id === c.id); return drawn ? { ...c, drawn } : c; }) : collections;

export const film = (value: Json): string => isFilm(value) ? filmFrame(value) : '';
type Records = { [id: string]: Body };
/** Where a page that is off the site is drawn, so that it can still be worked on. Nobody else can have this address. */
export const NOWHERE = '/not-on-the-site-yet_';

/** Why an entry of the site’s own collection has no page, as far as the template shows it. */
export type Why = { why: 'unfilled'; /** What has to be filled in. */ fields: string[]; /** It then has one, whatever is in them. */ sure: boolean } | { why: 'unseen' }
  | { why: 'left-out'; /** Alone it would have one; it may have one that doesn’t say so; it has none. */ how: 'beside' | 'unknown' | 'none' } | { why: 'unnamed'; path: string };
/** What only the site’s template can say, because it takes drawing its pages. In the admin the answer comes later: until then each says the same as when it can’t be told, and `missed` counts that. */
export interface Facts {
  readonly missed: number;
  /** Whether a page shows this field of the site’s own collection to visitors. Undefined when that can’t be told. */
  shows(fieldId: string): boolean | undefined;
  /** Null for one that has its page. */
  why(id: string): Why | null;
  /** Whether a new entry of that collection has a page, with nothing in it. */
  fresh(): boolean;
  /** The first page the template lists for a site with nothing on it but this entry. */
  first(id: string): PageLink | undefined;
  /** The entries whose fields the page at this address shows, in its order. */
  on(path: string, of?: string): string[];
  /** Whether it can say now all that was read of an earlier one. */
  knows(earlier: Facts): boolean;
}
/** Everything on the site as this person has it. */
export interface Everything extends Pick<WholeSite, 'pages' | 'lost'> { draws?: DrawnCollection[] | undefined; records: Records; entries: { [id: string]: { collection: string; body: Body } }; collections: Collection[]; facts: Facts }
/** The site’s own entries, and those of its parts, out of all there are. */
export function entriesOf(collections: Collection[], entries: Everything['entries']): { records: Records; parts: Records } {
  const records: Records = {}, parts: Records = {}, main = collections.find(c => c.main)?.id, part = new Set(collections.filter(c => c.part).map(c => c.id));
  for (const [id, e] of Object.entries(entries)) if (e.collection === main) records[id] = e.body; else if (part.has(e.collection)) parts[id] = e.body;
  return { records, parts };
}
/** What `work` says of the site, or undefined if it had to do without something that is still being asked. */
export function settled<T>(all: Everything | null, work: () => T): { said: T } | undefined { const before = all?.facts.missed, said = work(); return all?.facts.missed === before ? { said } : undefined; }
/** The entry whose own page is at this address, but for `except`. */
/** Whether a page in the list is that of an entry an owner’s collection has, and not one that is edited as a page. */
const drawnIn = (all: Pick<Everything, 'entries' | 'records' | 'collections' | 'pages'>, id: string) => all.collections.some(c => c.drawn && c.id === all.entries[id]?.collection), ofEntry = (all: Pick<Everything, 'entries' | 'records' | 'collections' | 'pages'>, p: SitePage) => p.entry !== undefined && drawnIn(all, p.entry);
/** The entry whose own page is at this address, but for `except`. */
export const recordOf = (all: Pick<Everything, 'entries' | 'records' | 'collections' | 'pages'>, path: string, except?: string) => all.pages.find(p => p.path === path && p.entry !== except && ofEntry(all, p))?.entry ?? path.split('/').find(part => part !== except && Object.hasOwn(all.records, part));
/** The address that the page of an entry with these words would have, and the field it is made from. Null for one of a collection that the site’s code gives no pages. */
export function madeAddress(c: Collection | undefined, id: string, body: Body): { path: string; field: string } | null {
  if (c?.drawn?.path === undefined || c.nameField === undefined) return null;
  // One that only owners get never goes out, so it is no part of an address either.
  const its = c.drawn.address, own = its !== undefined && !c.fields.some(f => f.id === its && f.shared === false) && typeof body[its] === 'string' && inAddress(body[its]) !== '' ? its : c.nameField;
  return { path: drawn(c.drawn, { name: c.nameField, entries: { [id]: Object.fromEntries([c.nameField, ...(own === c.nameField ? [] : [own])].map(f => [f, body[f] ?? null])) } })[0]!.path!, field: own };
}
/** Where an entry has its own page. */
export const pageOf = (all: Pick<Everything, 'entries' | 'records' | 'collections' | 'pages'>, id: string) => all.pages.find(p => p.entry === id)?.path ?? (Object.hasOwn(all.records, id) ? addressIn(all.pages, id) : undefined);

/** What to call an entry: its name, or what kind of thing it is. */
export const titleOf = (all: Pick<Everything, 'entries' | 'collections'>, id: string): string => {
  const e = all.entries[id], c = all.collections.find(c => c.id === e?.collection);
  if (id === DETAILS || id === DESIGN) return c?.label ?? id;
  const name = c?.nameField ? e?.body[c.nameField] : undefined;
  return typeof name === 'string' && name.trim() ? name : `Untitled ${lower(c?.label ?? 'entry')}`;
};
export const fieldOf = (all: Pick<Everything, 'collections'>, id: string) => { for (const c of all.collections) { const f = c.fields.find(f => f.id === id); if (f) return { c, f }; } return undefined; };


/** Whose a marked part of a page is: what the template says, or the end of the mark’s ID, or the one entry that has such a field. */
export function ownerOf(all: Pick<Everything, 'entries' | 'collections'>, { id, fieldIds, entry }: Occurrence): string | undefined {
  const last = id.slice(id.lastIndexOf(':') + 1), named = [entry, last].find(x => x !== undefined && Object.hasOwn(all.entries, x));
  if (named !== undefined) return named;
  const part = fieldOf(all, fieldIds[0] ?? '')?.c.part, only = part === 'details' ? DETAILS : part === 'design' ? DESIGN : undefined;
  return only && Object.hasOwn(all.entries, only) ? only : undefined;
}

export const blank = (words: string): RenderedPage => ({ occurrences: [], html: `<!doctype html><html lang="en"><head><title>${words}</title><style>body{display:grid;place-items:center;min-height:90vh;margin:0;padding:0 24px;font:16px/24px system-ui,sans-serif;text-align:center}</style></head><body><p>${words}</p></body></html>` });

export interface SitePreviewOptions {
  code: SiteCode; collections: Collection[]; content: SiteContent; pictures: Pictures;
  /** The entry that is open. Its draft comes with each question. */
  entry: { id: string; collection: string }; lists: ChoiceState;
  /** Whose page is on screen, when that is another entry’s. */
  on?: string | undefined;
  /** Where an entry is edited. */
  address(id: string): string;
  /** What one destination serves at an address, from its own release. */
  served(path: string, destinationId: string): Promise<RenderedPage>;
}
/** The site around one entry, as it is stored: every page, the entry’s own under the address it was listed at, and the others that it shows on. */
export interface Around { pages: SitePage[]; home?: string | undefined; links: string[] }

/** The whole site, drawn around one entry’s open draft. Make a new one when what it is made from changes. `around` is what was found of the site as it is in `content`. */
export function sitePreview(o: SitePreviewOptions, around: Around): PreviewAdapter {
  const { code, collections, content, entry, address, served } = o, part = collections.find(c => c.id === entry.collection)?.part, kept = part === 'pages';
  const entries: Everything['entries'] = { ...content.entries, [entry.id]: { collection: entry.collection, body: content.entries[entry.id]?.body ?? {} } }, all = { pages: around.pages, entries, collections, ...entriesOf(collections, entries) };
  const { home, pages } = around;
  const called = ({ path, label }: PageLink) => { const id = recordOf(all, path, entry.id), one = collections.find(c => c.id === all.entries[id ?? '']?.collection); return id === undefined ? label : one && Object.values(entries).filter(e => e.collection === one.id).length > 1 ? `Each ${lower(one.label)}, such as ${titleOf(all, id)}` : titleOf(all, id); };
  const links: PageLink[] = [...(home === undefined ? [] : [{ path: home, label: home === NOWHERE ? 'This page, off the site' : kept ? 'This page' : 'Its own page' }]), ...around.links.flatMap(path => { const page = pages.find(p => p.path === path); return page ? [{ path, label: called(page) }] : []; })];
  return {
    pages: () => links,
    reach: path => pages.filter(p => p.path === path).map(({ path, label }) => ({ path, label }))[0],
    async render({ path, source, still }) {
      if (source.kind === 'served') return served(path, source.destinationId);
      if (source.kind !== 'draft') throw new Error('A fixed copy has its own screen');
      return (await editorsPage(o, path, source.body, { of: o.on, still }))!;
    },
    showing: async ({ fieldId, body, still }) => {
      const found = new Set(await code.showing(o, entry, fieldId, body, links.map(l => l.path), still));
      return links.filter(l => found.has(l.path));
    },
  };
}
/** One page with a draft in it, and what on it can be chosen. With `strict` it is null where the site has no such page. `off` is a page to draw although it is off the site. */
async function editorsPage(o: SitePreviewOptions, path: string, body: Body, how: { of?: string | undefined; off?: string | undefined; strict?: true; still?: (() => boolean) | undefined }): Promise<RenderedPage | null> {
  const { code, collections, content, entry, address } = o, page = await code.page(o, path, body, how);
  if (!page) return null;
  if (page === 'needs a template') return blank('Choose a template to see this page.');
  const all = { entries: { ...content.entries, [entry.id]: { collection: entry.collection, body } }, collections };
  return { ...page, occurrences: page.occurrences.flatMap((o): Occurrence[] => {
    const id = ownerOf(all, o);
    if (id === entry.id) return [{ id: o.id, fieldIds: o.fieldIds }];
    if (id === undefined || content.mayChange && !content.mayChange.includes(id)) return []; // It isn’t theirs to change, so nothing offers it.
    const labels = o.fieldIds.map(f => fieldOf(all, f)?.f.label ?? f).join(', '), title = titleOf(all, id);
    return [{ id: o.id, fieldIds: o.fieldIds, other: { says: id === DETAILS || id === DESIGN ? `${labels} in ${title}` : `${labels} of ${title}`, href: address(id), entry: id } }];
  }) };
}

/** Any page of the site to work on, whoever’s it is, or null where there is none. `entry` is the one whose draft is open now, or nothing yet. Areas of entries that this person can’t change are plain page content. */
export async function anyPage(o: SitePreviewOptions, path: string, body: Body, how: { of?: string | undefined; off?: string | undefined; still?: (() => boolean) | undefined } = {}): Promise<RenderedPage | null> {
  const page = await editorsPage(o, path, body, { ...how, strict: true });
  return page && { ...page, occurrences: page.occurrences.filter(x => (o.content.mayChange ?? []).includes(x.other ? x.other.entry! : o.entry.id)) };
}
/** One page to look at, with nothing to choose: as visitors would have it if the whole draft were published now, or as an editor has it. `off` as above. */
export async function lookAt(o: Pick<SitePreviewOptions, 'code' | 'collections' | 'content' | 'pictures'>, path: string, as: 'visitor' | 'editor', how: { of?: string | undefined; off?: string | undefined; still?: (() => boolean) | undefined } = {}): Promise<RenderedPage> {
  const page = await o.code.look(o, path, as, how);
  return page === 'needs a template' ? blank('Choose a template to see this page.') : { ...page, occurrences: [] };
}

/** A page in the list of pages. */
export interface Listed extends SitePage { /** How many pages above it that it is under. */ level: number; /** The site’s own entry whose page this is. */ record?: string; /** Its design, for one that is edited here. */ template?: string; /** Another page has the same address. */ twice?: true }
/** Every page: those at an address, in its order and under each other, those of the site’s entries, and the ones that are off the site. */
export function listed(all: Everything): { site: Listed[]; records: Listed[]; off: Listed[] } {
  const templates = all.collections.find(c => c.part === 'pages')?.templates ?? [], pages = all.collections.find(c => c.part === 'pages')?.id;
  const times = new Map<string, number>(), designOf = (id: string) => templates.find(t => t.id === all.entries[id]?.body[PAGE.template])?.label;
  for (const { path } of all.pages) times.set(path, (times.get(path) ?? 0) + 1);
  const order = (a: { path: string }, b: { path: string }) => a.path === b.path ? 0 : a.path === '/' || b.path !== '/' && a.path < b.path ? -1 : 1;
  const rows = all.pages.map((p): Listed => {
    const mine = ofEntry(all, p), record = mine ? p.entry : p.entry === undefined ? p.path.split('/').find(id => Object.hasOwn(all.records, id)) : undefined, template = p.entry === undefined || mine ? undefined : designOf(p.entry);
    const above = p.path.split('/').slice(1, -1).map((_, i, parts) => `/${parts.slice(0, i + 1).join('/')}`);
    return { ...p, ...(record === undefined ? {} : { record, label: titleOf(all, record) }), ...(template ? { template } : {}), ...(times.get(p.path)! > 1 ? { twice: true as const } : {}), level: above.filter(a => times.has(a)).length };
  }).sort(order);
  const on = new Set(all.pages.flatMap(p => p.entry ?? []));
  const off = Object.keys(all.entries).filter(id => all.entries[id]!.collection === pages && !on.has(id)).map((id): Listed => {
    const { [PAGE.path]: path } = all.entries[id]!.body, template = designOf(id);
    return { path: typeof path === 'string' ? path : '', label: titleOf(all, id), entry: id, level: 0, ...(template ? { template } : {}) };
  }).sort((a, b) => a.label < b.label ? -1 : 1);
  return { site: rows.filter(r => r.record === undefined), records: rows.filter(r => r.record !== undefined), off };
}
