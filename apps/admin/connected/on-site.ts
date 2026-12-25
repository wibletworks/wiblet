// Whether what is in a collection has a page on the site and, if not, why and what puts it right. One answer for every screen.
// It is worked out by asking the site’s own template, with nothing but what this person may read. What can’t be known isn’t said.
import { PAGE, type Body, type Json } from '../src/index.ts';
import type { Collection, CollectionField } from './connection.ts';
import { everything, film, type Everything, type Look } from './site-preview.ts';
import { a, lower } from './words.ts';

/** What stands in the way of a page, in words for whoever is looking. */
export interface NoPage {
  /**
   * `stopped`: the site’s template fails. `unlinked`: only the site’s own collection has pages, and nothing there names these.
   * `unshown`: something names them, and no page that was tried shows it. `unfilled`: it gets a page once `fields` are filled in.
   * `unnamed`: a page seems to be its own, and the address doesn’t say whose it is. `left-out`: the template makes none, and
   * doesn’t say why. `unseen`: this person sees none, and may not see everything it depends on. `closed`: the site’s code asks for
   * these, and only owners can see them, so all that goes out is the name of one that something links to.
   */
  why: 'closed' | 'stopped' | 'unlinked' | 'unshown' | 'unfilled' | 'unnamed' | 'left-out' | 'unseen';
  /** What is so, as whole sentences. */
  says: string;
  /** What puts it right, as whole sentences. */
  fix: string;
  /** Who can: someone who edits, an owner, or whoever looks after the site’s code. */
  by: 'editor' | 'owner' | 'developer';
  /** Only for `unfilled`: the IDs of those fields. */
  fields?: string[];
}
/** A field that names an entry of this collection, and what `showsField` says of it. */
export interface NamedIn { collection: Collection; field: CollectionField; shown: boolean | undefined }
export interface OnSite {
  /** How many of its entries have a page of their own. `unknown` while the site is read, while its template fails, and for a collection without entries whose template may look at what is in one. */
  own: 'all' | 'some' | 'none' | 'unknown';
  /** One quiet sentence on where it shows. Empty while that isn’t known. */
  where: string;
  /** What is wrong with the collection as a whole. Null when nothing is, when only some entries lack a page, and, but for a template that stops, when this person may not see all that it depends on. */
  problem: NoPage | null;
  /** The entries this person can read that have no page, only for the site’s own collection. One of an owner’s collection has one or none, all alike. */
  without: string[];
  /** Only for a collection an owner made that has no pages: where its entries are named on others that go out. */
  named: NamedIn[];
}

const stopped: NoPage = { why: 'stopped', says: 'The site’s template stopped while it was listing its pages, so none of them can be shown.', fix: 'A developer who looks after the site’s code has to correct the template. Everything written here is safe.', by: 'developer' };
/** Entries that aren’t there, to try the template with. No entry gets such an ID. */
const NOBODY = ['wiblet-sample-one', 'wiblet-sample-two', 'wiblet-sample-three', 'wiblet-sample-four'] as const;
const isEmpty = (v: Json | undefined) => v === undefined || v === null || v === '' || Array.isArray(v) && !v.length;
const attempt = <T>(what: () => T): T | undefined => { try { return what(); } catch { return undefined; } };
/** So many of these, from all through the list. */
const some = <T>(of: T[], most: number): T[] => of.length <= most ? of : Array.from({ length: most }, (_, n) => of[Math.floor(n * of.length / most)]!);
/** Keeps one answer for each key, for as long as the site it is about. */
function kept<T>(): (all: Everything, key: string, work: () => T) => T {
  const known = new WeakMap<Everything, Map<string, T>>();
  return (all, key, work) => { const mine = known.get(all) ?? new Map<string, T>(); known.set(all, mine); if (!mine.has(key)) mine.set(key, work()); return mine.get(key)!; };
}
const mainOf = (collections: Collection[]) => collections.find(c => c.main);
/** Whether this person sees every collection and field. The server says who owns what only to those who do. To anyone else a page can be missing for something they don’t know of. */
const seesAll = (collections: Collection[]) => mainOf(collections)?.owner !== undefined;

