// Whether what is in a collection has a page on the site and, if not, why and what puts it right. One answer for every screen.
// What only the site’s own template can say comes from `Facts`, worked out with nothing but what this person may read. What can’t be known isn’t said.
import type { Json } from '../src/contracts.ts';
import type { Collection, CollectionField } from './connection.ts';
import type { Everything } from './site-preview.ts';
import { a, lower } from './words.ts';

/** What stands in the way of a page, in words for whoever is looking. */
export interface NoPage {
  /**
   * `stopped`: the site’s template fails. `away`: it can’t be asked just now, and nobody can help that. `unlinked`: only the site’s own collection has pages, and nothing there names these.
   * `unshown`: something names them, and no page that was tried shows it. `unfilled`: it gets a page once `fields` are filled in.
   * `unnamed`: a page seems to be its own, and the address doesn’t say whose it is. `left-out`: the template makes none, and
   * doesn’t say why. `unseen`: this person sees none, and may not see everything it depends on. `closed`: the site’s code asks for
   * these, and only owners can see them, so all that goes out is the name of one that something links to.
   */
  why: 'stopped' | 'closed' | 'away' | 'unlinked' | 'unshown' | 'unfilled' | 'unnamed' | 'left-out' | 'unseen';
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
const away: NoPage = { why: 'away', says: 'The site’s pages can’t be shown just now.', fix: 'This is tried again by itself. If it stays like this, reload this page or use another browser. Everything written here is safe, and you can go on writing.', by: 'editor' };
/** Nothing can be said of any page. */
export const untold = (problem: Pick<NoPage, 'why'> | null | undefined) => problem?.why === 'stopped' || problem?.why === 'away';
export const isEmpty = (v: Json | undefined) => v === undefined || v === null || v === '' || Array.isArray(v) && !v.length;
/** So many of these, from all through the list. */
export const some = <T>(of: T[], most: number): T[] => of.length <= most ? of : Array.from({ length: most }, (_, n) => of[Math.floor(n * of.length / most)]!);
/** Keeps one answer for each key, for as long as the site it is about. */
export function kept<T>(): (all: Everything, key: string, work: () => T) => T {
  const known = new WeakMap<Everything, Map<string, T>>();
  return (all, key, work) => { const mine = known.get(all) ?? new Map<string, T>(); known.set(all, mine); if (!mine.has(key)) mine.set(key, work()); return mine.get(key)!; };
}
export const mainOf = (collections: Collection[]) => collections.find(c => c.main);
/** Whether this person sees every collection and field. The server says who owns what only to those who do. To anyone else a page can be missing for something they don’t know of. */
export const seesAll = (collections: Collection[]) => mainOf(collections)?.owner !== undefined;

/** What a template listed that could be a page. An import checks this, but only with the project’s own fixtures. */
export const realPages = (site: Everything) => site.pages.filter(p => typeof p?.path === 'string');

const addresses = kept<Map<string, string>>();
/** Where each entry has its page. One of the site’s own collection has the first address with its ID between two slashes. One of an owner’s says itself whose it is. */
export const pagesByEntry = (all: Everything): ReadonlyMap<string, string> => addresses(all, '', () => {
  const found = new Map<string, string>();
  const drawn = new Set(all.collections.filter(c => c.drawn).map(c => c.id));
  for (const { path, entry } of realPages(all)) if (entry !== undefined) { if (drawn.has(all.entries[entry]?.collection ?? '') && !found.has(entry)) found.set(entry, path); } else for (const part of path.split('/')) if (Object.hasOwn(all.records, part) && !found.has(part)) found.set(part, path);
  return found;
});

/** Whether a page shows this field of the site’s own collection to visitors, as `Facts` says. */
export const showsField = (all: Everything, fieldId: string): boolean | undefined => all.facts.shows(fieldId);

const listOf = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
/** Why one entry of the site’s own collection has no page. Null when it has one, and when it isn’t such an entry. What is wrong comes from the template, and every word about it from here. */
export function whyNoPage(all: Everything, id: string): NoPage | null {
  const main = mainOf(all.collections), found = main && Object.hasOwn(all.records, id) && !pagesByEntry(all).has(id) ? all.facts.why(id) : null;
  if (!main || !found) return null;
  const one = lower(main.label);
  switch (found.why) {
    case 'unfilled': {
      const needs = main.fields.filter(f => found.fields.includes(f.id)), names = listOf(needs.map(f => f.label)), are = needs.length > 1 ? 'are' : 'is', knows = seesAll(all.collections);
      return { why: 'unfilled', by: 'editor', fields: needs.map(f => f.id), says: knows ? `This ${one} has no page yet, because ${names} ${are} empty.` : `You can’t see a page for this ${one}. ${names} ${are} empty, which may be why.`,
        fix: knows && found.sure ? `Fill in ${names}. The site’s template then makes its page.` : knows ? `Fill in ${names}. The site’s template needs ${needs.length > 1 ? 'them' : 'it'} before it can make a page.` : `Fill in ${names}, or ask a site administrator whether it has a page already.` };
    }
    case 'unseen': return { why: 'unseen', by: 'owner', says: `You can’t see a page for this ${one}.`, fix: 'Ask a site administrator whether it should have one.' };
    case 'unnamed': return { why: 'unnamed', by: 'developer', says: `The page ${found.path} seems to be this ${one}’s, but its address doesn’t have the ${one}’s ID between two slashes. So Wiblet can’t tell, and can’t show the page beside the fields.`, fix: `A developer has to make the template use each ${one}’s ID as one part of its address.` };
    default: return { why: 'left-out', by: 'developer', ...{
      beside: { says: `The site’s template makes a page for this ${one} by itself, but not beside the others. It may show only so many.`, fix: 'A developer who looks after the site’s code can say which it shows, and change that.' },
      unknown: { says: `Wiblet finds no page of this ${one}’s own. A page of its own has the ${one}’s ID in its address.`, fix: 'A developer who looks after the site’s code can say why there is none, and change it there.' },
      none: { says: `The site’s template makes no page for this ${one}.`, fix: 'A developer who looks after the site’s code can say why, and change it there.' },
    }[found.how] };
  }
}

/** What the entries without a page have in common, for a collection where none has one. */
function whyNone(all: Everything, c: Collection, ids: string[]): NoPage | null {
  const found = some(ids, 5).map(id => whyNoPage(all, id)).filter(f => f !== null), one = lower(c.label), [first] = found;
  if (!first) return null;
  const same = found.every(f => f.why === first.why);
  return { why: same ? first.why : 'left-out', by: same ? first.by : 'editor', says: first.why === 'unfilled' && same ? `No ${one} has a page yet.` : `The site’s template makes no page for any ${one} that Wiblet can recognise.`,
    fix: same && first.why !== 'unfilled' ? first.fix : 'Open one to see why.' };
}

/**
 * Whether the entries of a collection have pages, and what to do if not. `all` is undefined while the site is read, and null when
 * its template stopped, or can’t be asked just now (`isAway`). The collections and entries are the ones this person can see, so no sentence here can name another.
 * Pages, menus and settings have screens of their own and nothing to say here.
 */
export function onSite(all: Everything | null | undefined, collections: Collection[], id: string, isAway = false): OnSite {
  const c = collections.find(x => x.id === id), nothing: OnSite = { own: 'unknown', where: '', problem: null, without: [], named: [] };
  if (!c || c.part || all === undefined) return nothing;
  if (all === null) return { ...nothing, problem: isAway ? away : stopped };
  const one = lower(c.label), many = lower(c.plural), main = mainOf(collections);
  if (c.main) {
    const sees = seesAll(collections), has = pagesByEntry(all), ids = Object.keys(all.records), without = ids.filter(id => !has.has(id));
    if (!ids.length) {
      return all.facts.fresh() ? { ...nothing, own: 'all', where: sees ? `A new ${one} gets a page of its own.` : '' } : nothing;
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
  if (all.draws?.some(d => d.id === c.id) && c.seenBy === 'owners') return { ...nothing, own: 'none', where: `${c.plural} have no pages of their own.`, named, problem: { why: 'closed', by: 'owner', says: `The site’s code asks for ${many}, but only owners can see them here, so they have no pages and are in no list. A name still shows where something links to it.`, fix: `Who can see ${many} was chosen when the collection was made. For something that visitors may read, make another collection that everyone can see.` } };
  const quiet = `${c.plural} have no pages of their own.`, result = { ...nothing, own: 'none' as const, named };
  if (shown.length) return { ...result, where: `${quiet} Their names show on the site where ${listOf([...new Set(shown.map(n => n.collection))].map(x => `${a(x.label)} has one as ${shown.filter(n => n.collection === x).map(n => n.field.label).join(' or ')}`))}.` };
  if (!main || !seesAll(collections) || named.some(n => n.shown === undefined)) return { ...result, where: quiet };
  if (named.length) {
    const { field } = named[0]!, an = a(main.label);
    return { ...result, where: quiet, problem: { why: 'unshown', by: 'developer', says: `None of the site’s pages that were tried shows ${many}. ${an[0]!.toUpperCase()}${an.slice(1)} can have one as ${field.label}, but the site’s template doesn’t seem to show that field.`, fix: `A developer has to make the template show the field “${field.label}”, whose ID is ${field.id}.` } };
  }
  if (main.unused) return { ...result, where: quiet, problem: { why: 'unshown', by: 'developer', says: `No page of the site shows ${many}. The site’s code asks for none of them.`, fix: `A developer has to ask for them in the site’s code, as collection('${c.id}').` } };
  const ready = (main.ready ?? []).filter(r => r.type === 'choice' && !main.fields.some(f => f.id === r.id)).map(r => r.label);
  return { ...result, where: quiet, problem: { why: 'unlinked', by: 'owner', says: `No page of the site shows ${many}. The site’s code asks for none of them, and nothing in ${a(main.label)} leads to ${a(c.label)}.`,
    fix: `Add a field to ${main.plural} that links to ${c.plural}, in Collections and fields. ${ready.length ? `The site’s pages are ready to show ${listOf(ready)}. For any other field, a developer then makes the template show it.` : 'A developer then makes the site’s template show it.'} Or a developer gives ${many} pages of their own in the site’s code.` } };
}
