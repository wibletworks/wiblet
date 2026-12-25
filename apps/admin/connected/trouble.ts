import type { Json } from '../src/contracts.ts';
import { formatDate, isDate } from '../src/dates.ts';
import { isFilm } from '../../../internal/publishing/players.ts';
import { PAGE, pageFields } from '../src/site.ts';
import type { Collection, SiteContent } from './connection.ts';
import { onSite, showsField, whyNoPage } from './on-site.ts';
import { madeAddress, type Everything } from './site-preview.ts';
import { a, lower } from './words.ts';

/** One thing in an entry that someone has to put right. */
export interface Trouble { /** In a few words, for a list. */ says: string; /** What to do about it, as whole sentences. */ fix: string; /** It can’t be published like this. */ stops: boolean; /** The field to go to. */ field?: string }
type Content = Pick<SiteContent, 'entries' | 'mayChange'>;

const bare = (v: Json | undefined) => { const { asset, alt } = Object(v) as { asset?: unknown; alt?: unknown }; return typeof asset === 'string' && !!asset && !(typeof alt === 'string' && alt.trim()); };
const blank = (v: Json | undefined) => v === null || v === undefined || typeof v === 'string' && !v.trim();

const twice = new WeakMap<Everything, Map<string, string>>();
/** Entries that the site’s code draws whose page has the address of another page too, each with that address. */
function shared(all: Everything): Map<string, string> {
  const known = twice.get(all) ?? new Map<string, string>();
  if (twice.has(all)) return known;
  const at = new Map<string, Everything['pages']>(), drawn = new Set(all.collections.filter(c => c.drawn).map(c => c.id));
  for (const p of all.pages) { const there = at.get(p.path); if (there) there.push(p); else at.set(p.path, [p]); }
  for (const [path, pages] of at) if (pages.length > 1) for (const { entry } of pages) if (entry !== undefined && drawn.has(all.entries[entry]?.collection ?? '')) known.set(entry, path);
  twice.set(all, known);
  return known;
}

/** Whether an entry of this collection goes out by itself: the site’s own, a part of the site, or one of those that the site’s code draws. Another of an owner’s collections goes out only as a name, where one of these leads to it. */
export const goesOut = (collections: Collection[], collection: string | undefined): boolean => { const c = collections.find(c => c.id === collection); return !!c && (!!c.main || !!c.part || !!c.drawn); };
/** The fields of an entry that go out with it. */
export const outOf = (c: Collection) => c.drawn ? c.fields.filter(f => f.id === c.nameField || f.shared !== false && c.drawn!.fields.some(x => x.id === f.id)) : c.fields;
const isUsed = ({ entries }: Content, collections: Collection[], id: string) => Object.values(entries).some(({ collection, body }) => goesOut(collections, collection) && outOf(collections.find(c => c.id === collection)!).some(f => f.target !== undefined && body[f.id] === id));

/**
 * What is wrong with one entry, worked out from what this person can read. A field that they can’t see says nothing, nor does an
 * entry it leads to that they can’t open. What doesn’t go out stops nothing, so it is left alone: a page off the site, a field
 * that no page shows, and all but the name of an entry without pages. `all` is there to tell which fields a page shows.
 */