/** The site’s code draws what this leads to, so a page can find it there by its ID. */
const drawnTo = (all: Everything, f: CollectionField) => !!f.target && all.collections.some(c => c.drawn && c.id === f.target);
/** Two of a collection that has names, or as many as there are, and then one that isn’t there. */
const realIn = (all: Everything, collection: string): string[] => { const name = all.collections.find(c => c.id === collection)?.nameField ?? ''; return [...some(Object.entries(all.entries).filter(([, e]) => e.collection === collection && !isEmpty(e.body[name])).map(([id]) => id), 2), 'sample-a', 'sample-b'].slice(0, 2); };
const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
/** Values a field could have, none like another. A date is one that has passed and one to come. Nothing for a type that can’t be made up. */
const samples = (f: CollectionField, from?: Everything): Json[] => from && f.type === 'choice' && drawnTo(from, f) ? realIn(from, f.target!) : f.type === 'date' ? [day(-400), day(400)] : f.type === 'image' ? [{ asset: 'sample-a', alt: 'Sample A' }, { asset: 'sample-b', alt: 'Sample B' }] : f.type === 'document' ? [{ file: 'sample-a' }, { file: 'sample-b' }] : f.type === 'video' ? [{ from: 'youtube', id: 'sample-fi-a', title: 'Sample A' }, { from: 'youtube', id: 'sample-fi-b', title: 'Sample B' }] : f.type === 'choice' ? ['sample-a', 'sample-b']
  : f.type === 'option' ? (f.of ?? []).slice(0, 8).map(o => o.value) : f.type === 'colour' ? ['#010203', '#fdfcfb'] : f.type === 'text' || f.type === 'long-text' ? ['Sample A', 'Sample B'] : [];

/** The site’s own pages, menus and settings, for trying, and a few entries of each collection that its code draws. One page of each template stands for the rest, because each drawing copies them all. */
const partsOf = kept<[string, { collection: string; body: Body }][]>();
/** The site with these entries of its own collection in place of the ones there are, all of it copied: a template that fills a gap in what it gets must not fill it in what is on screen. */
function withOnly(all: Everything, records: { [id: string]: Body }): Everything | undefined {
  const main = mainOf(all.collections)?.id, pages = all.collections.find(c => c.part === 'pages')?.id;
  if (main === undefined) return undefined;
  const parts = partsOf(all, '', () => { const seen = new Set<Json | undefined>(), drawn = new Map(all.collections.filter(c => c.drawn).map(c => [c.id, realIn(all, c.id)])); return Object.entries(all.entries).filter(([id, { collection, body }]) => {
    if (drawn.has(collection)) return drawn.get(collection)!.includes(id);
    if (collection !== pages) return collection !== main && all.collections.some(c => c.part && c.id === collection);
    if (body[PAGE.path] !== '/' && seen.has(body[PAGE.template])) return false;
    seen.add(body[PAGE.template]); return true;
  }); });
  return attempt(() => everything(all.code, all.collections, structuredClone({ entries: Object.fromEntries([...parts, ...Object.entries(records).map(([id, body]): [string, { collection: string; body: Body }] => [id, { collection: main, body }])]) })));
}
const emptySite = kept<Everything | undefined>();
/** What a template listed that could be a page. An import checks this, but only with the project’s own fixtures. */
const listed = (site: Everything) => site.pages.filter(p => typeof p?.path === 'string');

const addresses = kept<Map<string, string>>();
/** Where each entry has its page. One of the site’s own collection has the first address with its ID between two slashes. One of an owner’s says itself whose it is. */
export const pagesByEntry = (all: Everything): ReadonlyMap<string, string> => addresses(all, '', () => {
  const found = new Map<string, string>();
  const drawn = new Set(all.collections.filter(c => c.drawn).map(c => c.id));
  for (const { path, entry } of listed(all)) if (entry !== undefined) { if (drawn.has(all.entries[entry]?.collection ?? '') && !found.has(entry)) found.set(entry, path); } else for (const part of path.split('/')) if (Object.hasOwn(all.records, part) && !found.has(part)) found.set(part, path);
  return found;
});

/** So many entries are tried at once, and so many of the pages that are neither an entry’s nor kept here. */
const FEW = 16, MOST = 10;
/** With ends, so that `artist` isn’t found in `guest-artist`. */
const label = (fieldId: string, value: string) => `[${fieldId} ${value}]`;
const plainly: Look = Object.assign((fieldId: string, value: string) => ({ label: label(fieldId, value), src: `data:,${encodeURIComponent(value)}` }), { film });
const shows = kept<boolean | undefined>();
/**
 * Whether a page shows this field of the site’s own collection to visitors. Pages are drawn with several values and with none, for
 * invented entries with something in every field and then for some that are here. True when a page differs from one value to
 * another. False when none that was tried did, which is strong but no proof: a template can wait for something rare. Undefined
 * when that would say too much: a page couldn’t be drawn, the field only decides whether something is there, no value can be made
 * up, or this person doesn’t see every field.
 */
