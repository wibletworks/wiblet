// What only the site’s own template can say about where things show. It is worked out by asking it, behind the wall (inside.ts), with nothing but
// what this person may read. `on-site.ts` puts it into words.
import { PAGE } from '../../src/site.ts';
import type { Body, Json, PageLink } from '../../src/contracts.ts';
import type { CollectionField } from '../connection.ts';
import { isEmpty, kept, mainOf, pagesByEntry, realPages as listed, seesAll, some } from '../on-site.ts';
import type { Facts, Why } from '../site-preview.ts';
import { film } from '../site-preview.ts';
import { everything, shownOn, type Drawable, type Look } from './template.ts';

/** Entries that aren’t there, to try the template with. No entry gets such an ID. */
const NOBODY = ['wiblet-sample-one', 'wiblet-sample-two', 'wiblet-sample-three', 'wiblet-sample-four'] as const;
const attempt = <T>(what: () => T): T | undefined => { try { return what(); } catch { return undefined; } };

/** The site’s code draws what this leads to, so a page can find it there by its ID. */
const drawnTo = (all: Drawable, f: CollectionField) => !!f.target && all.collections.some(c => c.drawn && c.id === f.target);
/** Two of a collection that has names, or as many as there are, and then one that isn’t there. */
const realIn = (all: Drawable, collection: string): string[] => { const name = all.collections.find(c => c.id === collection)?.nameField ?? ''; return [...some(Object.entries(all.entries).filter(([, e]) => e.collection === collection && !isEmpty(e.body[name])).map(([id]) => id), 2), 'sample-a', 'sample-b'].slice(0, 2); };
const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10);
/** Values a field could have, none like another. A date is one that has passed and one to come. Nothing for a type that can’t be made up. */
const samples = (f: CollectionField, from?: Drawable): Json[] => from && f.type === 'choice' && drawnTo(from, f) ? realIn(from, f.target!) : f.type === 'date' ? [day(-400), day(400)] : f.type === 'image' ? [{ asset: 'sample-a', alt: 'Sample A' }, { asset: 'sample-b', alt: 'Sample B' }] : f.type === 'document' ? [{ file: 'sample-a' }, { file: 'sample-b' }] : f.type === 'video' ? [{ from: 'youtube', id: 'sample-fi-a', title: 'Sample A' }, { from: 'youtube', id: 'sample-fi-b', title: 'Sample B' }] : f.type === 'choice' ? ['sample-a', 'sample-b']
  : f.type === 'option' ? (f.of ?? []).slice(0, 8).map(o => o.value) : f.type === 'colour' ? ['#010203', '#fdfcfb'] : f.type === 'text' || f.type === 'long-text' ? ['Sample A', 'Sample B'] : [];

/** The site’s own pages, menus and settings, for trying, and a few entries of each collection that its code draws. One page of each template stands for the rest, because each drawing copies them all. */
const partsOf = kept<[string, { collection: string; body: Body }][]>();
/** The site with these entries of its own collection in place of the ones there are, all of it copied: a template that fills a gap in what it gets must not fill it in what is on screen. */
function withOnly(all: Drawable, records: { [id: string]: Body }): Drawable | undefined {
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
const emptySite = kept<Drawable | undefined>();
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
const showsField = (all: Drawable, fieldId: string): boolean | undefined => shows(all, fieldId, () => {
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
    const kinds = (site: Drawable) => { const own = new Set(pagesByEntry(site).values()), rest = listed(site).filter(p => !own.has(p.path)); return [...own, ...rest.filter(p => p.entry !== undefined).map(p => p.path), ...rest.filter(p => p.entry === undefined).slice(0, MOST).map(p => p.path)]; };
    const paths = new Set(tried.flatMap(s => kinds(s!)));
    if (tried.some(s => listed(s!).some(p => !paths.has(p.path)))) unsure = true;
    for (const path of paths) {
      const draw = (s: Drawable | undefined): string | null | undefined => { if (!listed(s!).some(p => p.path === path)) return null; const html = attempt(() => s!.template.render({ path, records: s!.records, purpose: 'public', look: plainly, ...s!.at(path) }).html); return typeof html === 'string' ? html : undefined; };
      const drawn = sites.map(draw), others = without.map(draw), there = drawn.filter(d => typeof d === 'string');
      if (field.type === 'choice' && !(drawnTo(all, field) && new Set(there).size > 1) ? made.some((v, n) => drawn[n]?.includes(label(fieldId, String(v)))) : new Set(there).size > 1) return true;
      if (new Set([...drawn, ...others]).size > 1 || [...drawn, ...others].includes(undefined)) unsure = true;
    }
  }
  return unsure ? undefined : false;
});


