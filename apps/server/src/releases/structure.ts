import type { Body, Field, RecordSchema } from '../../../admin/src/contracts.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';

/** One collection as it is now. */
export interface Kind { id: string; revision: number; schema: RecordSchema }
/** What a site’s entries hold, and which of them are only linked to. Read for each request, because an owner can change it while the server runs. */
export interface Structure {
  /** The collection whose entries have pages. */
  schema: RecordSchema;
  /** Fields the site’s project no longer has. Drafts and releases keep what is in them, so an earlier design can still be drawn. No new copy takes a change to one. */
  retired: Field[];
  /** Every collection by ID. None on a site from before they were recorded. */
  kinds: { [id: string]: Kind };
  /** What each link field names: pictures, a list that came with the project, or a collection. */
  links: { [fieldId: string]: string };
  /** A field anywhere on the site. Its ID is used once there. */
  field(id: string): Field | undefined;
  label(fieldId: string): string;
  /** The collection of an entry that has no pages of its own, such as an artist. Undefined for one that has. */
  linked(recordId: string): Kind | undefined;
  /** The fields of an entry that can go out. Of one that is only linked to, that is its name. */
  counted(recordId: string): Field[];
  titleField(recordId: string): string;
  /** What to call an entry: the first of these bodies that has a title, or else its ID. One that is only linked to goes by what it is, as its ID says nothing. */
  title(recordId: string, ...bodies: (Body | undefined)[]): string;
  /** The revision of the main collection and of those these entries are in. */
  revisions(recordIds: string[]): { [collection: string]: number };
}

interface Stored { id: string; own: boolean; nameField: string; revision: number; definition: Omit<RecordSchema, 'titleField'> & { retired?: Field[] } }

/** `otherwise` is what the site came with, for one whose fields were never put in the database. */
export async function structureOf(value: Value, site: string, otherwise: RecordSchema): Promise<Structure> {
  const { links, collections, entries } = JSON.parse((await value(`SELECT json_build_object(
    'links', (SELECT coalesce(json_object_agg(field, kind), '{}') FROM link_fields WHERE site = $1),
    'collections', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'own', c.owner = 'project', 'nameField', c.name_field, 'revision', n.revision, 'definition', n.definition)), '[]') FROM collections c CROSS JOIN LATERAL newest(c.site, c.id) n WHERE c.site = $1),
    'entries', (SELECT coalesce(json_object_agg(e.name, e.collection), '{}') FROM entry_collections e JOIN collections c ON c.site = e.site AND c.id = e.collection WHERE e.site = $1 AND c.owner = 'site'))`, [site]))!) as { links: Structure['links']; collections: Stored[]; entries: { [recordId: string]: string } };
  // The Workbench’s lists come from the server one draft at a time, so a stored field has none.
  const plain = (fields: Field[]) => fields.map(f => f.type === 'choice' || f.type === 'image' ? { ...f, options: [] } : f);
  const kinds = Object.fromEntries(collections.map(({ id, revision, nameField, definition: { label, plural, fields } }): [string, Kind] => [id, { id, revision, schema: { label, ...(plural ? { plural } : {}), titleField: nameField,
    fields: plain(fields) } }]));
  const main = collections.find(c => c.own), own = main?.id, schema = own === undefined ? otherwise : kinds[own]!.schema, retired = plain(main?.definition.retired ?? []);
  const fields = new Map([...retired, ...schema.fields, ...Object.values(kinds).flatMap(k => k.schema.fields)].map(f => [f.id, f]));
  const linked = (id: string) => Object.hasOwn(entries, id) ? kinds[entries[id]!] : undefined, titleField = (id: string) => (linked(id)?.schema ?? schema).titleField;
  return {
    schema, retired, kinds, links, linked, titleField, counted: id => { const k = linked(id); return k ? k.schema.fields.filter(f => f.id === k.schema.titleField) : schema.fields; }, field: id => fields.get(id), label: id => fields.get(id)?.label ?? id,
    title: (id, ...bodies) => bodies.map(b => b?.[titleField(id)]).find((t): t is string => typeof t === 'string' && t.trim() !== '') ?? linked(id)?.schema.label ?? id,
    revisions: ids => Object.fromEntries([...(own === undefined ? [] : [kinds[own]!]), ...ids.flatMap(id => linked(id) ?? [])].map(k => [k.id, k.revision])),
  };
}
