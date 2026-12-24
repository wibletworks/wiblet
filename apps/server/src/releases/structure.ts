import type { Body, Field, RecordSchema } from '../../../admin/src/contracts.ts';
import type { Value } from '../../../../internal/persistence/gateway.ts';

/** One collection as it is now. */
export interface Kind { id: string; revision: number; schema: RecordSchema }
/** What a site’s entries hold. Read for each request, because an owner can change it while the server runs. */
export interface Structure {
  /** The collection whose entries have pages. */
  schema: RecordSchema;
  /** Every collection by ID. None on a site from before they were recorded. */
  kinds: { [id: string]: Kind };
  /** What each link field names: pictures, a list that came with the project, or a collection. */
  links: { [fieldId: string]: string };
  /** A field anywhere on the site. Its ID is used once there. */
  field(id: string): Field | undefined;
  label(fieldId: string): string;
  /** What to call an entry: the first of these bodies that has a title, or else its ID. */
  title(recordId: string, ...bodies: (Body | undefined)[]): string;
  /** The revision of each collection a copy depends on. */
  revisions(): { [collection: string]: number };
}

interface Stored { id: string; own: boolean; nameField: string; revision: number; definition: Omit<RecordSchema, 'titleField'> }

/** `otherwise` is what the site came with, for one whose fields were never put in the database. */
export async function structureOf(value: Value, site: string, otherwise: RecordSchema): Promise<Structure> {
  const { links, collections } = JSON.parse((await value(`SELECT json_build_object(
    'links', (SELECT coalesce(json_object_agg(field, kind), '{}') FROM link_fields WHERE site = $1),
    'collections', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'own', c.owner = 'project', 'nameField', c.name_field, 'revision', n.revision, 'definition', n.definition)), '[]') FROM collections c CROSS JOIN LATERAL newest(c.site, c.id) n WHERE c.site = $1))`, [site]))!) as { links: Structure['links']; collections: Stored[] };
  // The Workbench’s lists come from the server one draft at a time, so a stored field has none.
  const kinds = Object.fromEntries(collections.map(({ id, revision, nameField, definition: { label, fields } }): [string, Kind] => [id, { id, revision, schema: { label, titleField: nameField,
    fields: fields.map(f => f.type === 'choice' || f.type === 'image' ? { ...f, options: [] } : f) } }]));
  const own = collections.find(c => c.own)?.id, schema = own === undefined ? otherwise : kinds[own]!.schema;
  const fields = new Map([...schema.fields, ...Object.values(kinds).flatMap(k => k.schema.fields)].map(f => [f.id, f]));
  return {
    schema, kinds, links, field: id => fields.get(id), label: id => fields.get(id)?.label ?? id,
    title: (id, ...bodies) => bodies.map(b => b?.[schema.titleField]).find((t): t is string => typeof t === 'string' && t !== '') ?? id,
    revisions: () => own === undefined ? {} : { [own]: kinds[own]!.revision },
  };
}
