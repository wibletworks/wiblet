import SCHEMA from 'wiblet:collection';
import type { Body } from './contract.ts';
import { EntryField, type Field, type Picture } from './fields.ts';
import { current, here, stop } from './now.ts';
import type { EntryFields } from './wiblet.ts';

const TYPES = { text: 'text', longText: 'long-text', date: 'date', picture: 'image', choice: 'choice' } as const;
/** The IDs of the fields with this type. Any word will do for the types until a project has its own list. */
type Of<T extends string> = [keyof EntryFields] extends [never] ? string : { [id in keyof EntryFields]: EntryFields[id] extends T ? id : never }[keyof EntryFields];
const distance = (a: string, b: string): number => {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => [...next, j ? Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1])) : i], []);
  return row[b.length]!;
};
const FIELDS = [...SCHEMA.fields, ...SCHEMA.ready];

/** One entry of the site’s collection. Its fields are those in wiblet.json, and are printed and pressed like the page’s own. */
export class Entry {
  readonly id: string;
  /** The address of its page, if it has one. */
  readonly path: string;
  readonly #values: Body;
  constructor(id: string, path: string, values: Body) { this.id = id; this.path = path; this.#values = values; }
  /** What it is called. */
  get title(): Field { return this.#field('text', SCHEMA.titleField, this.constructor); }
  text(id: Of<'text'>): Field { return this.#field('text', id, this.text); }
  longText(id: Of<'long-text'>): Field { return this.#field('longText', id, this.longText); }
  date(id: Of<'date'>): Field { return this.#field('date', id, this.date); }
  picture(id: Of<'image'>): Field<Picture> { return this.#field('picture', id, this.picture); }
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
for (const { id, type } of FIELDS) if (!(id in Entry.prototype) && id !== 'path') Object.defineProperty(Entry.prototype, id, { get() {
  const as = Object.entries(TYPES).find(([, t]) => t === type)?.[0], at = new Error('here');
  if (!asked.has(id)) asked.set(id, { says: `${id} is a field of an entry, and entry.${id} gives nothing.`, fix: `write entry.${as}('${id}').`, get stack() { return at.stack; } });
  return undefined;
} });
/** What stands in for an entry while Wiblet looks for fields. */
export const standIn = (): Body => Object.fromEntries(FIELDS.map(f => [f.id, sample(f.type)]));
export const sample = (type: string): unknown => type === 'date' ? '2027-03-06' : type === 'image' ? { asset: 'sample', alt: 'Sample' } : type === 'colour' ? '#336699' : 'Sample';
export const unwritten = (): Body => Object.fromEntries(SCHEMA.fields.map(f => [f.id, null]));
export const titleOf = (values: Body): string => String(values[SCHEMA.titleField] ?? '');

/** The pages of a site’s entries, one each. */
export class EntryPages<P = unknown> {
  readonly path: string; readonly body: P; readonly at: Error;
  constructor(path: string, body: P, at: Error) { this.path = path; this.body = body; this.at = at; }
  of(id: string): string { return `${this.path === '/' ? '' : this.path}/${id}`; }
}
/** Every entry that this person can see, by ID. A new site has none. */
export function useEntries(): Entry[] {
  const now = current() ?? stop('There are no entries yet while the template loads.', 'ask for them inside a component.', here(useEntries));
  return Object.entries(now.records).map(([id, values]) => new Entry(id, now.addressOf(id), values));
}