export function troublesOf(content: Content, collections: Collection[], id: string, all?: Everything | null): Trouble[] {
  const { entries } = content, e = Object.hasOwn(entries, id) ? entries[id] : undefined, c = collections.find(c => c.id === e?.collection);
  if (!e || !c || c.part === 'menus') return [];
  const { body } = e, found: Trouble[] = [], sees = (f: string | undefined): f is string => f !== undefined && Object.hasOwn(body, f);
  if (c.part === 'pages' && !body[PAGE.path]) return [];
  const drawn = c.part === 'pages' ? new Set(pageFields(c.fields as never, collections.find(c => c.part === 'pages')?.templates ?? [], body[PAGE.template]).map(f => f.id)) : null;
  const shown = (f: string) => drawn ? drawn.has(f) : c.drawn ? outOf(c).some(x => x.id === f) : !c.main || !all || showsField(all, f) !== false;
  const name = c.fields.find(f => f.id === c.nameField);
  // Site details and the design go by what they are, and either can go out without its first field.
  if (name && c.part !== 'details' && c.part !== 'design' && sees(name.id) && blank(body[name.id])) found.push({ says: `${name.label} is empty.`, stops: goesOut(collections, c.id) || isUsed(content, collections, id), field: name.id,
    fix: `Give it ${a(name.label)}. ${goesOut(collections, c.id) ? 'It can’t be published without one.' : 'Nothing that uses it can be published before that.'}` });
  if (!goesOut(collections, c.id)) return found;
  const page = all && shared(all).get(id), made = page === undefined ? null : madeAddress(c, id, body);
  if (made) found.push({ says: `Another page has the address ${page} too.`, stops: true, field: made.field,
    fix: `Its address is made from its ${lower(c.fields.find(f => f.id === made.field)?.label ?? 'name')}. Change that here, or give the other page another address. It can’t be published like this.` });
  for (const f of c.fields) {
    if (!sees(f.id)) continue;
    const v = body[f.id], from = f.notBefore, start = from === undefined ? undefined : body[from];
    if (f.type === 'video' && isFilm(v) && !v.title.trim() && shown(f.id)) found.push({ says: `${f.label} has no title.`, fix: 'Give the film one, for people who can’t see it. It can’t be published without that.', stops: true, field: f.id });
    if (f.type === 'image' && bare(v) && shown(f.id)) found.push({ says: `${f.label} has no description.`, fix: 'Describe it for people who can’t see it. It can’t be published without that.', stops: true, field: f.id });
    if (c.main && f.type === 'date' && isDate(v) && isDate(start) && v < start && shown(f.id) && shown(from!)) { const first = c.fields.find(x => x.id === from)?.label ?? 'the start'; found.push({ says: `${f.label} is before ${first}.`, fix: `${f.label} is ${formatDate(v)} and ${first} is ${formatDate(start)}. Correct one of them. It can’t be published like this.`, stops: true, field: f.id }); }
    const to = f.target !== undefined && typeof v === 'string' && Object.hasOwn(entries, v) ? entries[v] : undefined, kind = to && collections.find(c => c.id === to.collection);
    if (to && kind?.nameField && Object.hasOwn(to.body, kind.nameField) && blank(to.body[kind.nameField]) && shown(f.id)) found.push({ says: `Its ${lower(f.label)} has no name.`, stops: true, field: f.id,
      fix: `${!content.mayChange || content.mayChange.includes(v as string) ? `Open the ${lower(kind.label)} it leads to and fill in ${kind.fields.find(x => x.id === kind.nameField)?.label ?? 'its name'}, or choose another.` : 'Choose another, or ask a site administrator to name it.'} It can’t be published like this.` });
  }
  return found;
}

/** Working out why one entry has no page draws the site’s list of pages again and again, so it is done for so many. */
const WHY = 12;
/** Everything that needs someone, by entry, for one collection. `mayChange` leaves out what this person can’t put right. An entry without a page is only counted when others have one, or when filling something in gives it one: otherwise that is the collection’s own trouble. */
export function troubles(all: Everything | null | undefined, content: Content, collections: Collection[], id: string): Map<string, Trouble[]> {
  const mine = content.mayChange && new Set(content.mayChange), may = { has: (entry: string) => !mine || mine.has(entry) }, found = new Map<string, Trouble[]>(), c = collections.find(c => c.id === id);
  for (const [entry, e] of Object.entries(content.entries)) if (e.collection === id && may.has(entry)) { const its = troublesOf(content, collections, entry, all); if (its.length) found.set(entry, its); }
  const site = all && c?.main ? onSite(all, collections, id) : null;
  if (site && all && (site.own === 'some' || site.problem?.why === 'unfilled')) site.without.filter(entry => may.has(entry)).forEach((entry, n) => {
    const why = n < WHY ? whyNoPage(all, entry) : null;
    found.set(entry, [...found.get(entry) ?? [], { says: c!.owner !== undefined ? 'No page yet.' : 'You can’t see a page for it.', fix: !why ? 'Open it to see what is missing.' : c!.owner !== undefined ? `${why.says} ${why.fix}` : why.fix, stops: false, ...(why?.fields?.[0] ? { field: why.fields[0] } : {}) }]);
  });
  return found;
}

/** All of it for one sign, the worst first. */
export const inWords = (of: Trouble[]) => of.map(t => `${t.says} ${t.fix}`).join(' ');