export const showsField = (all: Everything, fieldId: string): boolean | undefined => shows(all, fieldId, () => {
  const main = mainOf(all.collections), field = main?.fields.find(f => f.id === fieldId);
  if (!main || !field) return undefined;
  const made = samples(field, all), full = (n: number): Body => Object.fromEntries(main.fields.map(f => { const s = samples(f, all); return [f.id, s[Math.min(n, s.length - 1)] ?? null]; }));
  /** Open now, as an exhibition can be: what has a start has passed it, and what has an end hasn’t. */
  const now = Object.fromEntries(main.fields.filter(f => f.type === 'date').map((f, n) => [f.id, samples(f)[f.notBefore || n % 2 ? 1 : 0]!]));
  // Those that hold something first. A field that was just added is empty in all of them.
  const has = Object.entries(all.records).filter(([, body]) => !isEmpty(body[fieldId])), hasnt = Object.entries(all.records).filter(([, body]) => isEmpty(body[fieldId])), here = [...some(has, FEW), ...some(hasnt, Math.max(0, FEW - has.length))];
  let unsure = !made.length || !seesAll(all.collections);
  for (const records of [Object.fromEntries(NOBODY.map(id => [id, full(0)])), Object.fromEntries(NOBODY.map(id => [id, full(1)])), Object.fromEntries(NOBODY.map(id => [id, { ...full(0), ...now }])), Object.fromEntries(here)]) {
    if (!Object.keys(records).length) continue;
    const given = (value: Json) => withOnly(all, Object.fromEntries(Object.entries(records).map(([id, body]) => [id, { ...body, [fieldId]: value }])));
    const sites = made.map(given), without = [given(null), withOnly(all, records)], tried = [...sites, ...without];
    if (tried.some(s => !s)) { unsure = true; continue; }
    const kinds = (site: Everything) => { const own = new Set(pagesByEntry(site).values()), rest = listed(site).filter(p => !own.has(p.path)); return [...own, ...rest.filter(p => p.entry !== undefined).map(p => p.path), ...rest.filter(p => p.entry === undefined).slice(0, MOST).map(p => p.path)]; };
    const paths = new Set(tried.flatMap(s => kinds(s!)));
    if (tried.some(s => listed(s!).some(p => !paths.has(p.path)))) unsure = true;
    for (const path of paths) {
      const draw = (s: Everything | undefined): string | null | undefined => { if (!listed(s!).some(p => p.path === path)) return null; const html = attempt(() => s!.template.render({ path, records: s!.records, purpose: 'public', look: plainly, ...s!.at(path) }).html); return typeof html === 'string' ? html : undefined; };
      const drawn = sites.map(draw), others = without.map(draw), there = drawn.filter(d => typeof d === 'string');
      if (field.type === 'choice' && !(drawnTo(all, field) && new Set(there).size > 1) ? made.some((v, n) => drawn[n]?.includes(label(fieldId, String(v)))) : new Set(there).size > 1) return true;
      if (new Set([...drawn, ...others]).size > 1 || [...drawn, ...others].includes(undefined)) unsure = true;
    }
  }
  return unsure ? undefined : false;
});

