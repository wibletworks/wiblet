// SPDX-License-Identifier: MIT
import SCHEMA from 'wiblet:collection';
import type { Body, DrawnEntry } from './contract.ts';
import { DrawnField, EntryField, labelOf, type DocumentLink, type Film, type Field, type Kind, type Picture } from './fields.ts';
import { current, here, stop, type Named } from './now.ts';
import type { EntryFields } from './wiblet.ts';

const TYPES = { text: 'text', longText: 'long-text', date: 'date', picture: 'image', document: 'document', video: 'video', choice: 'choice' } as const;
/** The IDs of the fields with this type. Any word will do for the types until a project has its own list. */
type Of<T extends string> = [keyof EntryFields] extends [never] ? string : { [id in keyof EntryFields]: EntryFields[id] extends T ? id : never }[keyof EntryFields];
const distance = (a: string, b: string): number => {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => [...next, j ? Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1])) : i], []);
  return row[b.length]!;
};
/** The field that names an entry of the site’s own collection. */
export const TITLE = SCHEMA.titleField;
const FIELDS = [...SCHEMA.fields, ...SCHEMA.ready];

const pathOf = (path: string, of: string, how: string): string => { if (!path) { const now = current(); now?.reading?.nowhere(`${of}\n${how}`, new Error('here')); } return path; };
/** One entry of the site’s collection. Its fields are those in wiblet.json, and are printed and pressed like the page’s own. */
export class Entry {
  readonly id: string;
  readonly #values: Body; readonly #path: string;
  constructor(id: string, path: string, values: Body) { this.id = id; this.#path = path; this.#values = values; }
  /** The address of its page, if it has one. */
  get path(): string { return pathOf(this.#path, 'the site’s entries', 'entryPages(…)'); }
  /** What it is called. */
  get title(): Field { return this.#field('text', SCHEMA.titleField, this.constructor); }
  text(id: Of<'text'>): Field { return this.#field('text', id, this.text); }
  longText(id: Of<'long-text'>): Field { return this.#field('longText', id, this.longText); }
  date(id: Of<'date'>): Field { return this.#field('date', id, this.date); }
  picture(id: Of<'image'>): Field<Picture> { return this.#field('picture', id, this.picture); }
  document(id: Of<'document'>): Field<DocumentLink> { return this.#field('document', id, this.document); }
  video(id: Of<'video'>): Field<Film> { return this.#field('video', id, this.video); }
  choice(id: Of<'choice'>): Field { return this.#field('choice', id, this.choice); }
  #field<V>(as: keyof typeof TYPES, id: string, made: Function): Field<V> {
    const f = FIELDS.find(f => f.id === id), now = current();
    if (!f || f.type !== TYPES[as]) {
      const near = FIELDS.map(f => ({ id: f.id, far: distance(f.id, id) })).sort((a, b) => a.far - b.far)[0], is = f && Object.entries(TYPES).find(([, t]) => t === f.type)?.[0];
      const says = f ? `${id} isn’t written as ${as} in wiblet.json.` : `An entry has no field ${id}.`, fix = f ? `write entry.${is}('${id}').` : near && near.far <= 3 ? `write ${near.id}.` : `use one of ${FIELDS.map(f => f.id).join(', ')}, or add it to "schema" in wiblet.json.`;
      // A page that people look at goes on without it. The check draws the same page, and stops.
      if (!now || now.reading) stop(says, fix, here(made));
      now.leave({ says, fix, stack: here(made).stack });
    }
    const field = new EntryField<V>(this.id, this.#values, id, { type: TYPES[as] }, f?.label ?? id, now?.reading && here(made));
    now?.reading?.note(field, false);
    return field;
  }
}
/** What people write as entry.name in place of entry.text('name'). They get nothing, and the check says so. A component can ask on purpose, to tell an entry from something else. */
export const asked = new Map<string, { says: string; fix: string; stack: string | undefined }>();
for (const { id, type } of FIELDS) if (!(id in Entry.prototype)) Object.defineProperty(Entry.prototype, id, { get() {
  const as = Object.entries(TYPES).find(([, t]) => t === type)?.[0], at = new Error('here');
  if (!asked.has(id)) asked.set(id, { says: `${id} is a field of an entry, and entry.${id} gives nothing.`, fix: `write entry.${as}('${id}').`, get stack() { return at.stack; } });
  return undefined;
} });
/** A collection that an owner makes in the admin, by the ID it has under Collections and fields. */
export class Collection implements Named {
  readonly id: string; readonly label: string; readonly plural: string; readonly at: Error;
  constructor(id: string, label: string, plural: string, at: Error) { this.id = id; this.label = label; this.plural = plural; this.at = at; }
}
/** `label` and `plural` are what the code calls them, for messages about a collection that isn’t there yet. An owner can rename it, and nothing here changes. */
export function collection(id: string, more: { label?: string; plural?: string } = {}): Collection {
  const label = more.label ?? labelOf(id);
  return new Collection(id, label, more.plural ?? (/s$/.test(label) ? label : `${label}s`), here(collection));
}
/** Two files that import each other can’t both come first. Then one has nothing yet of the other. */
export const LATE = 'write const works = collection(\'work\'), with the ID from Collections and fields, in a file of its own that imports none of your pages, and import it from there.';
/** `label` is for messages. `sample` is only for trying the pages, and visitors never see it. */
export interface MoreDrawn { label?: string; sample?: string }
/** One entry of such a collection. Its fields are named here, by the IDs they have in the admin, and nowhere else. */
export class CollectionEntry {
  readonly id: string;
  readonly #its: DrawnEntry; readonly #home: Named;
  constructor(home: Named, its: DrawnEntry) {
    this.id = its.id; this.#its = its; this.#home = home;
    // What people write as entry.client in place of entry.text('client') gives nothing, and the check says so.
    return new Proxy(this, { get: (own, key) => {
      if (typeof key === 'string' && !(key in own) && /^[a-z][\w-]*$/.test(key) && !/^(?:then|key|ref|props|type|toJSON)$/.test(key) && !asked.has(key)) { const at = new Error('here'); asked.set(key, { says: `entry.${key} gives nothing.`, fix: `write entry.text('${key}'), or longText, date, picture, document, video or choice, as it is in the admin.`, get stack() { return at.stack; } }); }
      const is = Reflect.get(own, key, own) as unknown; return typeof is === 'function' ? is.bind(own) : is;
    } });
  }
  /** The address of its page, if it has one. */
  get path(): string { return pathOf(this.#its.path ?? '', this.#home.plural, 'entryPages(…, { of: … })'); }
  /** What it is called. Every entry has this. */
  get title(): Field { const { title, titleField } = this.#its; return new EntryField(this.id, { [titleField]: title }, titleField, { type: 'text' }, 'Name', undefined, true); }
  text(id: string, more?: MoreDrawn): Field { return this.#field({ type: 'text' }, id, more, this.text); }
  longText(id: string, more?: MoreDrawn): Field { return this.#field({ type: 'long-text' }, id, more, this.longText); }
  date(id: string, more?: MoreDrawn): Field { return this.#field({ type: 'date' }, id, more, this.date); }
  picture(id: string, more?: { label?: string }): Field<Picture> { return this.#field({ type: 'image' }, id, more, this.picture); }
  document(id: string, more?: { label?: string }): Field<DocumentLink> { return this.#field({ type: 'document' }, id, more, this.document); }
  video(id: string, more?: { label?: string }): Field<Film> { return this.#field({ type: 'video' }, id, more, this.video); }
  /** The name of what it leads to. `target` is the ID of that collection. */
  choice(id: string, target: string, more?: MoreDrawn): Field { return this.#field({ type: 'choice', target }, id, more, this.choice); }
  #field<V>(kind: Kind, id: string, more: MoreDrawn = {}, made: Function): Field<V> {
    const now = current(), values = now?.reading ? { [id]: now.reading.full ? kind.type === 'choice' ? 'sample-1' : more.sample ?? sample(kind.type) : null } : this.#its.values;
    const field = new DrawnField<V>(this.#home.id, this.id, values, id, kind, more, now && (now.reading || !now.has(this.#home.id, id, kind)) ? here(made) : undefined);
    now?.reading?.note(field, false);
    return field;
  }
}
/** What stands in for an entry while Wiblet looks for fields. */
export const standIn = (): Body => Object.fromEntries(FIELDS.map(f => [f.id, sample(f.type)]));
export const sample = (type: string): unknown => type === 'date' ? '2027-03-06' : type === 'image' ? { asset: 'sample', alt: 'Sample' } : type === 'document' ? { file: 'sample-document' } : type === 'video' ? { from: 'vimeo', id: '76979871', title: 'Sample' } : type === 'colour' ? '#336699' : 'Sample';
export const unwritten = (): Body => Object.fromEntries(SCHEMA.fields.map(f => [f.id, null]));
export const titleOf = (values: Body): string => String(values[SCHEMA.titleField] ?? '');

/** The pages of a site’s entries, one each. */
export class EntryPages<P = unknown> {
  readonly path: string; readonly body: P; readonly at: Error;
  /** The collection they are of, if it isn’t the site’s own, and the field that their addresses end with. */
  readonly home: Named | undefined; readonly address: string | undefined;
  constructor(path: string, body: P, at: Error, home?: Named, address?: string) { this.path = path; this.body = body; this.at = at; this.home = home; this.address = address; }
  of(id: string): string { return `${this.path === '/' ? '' : this.path}/${id}`; }
}
/** Every entry that this person can see. A new site has none. useEntries(works) gives those of a collection made in the admin, by name. */
export function useEntries(): Entry[];
export function useEntries(of: Collection): CollectionEntry[];
export function useEntries(...given: [of?: Collection]): Entry[] | CollectionEntry[] {
  const [of] = given; if (given.length && !(of instanceof Collection)) stop('useEntries(…) is given something that isn’t a collection.', LATE, here(useEntries));
  const now = current() ?? stop('There are no entries yet while the template loads.', 'ask for them inside a component.', here(useEntries));
  if (of) return now.entriesOf(of, () => here(useEntries)).map(its => new CollectionEntry(of, its));
  return Object.entries(now.records).map(([id, values]) => new Entry(id, now.addressOf(id), values));
}
