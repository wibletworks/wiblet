import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Body, Field, RecordSchema, SiteParts } from '../src/contracts.ts';
import { DESIGN, DETAILS, MENU, MENUS, PAGE } from '../src/site.ts';
import type { Collection, CollectionField, SiteContent } from '../connected/connection.ts';
import { gallery, quarry } from './example-template.ts';

interface Manifest { id: string; name: string; template: string; schema: RecordSchema; parts?: SiteParts; pictures?: { id: string; label: string; file: string }[]; records?: { [list: string]: { id: string; label: string }[] } }
export interface ExampleSite { id: string; name: string; template: string; collections: Collection[]; content: SiteContent; pictures: { [id: string]: { id: string; label: string; src: string } }; lists: { [field: string]: { value: string; label: string }[] } }

/** What a project’s own code says that people edit, beside its wiblet.json. */
const code: { [name: string]: { parts?: unknown } } = { 'quarry-steps': quarry, gallery };
/** One of the projects in this repository as a site that has just been imported, for tests of the admin. Its exhibitions come from the fixtures, which a real import leaves out. */
export function exampleSite(name: string): ExampleSite {
  const at = (file: string) => fileURLToPath(new URL(`../../../projects/${name}/${file}`, import.meta.url)), json = <T>(file: string) => JSON.parse(readFileSync(at(file), 'utf8')) as T;
  const site = json<Manifest>('wiblet.json'), records = json<{ [id: string]: Body }>('fixtures.json'), { schema } = site, parts: SiteParts = { ...site.parts, ...code[name]?.parts as SiteParts | undefined };
  const entries: SiteContent['entries'] = {}, add = (collection: string, id: string, body: Body) => { entries[id] = { collection, revision: 1, body }; };
  const main = schema.label.toLowerCase(), empty = (fields: Field[]) => Object.fromEntries(fields.map(f => [f.id, null]));
  const lists = Object.fromEntries(schema.fields.flatMap(f => f.type === 'choice' ? [[f.id, (site.records?.[(f as unknown as { records: string }).records] ?? []).map(e => ({ value: e.id, label: e.label }))]] : []));
  for (const [id, body] of Object.entries(records)) add(main, id, { ...empty(schema.fields), ...body });
  const collections: Collection[] = [{ id: main, label: schema.label, plural: schema.plural ?? `${schema.label}s`, main: true, nameField: schema.titleField, mayAdd: true, fields: schema.fields as CollectionField[] }];
  if (parts.pages) {
    const { fields, templates, start } = parts.pages;
    collections.push({ id: 'pages', label: 'Page', plural: 'Pages', part: 'pages', nameField: PAGE.title, mayAdd: true, templates, fields: [
      { id: PAGE.title, label: 'Title', type: 'text', display: 'title' }, { id: PAGE.path, label: 'Address', type: 'address' },
      { id: PAGE.template, label: 'Template', type: 'option', of: templates.map(t => ({ value: t.id, label: t.label })) }, ...fields as CollectionField[]] });
    for (const p of start) add('pages', p.id, { ...empty(fields), ...p.values, [PAGE.title]: p.title, [PAGE.path]: p.path, [PAGE.template]: p.template });
  }
  if (parts.menus) {
    collections.push({ id: 'menus', label: 'Menu', plural: 'Menus', part: 'menus', nameField: MENU.name, mayAdd: false, fields: [{ id: MENU.name, label: 'Name', type: 'text' }, { id: MENU.items, label: 'Items', type: 'menu' }] });
    for (const m of parts.menus) add('menus', `${MENUS}${m.id}`, { [MENU.name]: m.label, [MENU.items]: m.start });
  }
  for (const [part, id, label] of [['details', DETAILS, 'Site details'], ['design', DESIGN, 'Design']] as const) {
    const has = parts[part];
    if (!has) continue;
    collections.push({ id: part, label, plural: label, part, nameField: (has.fields.find(f => f.type === 'text' && f.display === 'title') ?? has.fields[0])!.id, mayAdd: false, fields: has.fields as CollectionField[] });
    add(part, id, { ...empty(has.fields), ...has.start });
  }
  const pictures = Object.fromEntries((site.pictures ?? []).map(p => [p.id, { id: p.id, label: p.label, src: `data:image/svg+xml;base64,${readFileSync(at(p.file)).toString('base64')}` }]));
  const called = Object.fromEntries(Object.values(pictures).map(p => [p.id, p.label])), images = collections.flatMap(c => c.fields).filter(f => f.type === 'image').map(f => [f.id, called]);
  const names = Object.fromEntries([...images, ...Object.entries(lists).map(([f, of]) => [f, Object.fromEntries(of.map(o => [o.value, o.label]))])]);
  return { id: site.id, name: site.name, template: at(site.template), collections, content: { mark: '1', entries, names, mayChange: Object.keys(entries) }, pictures, lists };
}