const listOf = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
const reasons = kept<NoPage | null>();
/** Why one entry of the site’s own collection has no page. Null when it has one, and when it isn’t such an entry. */
export const whyNoPage = (all: Everything, id: string): NoPage | null => reasons(all, id, () => {
  const main = mainOf(all.collections), body = Object.hasOwn(all.records, id) ? all.records[id] : undefined;
  if (!main || !body || pagesByEntry(all).has(id)) return null;
  const one = lower(main.label), its = (site: Everything | undefined) => !!site && pagesByEntry(site).has(id), alone = withOnly(all, { [id]: body });
  // Every gap filled, and then each one emptied again that it does without.
  const gaps = main.fields.filter(f => Object.hasOwn(body, f.id) && isEmpty(body[f.id]) && samples(f).length);
  const fill = (n: number, fields = gaps): Body => ({ ...body, ...Object.fromEntries(fields.map(f => [f.id, samples(f)[Math.min(n, samples(f).length - 1)]!])) }), makes = (b: Body) => its(withOnly(all, { [id]: b }));
  const n = alone && gaps.length && !its(alone) ? [1, 0].find(n => makes(fill(n))) : undefined;
  if (n !== undefined) {
    const filled = fill(n), needs = gaps.filter(f => { if (!makes({ ...filled, [f.id]: body[f.id]! })) return true; filled[f.id] = body[f.id]!; return false; }), names = listOf(needs.map(f => f.label)), are = needs.length > 1 ? 'are' : 'is';
    // It holds for any value, and beside the other entries too. Copying a great many of those for each one would take too long.
    const sure = Object.keys(all.records).length <= 100 && [0, 1].every(n => makes(fill(n, needs)) && its(withOnly(all, { ...all.records, [id]: fill(n, needs) })));
    const knows = seesAll(all.collections);
    return { why: 'unfilled', by: 'editor', fields: needs.map(f => f.id), says: knows ? `This ${one} has no page yet, because ${names} ${are} empty.` : `You can’t see a page for this ${one}. ${names} ${are} empty, which may be why.`,
      fix: knows && sure ? `Fill in ${names}. The site’s template then makes its page.` : knows ? `Fill in ${names}. The site’s template needs ${needs.length > 1 ? 'them' : 'it'} before it can make a page.` : `Fill in ${names}, or ask a site administrator whether it has a page already.` };
  }
  if (!seesAll(all.collections)) return { why: 'unseen', by: 'owner', says: `You can’t see a page for this ${one}.`, fix: 'Ask a site administrator whether it should have one.' };
  if (its(alone)) return { why: 'left-out', by: 'developer', says: `The site’s template makes a page for this ${one} by itself, but not beside the others. It may show only so many.`, fix: 'A developer who looks after the site’s code can say which it shows, and change that.' };
  // An address of its own changes with its name, or with its ID. One of a list or of a year doesn’t.
  const none = emptySite(all, '', () => withOnly(all, {})), there = new Set(none && listed(none).map(p => p.path)), more = (site: Everything | undefined) => none && site ? listed(site).filter(p => !there.has(p.path)).map(p => p.path) : [];
  const mine = more(alone), otherwise = [more(withOnly(all, { [NOBODY[0]]: body })), ...(main.nameField && Object.hasOwn(body, main.nameField) ? [more(withOnly(all, { [id]: { ...body, [main.nameField]: `${body[main.nameField] ?? ''} sample` } }))] : [])];
  const path = mine.find(p => otherwise.some(o => o.length > 0 && !o.includes(p)));
  if (path !== undefined) return { why: 'unnamed', by: 'developer', says: `The page ${path} seems to be this ${one}’s, but its address doesn’t have the ${one}’s ID between two slashes. So Wiblet can’t tell, and can’t show the page beside the fields.`, fix: `A developer has to make the template use each ${one}’s ID as one part of its address.` };
  if (mine.length || !alone || !none) return { why: 'left-out', by: 'developer', says: `Wiblet finds no page of this ${one}’s own. A page of its own has the ${one}’s ID in its address.`, fix: 'A developer who looks after the site’s code can say why there is none, and change it there.' };
  return { why: 'left-out', by: 'developer', says: `The site’s template makes no page for this ${one}.`, fix: 'A developer who looks after the site’s code can say why, and change it there.' };
});

/** What the entries without a page have in common, for a collection where none has one. */
function whyNone(all: Everything, c: Collection, ids: string[]): NoPage | null {
  const found = some(ids, 5).map(id => whyNoPage(all, id)!), one = lower(c.label), [first] = found;
  if (!first) return null;
  const same = found.every(f => f.why === first.why);
  return { why: same ? first.why : 'left-out', by: same ? first.by : 'editor', says: first.why === 'unfilled' && same ? `No ${one} has a page yet.` : `The site’s template makes no page for any ${one} that Wiblet can recognise.`,
    fix: same && first.why !== 'unfilled' ? first.fix : 'Open one to see why.' };
}

/**
 * Whether the entries of a collection have pages, and what to do if not. `all` is undefined while the site is read, and null when
 * its template stopped. The collections and entries are the ones this person can see, so no sentence here can name another.
 * Pages, menus and settings have screens of their own and nothing to say here.
 */
