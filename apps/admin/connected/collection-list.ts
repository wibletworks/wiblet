// What the list of one collection shows of each entry, and in which order. It is worked out from the collection’s own fields and
// from what this person can read, without a browser.
import type { Body, Json } from '../src/contracts.ts';
import { formatDate, isDate } from '../src/dates.ts';
import type { Collection, CollectionField, LastChange, SiteContent } from './connection.ts';
import { titleOf } from './site-preview.ts';
import { outOf, type Trouble } from './trouble.ts';
import { lower } from './words.ts';
import { onDay } from './when.ts';

const short = (iso: string) => formatDate(iso).slice(4);
/** From one day to another, without saying a month or a year twice. */
export function span(from: Json | undefined, to: Json | undefined): string {
  if (!isDate(from)) return isDate(to) ? `Until ${short(to)}` : '';
  if (!isDate(to)) return `From ${short(from)}`;
  if (to < from) return `${short(from)} to ${short(to)}`;
  const [[d, m, y], [, m2, y2]] = [short(from).split(' '), short(to).split(' ')];
  return from === to ? short(from) : `${y !== y2 ? short(from) : m !== m2 ? `${d} ${m}` : d} to ${short(to)}`;
}

/** One column between the name and the state. */
export interface Column {
  key: string; label: string;
  /** What an entry has there, or '' when that is nothing, or isn’t this person’s to see. */
  of(id: string, body: Body): string;
  /** What it is sorted by, when that isn’t the words themselves. */
  by?(id: string, body: Body): string | number;
  /** Which way round someone wants it first. */
  first?: 'down';
  /** It needs more room than the others. */
  long?: true;
  /** What each way round is called, the way up first. */
  ways: readonly [string, string];
}
export const WORDS = ['A to Z', 'Z to A'] as const;
const DAYS = ['earliest first', 'latest first'] as const;
/** So many of the collection’s own fields are in its list. */
const FEW = 3;
/** Fields that tell one entry from another in a few words, the most telling first. A long text, a picture and a colour aren’t among them. */
const RANK: { [type: string]: number } = { choice: 0, date: 1, option: 2, text: 3 };
/** The columns for a collection’s own fields. A start and an end are one. They come from the fields alone, so none appears or goes when the entries are read. */
export function columnsOf(c: Collection, content: Pick<SiteContent, 'entries' | 'names'>, collections: Collection[]): Column[] {
  const ends = new Map(c.fields.filter(f => f.type === 'date' && f.notBefore !== undefined && c.fields.some(x => x.id === f.notBefore && x.type === 'date')).map(f => [f.notBefore!, f])), last = new Set([...ends.values()].map(f => f.id));
  const telling = c.fields.filter(f => f.id !== c.nameField && f.type in RANK && !last.has(f.id)), chosen = new Set([...telling].sort((a, b) => RANK[a.type]! - RANK[b.type]!).slice(0, FEW));
  return telling.filter(f => chosen.has(f)).map((f): Column => {
    const end = ends.get(f.id);
    if (end) return { key: f.id, label: `${f.label} to ${lower(end.label)}`, of: (_, b) => span(b[f.id], b[end.id]), by: (_, b) => String(b[f.id] ?? b[end.id] ?? ''), first: 'down', long: true, ways: DAYS };
    if (f.type === 'date') return { key: f.id, label: f.label, of: (_, b) => isDate(b[f.id]) ? short(b[f.id] as string) : '', by: (_, b) => String(b[f.id] ?? ''), first: 'down', ways: DAYS };
    return { key: f.id, label: f.label, of: (_, b) => said(f, b[f.id], content, collections), ways: WORDS };
  });
}
/** What a field names, in words. One that this person can’t see says so, and never which one it is. */
function said(f: CollectionField, v: Json | undefined, content: Pick<SiteContent, 'entries' | 'names'>, collections: Collection[]): string {
  if (typeof v !== 'string' || !v.trim()) return '';
  if (f.type === 'option') return f.of?.find(o => o.value === v)?.label ?? '';
  if (f.type !== 'choice') return v;
  const names = content.names[f.id];
  return Object.hasOwn(content.entries, v) ? titleOf({ entries: content.entries, collections }, v) : names && Object.hasOwn(names, v) ? names[v]! : 'Not shown to you';
}

/** The picture of each entry, for a collection that has one. */
export const pictureField = (c: Collection): string | undefined => c.fields.find(f => f.type === 'image')?.id;
export const pictureIn = (body: Body | undefined, field: string | undefined): string | undefined => { const v = field === undefined ? undefined : Object(body?.[field]).asset; return typeof v === 'string' && v ? v : undefined; };

/** Which entries lead to each of these, through any field that this person can read. With `only`, those of some collections, through what goes out of them. */
export function usedIn(content: Pick<SiteContent, 'entries'>, collections: Collection[], id: string, only?: (collection: string) => boolean): Map<string, string[]> {
  const found = new Map<string, string[]>(), leads = new Map(collections.map(c => [c.id, (only ? outOf(c) : c.fields).filter(f => f.target === id).map(f => f.id)]));
  for (const [from, { collection, body }] of Object.entries(content.entries)) if (!only || only(collection)) for (const to of new Set((leads.get(collection) ?? []).map(f => body[f]))) if (typeof to === 'string') found.set(to, [...found.get(to) ?? [], from]);
  return found;
}

const clock = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });
/** Who and when, as briefly as it is still clear: a time for today, a day for this year, and a date before that. */
export function lately(last: LastChange | undefined, now = new Date()): string {
  if (!last) return '';
  const at = new Date(last.at), day = onDay(last.at), when = at.toDateString() === now.toDateString() ? clock.format(at) : at.getFullYear() === now.getFullYear() ? day.replace(/ \d{4}$/, '') : day;
  const who = last.agent ?? (last.mine ? 'You' : last.by);
  return who ? `${who}, ${when}` : when;
}

/** One line of the list. */
export interface Line { id: string; title: string; /** Set apart from another with the same title. */ mark?: string; cells: string[]; by: (string | number)[]; state?: 'new' | 'changed' | undefined; last?: LastChange | undefined; trouble: Trouble[] }
export type Show = '' | 'attention' | 'changed';
/** `by` is `~title`, `~last`, or the key of a column. A field can’t have such an ID. */
export interface Order { by: string; down: boolean }
export const fits = (l: Line, show: Show) => show === 'attention' ? l.trouble.length > 0 : show === 'changed' ? l.state !== undefined : true;
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** Every word has to be somewhere in what the line says. */
export function found(lines: Line[], words: string, show: Show = ''): Line[] {
  const wanted = plain(words).split(/\s+/).filter(Boolean);
  return lines.filter(l => { if (!fits(l, show)) return false; if (!wanted.length) return true; const said = plain([l.title, ...l.cells].join(' ')); return wanted.every(w => said.includes(w)); });
}
const words = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** What has nothing there comes last, whichever way round it is. Those that are alike stay in the order they came in. */
export function sorted(lines: Line[], { by, down }: Order, columns: Column[]): Line[] {
  const n = columns.findIndex(c => c.key === by), of = (l: Line): string | number => by === '~last' ? l.last?.at ?? '' : n < 0 ? l.title : l.by[n]!;
  return [...lines].sort((a, b) => {
    const [x, y] = [of(a), of(b)];
    if (x === '' || y === '') return Number(x === '') - Number(y === '');
    return (typeof x === 'number' && typeof y === 'number' ? x - y : words.compare(String(x), String(y))) * (down ? -1 : 1);
  });
}
