import type { Body, Field, Json, PageTemplate, RecordSchema } from '../../../admin/src/contracts.ts';
import { DESIGN, DETAILS, MENU, PAGE, pageFields, type Part } from '../../../admin/src/site.ts';
import type { DesignEntries } from './design.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';

/** One collection as it is now. */
export interface Kind { id: string; revision: number; schema: RecordSchema; /** An owner put it away. Its entries are in no draft that counts, and what is served of them stays until a copy leaves it out. */ gone?: true }
/** A field that an owner put away, and who did. */
export type PutAway = { field: Field; by: string; /** Its collection, and whether that is the site’s own. */ kind: string; own: boolean };
/** The same for the site’s own pages, menus, details or design settings. */
export interface PartKind extends Kind { part: Part; retired: Field[]; templates: PageTemplate[] }
/** What a site’s entries hold, and which of them are only linked to. Read for each request, because an owner can change it while the server runs. */
export interface Structure {
  /** The collection whose entries have pages. */
  schema: RecordSchema;
  /** Fields the site’s project no longer has. Drafts and releases keep what is in them, so an earlier design can still be drawn. No new copy takes a change to one. */
  retired: Field[];
  /** Fields that an owner put away, by ID, in the site’s own collection and in any other. They count as empty in every draft, so the next copy can leave out what is served of them. What is in them stays in the drafts. */
  away: ReadonlyMap<string, PutAway>;
  /** Every collection by ID, but for the site’s own parts. None on a site from before they were recorded. */
  kinds: { [id: string]: Kind };
  /** The site’s own parts by collection. */
  parts: { [id: string]: PartKind };
  /** What each link field names: pictures, a list that came with the project, or a collection. */
  links: { [fieldId: string]: string };
  /** Whether the site’s project no longer has it, for a field of its records or of its parts. */
  gone(fieldId: string): boolean;
  /** A field anywhere on the site. Its ID is used once there. */
  field(id: string): Field | undefined;
  label(fieldId: string): string;
  /** The collection of an entry that an owner’s collection has, such as an artist. Undefined for one of the site’s own collection, and for a part. */
  linked(recordId: string): Kind | undefined;
  /** Whether the page design draws the entries of this one’s collection itself. Any other of an owner’s goes out only as the name something links to. */
  drawn(recordId: string): boolean;
  /** A field that only owners get. It never goes out. */
  closed(fieldId: string): boolean;
  /** What this design draws of a collection. Nothing of one that only owners can see, whatever its code asks for. */
  asks(design: DesignEntries | undefined, collection: string): DesignEntries[string]['fields'] | undefined;
  /** The part an entry belongs to. Undefined for any other entry. */
  part(recordId: string): PartKind | undefined;
  /**
   * The fields of an entry that can go out. Of one that is only linked to, that is its name, and of one that the design draws, those it asks for too. Of one with pages, also those that were put away. Of a page, those that the template
   * in the first of these bodies shows, or else the next. A menu’s own name is only for whoever edits it.
   */
  counted(recordId: string, ...bodies: (Body | undefined)[]): Field[];
  /** Where a value leads: to a picture, to something in a list, or to an entry. A menu can lead to several. `kind` is as in `links`. */
  targets(fieldId: string, v: Json | undefined): { kind: string; id: string }[];
  titleField(recordId: string): string;
  /** What to call an entry: the first of these bodies that has a title, or else its ID. One that is only linked to goes by what it is, as its ID says nothing. A menu goes by its name now, because no copy holds that. */
  title(recordId: string, ...bodies: (Body | undefined)[]): string;
  /** The revision of the main collection and of those these entries are in. */
  revisions(recordIds: string[]): { [collection: string]: number };
}

interface Stored { id: string; own: boolean; nameField: string; revision: number; part: Part | null; definition: Omit<RecordSchema, 'titleField'> & { retired?: Field[]; away?: (Field & { by: string; at: string; before: string[]; with?: string })[]; putAway?: { by: string; at: string }; templates?: PageTemplate[] } }