export function onSite(all: Everything | null | undefined, collections: Collection[], id: string): OnSite {
  const c = collections.find(x => x.id === id), nothing: OnSite = { own: 'unknown', where: '', problem: null, without: [], named: [] };
  if (!c || c.part || all === undefined) return nothing;
  if (all === null) return { ...nothing, problem: stopped };
  const one = lower(c.label), many = lower(c.plural), main = mainOf(collections);
  if (c.main) {
    const sees = seesAll(collections), has = pagesByEntry(all), ids = Object.keys(all.records), without = ids.filter(id => !has.has(id));
    if (!ids.length) {
      const tried = withOnly(all, { [NOBODY[0]]: Object.fromEntries(c.fields.map(f => [f.id, null])) });
      return tried && pagesByEntry(tried).has(NOBODY[0]) ? { ...nothing, own: 'all', where: sees ? `A new ${one} gets a page of its own.` : '' } : nothing;
    }
    if (!without.length) return { ...nothing, own: 'all', where: sees ? `Each ${one} has a page of its own.` : `You can see a page for each ${one}.` };
    if (without.length < ids.length) return { ...nothing, own: 'some', without, where: sees ? `Wiblet finds a page for ${ids.length - without.length} of ${ids.length} ${many}.` : `You can see a page for ${ids.length - without.length} of ${ids.length} ${many}.` };
    const problem = whyNone(all, c, without);
    return { ...nothing, own: 'none', without, where: sees ? problem?.why === 'unfilled' ? `No ${one} has a page yet.` : `Wiblet finds no page for any ${one}.` : `You can’t see a page for any ${one}.`, problem: sees ? problem : null };
  }
  if (c.drawn) {
    const lists = c.drawn.path === undefined, { address } = c.drawn, by = address === undefined ? undefined : c.fields.find(f => f.id === address && f.shared !== false)?.label; // One that only owners get is no part of an address.
    return { ...nothing, own: lists ? 'none' : 'all', where: lists ? `The site’s pages list ${many}. They have no pages of their own.` : `Each ${one} has a page of its own, at an address made from its ${by === undefined ? 'name' : lower(by)}.` };
  }
  // What the site’s code asks for of another collection shows. Its own template has to be tried.
  const named = [...(main?.fields ?? []).filter(f => f.target === c.id).map((field): NamedIn => ({ collection: main!, field, shown: showsField(all, field.id) })),
    ...collections.filter(x => x.drawn).flatMap(x => x.fields.filter(f => f.target === c.id && f.shared !== false && x.drawn!.fields.some(d => d.id === f.id)).map((field): NamedIn => ({ collection: x, field, shown: true })))], shown = named.filter(n => n.shown);
  if (all.code.draws?.some(d => d.id === c.id) && c.seenBy === 'owners') return { ...nothing, own: 'none', where: `${c.plural} have no pages of their own.`, named, problem: { why: 'closed', by: 'owner', says: `The site’s code asks for ${many}, but only owners can see them here, so they have no pages and are in no list. A name still shows where something links to it.`, fix: `Who can see ${many} was chosen when the collection was made. For something that visitors may read, make another collection that everyone can see.` } };
  const quiet = `${c.plural} have no pages of their own.`, result = { ...nothing, own: 'none' as const, named };
  if (shown.length) return { ...result, where: `${quiet} Their names show on the site where ${listOf([...new Set(shown.map(n => n.collection))].map(x => `${a(x.label)} has one as ${shown.filter(n => n.collection === x).map(n => n.field.label).join(' or ')}`))}.` };
  if (!main || !seesAll(collections) || named.some(n => n.shown === undefined)) return { ...result, where: quiet };
  if (named.length) {
    const { field } = named[0]!, an = a(main.label);
    return { ...result, where: quiet, problem: { why: 'unshown', by: 'developer', says: `None of the site’s pages that were tried shows ${many}. ${an[0]!.toUpperCase()}${an.slice(1)} can have one as ${field.label}, but the site’s template doesn’t seem to show that field.`, fix: `A developer has to make the template show the field “${field.label}”, whose ID is ${field.id}.` } };
  }
  const ready = (main.ready ?? []).filter(r => r.type === 'choice' && !main.fields.some(f => f.id === r.id)).map(r => r.label);
  return { ...result, where: quiet, problem: { why: 'unlinked', by: 'owner', says: `No page of the site shows ${many}. The site’s code asks for none of them, and nothing in ${a(main.label)} leads to ${a(c.label)}.`,
    fix: `Add a field to ${main.plural} that links to ${c.plural}, in Collections and fields. ${ready.length ? `The site’s pages are ready to show ${listOf(ready)}. For any other field, a developer then makes the template show it.` : 'A developer then makes the site’s template show it.'} Or a developer gives ${many} pages of their own in the site’s code.` } };
}