const reasons = kept<Why | null>();
const whyOf = (all: Drawable, id: string): Why | null => reasons(all, id, () => {
  const main = mainOf(all.collections), body = Object.hasOwn(all.records, id) ? all.records[id] : undefined;
  if (!main || !body || pagesByEntry(all).has(id)) return null;
  const its = (site: Drawable | undefined) => !!site && pagesByEntry(site).has(id), alone = withOnly(all, { [id]: body });
  // Every gap filled, and then each one emptied again that it does without.
  const gaps = main.fields.filter(f => Object.hasOwn(body, f.id) && isEmpty(body[f.id]) && samples(f).length);
  const fill = (n: number, fields = gaps): Body => ({ ...body, ...Object.fromEntries(fields.map(f => [f.id, samples(f)[Math.min(n, samples(f).length - 1)]!])) }), makes = (b: Body) => its(withOnly(all, { [id]: b }));
  const n = alone && gaps.length && !its(alone) ? [1, 0].find(n => makes(fill(n))) : undefined;
  if (n !== undefined) {
    const filled = fill(n), needs = gaps.filter(f => { if (!makes({ ...filled, [f.id]: body[f.id]! })) return true; filled[f.id] = body[f.id]!; return false; });
    // It holds for any value, and beside the other entries too. Copying a great many of those for each one would take too long.
    const sure = Object.keys(all.records).length <= 100 && [0, 1].every(n => makes(fill(n, needs)) && its(withOnly(all, { ...all.records, [id]: fill(n, needs) })));
    return { why: 'unfilled', fields: needs.map(f => f.id), sure };
  }
  if (!seesAll(all.collections)) return { why: 'unseen' };
  if (its(alone)) return { why: 'left-out', how: 'beside' };
  // An address of its own changes with its name, or with its ID. One of a list or of a year doesn’t.
  const none = emptySite(all, '', () => withOnly(all, {})), there = new Set(none && listed(none).map(p => p.path)), more = (site: Drawable | undefined) => none && site ? listed(site).filter(p => !there.has(p.path)).map(p => p.path) : [];
  const mine = more(alone), otherwise = [more(withOnly(all, { [NOBODY[0]]: body })), ...(main.nameField && Object.hasOwn(body, main.nameField) ? [more(withOnly(all, { [id]: { ...body, [main.nameField]: `${body[main.nameField] ?? ''} sample` } }))] : [])];
  const path = mine.find(p => otherwise.some(o => o.length > 0 && !o.includes(p)));
  return path !== undefined ? { why: 'unnamed', path } : { why: 'left-out', how: mine.length || !alone || !none ? 'unknown' : 'none' };
});

/** Nothing on the site but one entry, and that one empty. */
const NONE = { pages: {}, menus: {}, details: {}, design: {} };
/** Everything of this kind that can be asked about a site. It is worked out when it is asked for, and once. */
export const factsOf = (site: () => Drawable): Facts => ({
  missed: 0,
  shows: fieldId => showsField(site(), fieldId),
  why: id => whyOf(site(), id),
  fresh() { const all = site(), main = mainOf(all.collections), tried = main && withOnly(all, { [NOBODY[0]]: Object.fromEntries(main.fields.map(f => [f.id, null])) }); return !!tried && pagesByEntry(tried).has(NOBODY[0]); },
  first(id) { const [page] = attempt(() => site().template.pages({ [id]: {} }, structuredClone(NONE))) ?? []; return page && ({ path: page.path, label: page.label } satisfies PageLink); },
  on: (path, of) => shownOn(site(), path, of),
  knows: () => true,
});