/** `otherwise` is what the site came with, for one whose fields were never put in the database, and `asked` what the page design draws of an owner’s collections. */
export async function structureOf(value: Value, site: string, otherwise: RecordSchema, asked: DesignEntries = {}): Promise<Structure> {
  const { links, collections, entries, menus, closed, apart } = JSON.parse((await value(`SELECT json_build_object(
    'links', (SELECT coalesce(json_object_agg(field, kind), '{}') FROM link_fields WHERE site = $1),
    'collections', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'own', c.owner = 'project', 'nameField', c.name_field, 'revision', n.revision, 'part', (SELECT p.part FROM site_parts p WHERE p.site = c.site AND p.collection = c.id), 'definition', n.definition)), '[]') FROM collections c CROSS JOIN LATERAL newest(c.site, c.id) n WHERE c.site = $1),
    'entries', (SELECT coalesce(json_object_agg(e.name, e.collection), '{}') FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection WHERE e.site = $1 AND c.owner = 'site'),
    'menus', (SELECT coalesce(json_object_agg(e.name, entry_name($1, e.name)), '{}') FROM site_parts p JOIN entry_collections e ON e.site = p.site AND e.collection = p.collection WHERE p.site = $1 AND p.part = 'menus'),
    'closed', (SELECT coalesce(json_agg(id), '[]') FROM collection_fields WHERE site = $1 AND NOT shared),
    'apart', (SELECT coalesce(json_agg(id), '[]') FROM collections WHERE site = $1 AND seen_by = 'owners'))`, [site]))!) as { links: Structure['links']; collections: Stored[]; entries: { [recordId: string]: string }; menus: { [id: string]: string | null }; closed: string[]; apart: string[] };
  // The Workbench’s lists come from the server one draft at a time, so a stored field has none.
  const plain = (fields: Field[]) => fields.map(f => f.type === 'choice' || f.type === 'image' || f.type === 'document' ? { ...f, options: [] } : f);
  const kindOf = ({ id, revision, nameField, definition: { label, plural, fields, putAway } }: Stored): Kind => ({ id, revision, ...(putAway ? { gone: true as const } : {}), schema: { label, ...(plural ? { plural } : {}), titleField: nameField, fields: plain(fields) } });
  const kinds = Object.fromEntries(collections.filter(c => !c.part).map((c): [string, Kind] => [c.id, kindOf(c)]));
  const parts = Object.fromEntries(collections.filter(c => c.part).map((c): [string, PartKind] => [c.id, { ...kindOf(c), part: c.part!, retired: plain(c.definition.retired ?? []), templates: c.definition.templates ?? [] }]));
  const main = collections.find(c => c.own), own = main?.id, schema = own === undefined ? otherwise : kinds[own]!.schema, retired = plain(main?.definition.retired ?? []);
  // With a collection every field of it goes, its name too.
  const away = new Map(collections.filter(c => !c.part).flatMap(c => [...(c.definition.away ?? []), ...(c.definition.putAway ? c.definition.fields.map(f => ({ ...f, by: c.definition.putAway!.by, at: '', before: [] })) : [])]
    .map(({ by, at: _, before: __, with: ___, ...f }: Field & { by: string; at: string; before: string[]; with?: string }): [string, PutAway] => [f.id, { field: plain([f as Field])[0]!, by, kind: c.id, own: c.own }])));
  const fields = new Map([...Object.values(parts).flatMap(k => k.retired), ...retired, ...[...away.values()].map(a => a.field), ...schema.fields, ...Object.values({ ...kinds, ...parts }).flatMap(k => k.schema.fields)].map(f => [f.id, f]));
  const lost = new Set([...retired, ...Object.values(parts).flatMap(k => k.retired)].map(f => f.id));
  const inside = <T>(of: { [id: string]: T }, id: string) => Object.hasOwn(entries, id) ? of[entries[id]!] : undefined;
  const linked = (id: string) => inside(kinds, id), part = (id: string) => inside(parts, id), titleField = (id: string) => (linked(id) ?? part(id))?.schema.titleField ?? schema.titleField;
  const hidden = new Set(closed), asks: Structure['asks'] = (design, id) => design && Object.hasOwn(design, id) && !apart.includes(id) ? design[id]!.fields : undefined, its = (k: Kind) => asks(asked, k.id);
  const inside_ = (v: Json | undefined, key: string) => v && typeof v === 'object' && !Array.isArray(v) ? v[key] : null, idIn = (v: Json | undefined) => typeof v === 'string' && v ? [v] : [];
  return {
    schema, retired, away, kinds, parts, links, linked, part, titleField, drawn: id => { const k = linked(id); return !!k && !!its(k); }, closed: id => hidden.has(id), asks, gone: id => lost.has(id), field: id => fields.get(id), label: id => fields.get(id)?.label ?? id,
    counted(id, ...bodies) {
      const k = linked(id), p = part(id), off = away.size ? [...away.values()] : [];
      if (k) return k.gone ? k.schema.fields.filter(f => f.id === k.schema.titleField) : [...k.schema.fields, ...off.flatMap(a => a.kind === k.id ? a.field : [])].filter(f => f.id === k.schema.titleField || Object.hasOwn(its(k) ?? {}, f.id) && !hidden.has(f.id));
      if (!p) return away.size ? [...schema.fields, ...off.flatMap(a => a.own ? a.field : [])] : schema.fields;
      return p.part === 'pages' ? pageFields(p.schema.fields, p.templates, bodies.map(b => b?.[PAGE.template]).find(t => t)) : p.schema.fields.filter(f => f.id !== MENU.name);
    },
    targets: (field, v) => fields.get(field)?.type === 'menu' ? (Array.isArray(v) ? v : []).flatMap(i => idIn(Object(i).entry)).map(id => ({ kind: Object.hasOwn(entries, id) ? entries[id]! : own!, id }))
      : links[field] ? idIn(links[field] === 'asset' ? inside_(v, 'asset') : links[field] === '_file' ? inside_(v, 'file') : v).map(id => ({ kind: links[field]!, id })) : [],
    title: (id, ...bodies) => (id === DETAILS || id === DESIGN) && part(id)?.schema.label || (bodies.map(b => b?.[titleField(id)]).find((t): t is string => typeof t === 'string' && t.trim() !== '') ?? menus[id] ?? (linked(id) ?? part(id))?.schema.label ?? id),
    revisions: ids => Object.fromEntries([...(own === undefined ? [] : [kinds[own]!]), ...ids.flatMap(id => linked(id) ?? part(id) ?? [])].map(k => [k.id, k.revision])),
  };
}
