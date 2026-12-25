import type { Json } from '../src/contracts.ts';
import { formatDate, isDate } from '../src/dates.ts';
import { PAGE, pageFields } from '../src/site.ts';
import type { Collection, SiteContent } from './connection.ts';
import { onSite, whyNoPage } from './on-site.ts';
import type { Everything } from './site-preview.ts';
import { lower } from './words.ts';

/** One thing in an entry that someone has to put right. */
export interface Trouble { /** In a few words, for a list. */ says: string; /** What to do about it, as whole sentences. */ fix: string; /** It can’t be published like this. */ stops: boolean; /** The field to go to. */ field?: string }
type Content = Pick<SiteContent, 'entries'>;

const bare = (v: Json | undefined) => { const { asset, alt } = Object(v) as { asset?: unknown; alt?: unknown }; return typeof asset === 'string' && !!asset && !(typeof alt === 'string' && alt.trim()); };
const blank = (v: Json | undefined) => v === null || v === undefined || typeof v === 'string' && !v.trim();

/**
 * What stops one entry from going out, worked out from what this person can read. A field that they can’t see says nothing, nor
 * does an entry it leads to that they can’t open. A page’s field that its template doesn’t show is left alone, and so is a page
 * off the site, because nothing of either goes out.
 */
export function troublesOf({ entries }: Content, collections: Collection[], id: string): Trouble[] {
  const e = Object.hasOwn(entries, id) ? entries[id] : undefined, c = collections.find(c => c.id === e?.collection);
  if (!e || !c || c.part === 'menus') return [];
  const { body } = e, found: Trouble[] = [], sees = (f: string | undefined): f is string => f !== undefined && Object.hasOwn(body, f);
  if (c.part === 'pages' && !body[PAGE.path]) return [];
  const shown = c.part === 'pages' ? new Set(pageFields(c.fields as never, collections.find(c => c.part === 'pages')?.templates ?? [], body[PAGE.template]).map(f => f.id)) : null;
  const name = c.fields.find(f => f.id === c.nameField);
  if (name && sees(name.id) && blank(body[name.id])) found.push({ says: `${name.label} is empty.`, fix: `Give it a ${lower(name.label)}. It can’t be published without one.`, stops: true, field: name.id });
  for (const f of c.fields) {
    if (!sees(f.id) || shown && !shown.has(f.id)) continue;
    const v = body[f.id], from = f.notBefore, start = from === undefined ? undefined : body[from];
    if (f.type === 'image' && bare(v)) found.push({ says: `${f.label} has no description.`, fix: 'Describe it for people who can’t see it. It can’t be published without that.', stops: true, field: f.id });
    if (f.type === 'date' && isDate(v) && isDate(start) && v < start) { const first = c.fields.find(x => x.id === from)?.label ?? 'the start'; found.push({ says: `${f.label} is before ${first}.`, fix: `${f.label} is ${formatDate(v)} and ${first} is ${formatDate(start)}. Correct one of them. It can’t be published like this.`, stops: true, field: f.id }); }
    const to = f.target !== undefined && typeof v === 'string' && Object.hasOwn(entries, v) ? entries[v] : undefined, kind = to && collections.find(c => c.id === to.collection);
    if (to && kind?.nameField && Object.hasOwn(to.body, kind.nameField) && blank(to.body[kind.nameField])) found.push({ says: `Its ${lower(f.label)} has no name.`, fix: `Open the ${lower(kind.label)} it leads to and fill in ${kind.fields.find(x => x.id === kind.nameField)?.label ?? 'its name'}, or choose another. It can’t be published like this.`, stops: true, field: f.id });
  }
  return found;
}

/** Working out why one entry has no page draws the site’s list of pages again and again, so it is done for so many. */
const WHY = 12;
/** Everything that needs someone, by entry, for one collection. `mayChange` leaves out what this person can’t put right. An entry without a page is only counted when others have one, or when filling something in gives it one: otherwise that is the collection’s own trouble. */
export function troubles(all: Everything | null | undefined, content: Content & Pick<SiteContent, 'mayChange'>, collections: Collection[], id: string): Map<string, Trouble[]> {
  const may = new Set(content.mayChange ?? []), found = new Map<string, Trouble[]>(), c = collections.find(c => c.id === id);
  for (const [entry, e] of Object.entries(content.entries)) if (e.collection === id && may.has(entry)) { const its = troublesOf(content, collections, entry); if (its.length) found.set(entry, its); }
  const site = all && c?.main ? onSite(all, collections, id) : null;
  if (site && all && (site.own === 'some' || site.problem?.why === 'unfilled')) site.without.filter(entry => may.has(entry)).forEach((entry, n) => {
    const why = n < WHY ? whyNoPage(all, entry) : null;
    found.set(entry, [...found.get(entry) ?? [], { says: 'No page yet.', fix: why ? `${why.says} ${why.fix}` : 'Open it to see what is missing.', stops: false, ...(why?.fields?.[0] ? { field: why.fields[0] } : {}) }]);
  });
  return found;
}

/** All of it for one sign, the worst first. */
export const inWords = (of: Trouble[]) => of.map(t => `${t.says} ${t.fix}`).join(' ');
