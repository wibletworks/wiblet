import type { Body as Values, DrawnCollection, DrawnField, Field, Json, MenuItem, Option, PageTemplate, SiteParts } from '../../admin/src/contracts.ts';
import type { HeldEntries } from '../../admin/src/entry-pages.ts';
import { DESIGN, DETAILS, MENU, MENUS, PAGE } from '../../admin/src/site.ts';
import { isWords, plain, SAMPLE_DOCUMENT, unfit, type Records, type Target } from './shapes.ts';

/** What a manifest’s reader lends this one. `wrong` is told where to look. `field` reads one field and says what is wrong with it. */
export interface Reader {
  /** `near` are IDs to look for first where the parts are in code. There a value of a page goes by both, as in “home lead”. */
  wrong(says: string, fix: string, about?: string, near?: string[]): void;
  only(value: { [key: string]: unknown }, keys: string[], about: string): void;
  field(given: unknown): Field | undefined;
  /** What a field links to, once it is read. */
  kind(fieldId: string): string | undefined;
  targets: Target[];
  /** IDs that the project itself uses, for its entries and their fields. */
  taken?: string[];
  /** The parts come from the template’s own code, and not from wiblet.json. */
  inCode?: boolean;
}
/** Wiblet’s own fields and collections. A project with parts can’t use these IDs, and no owner’s field ever gets one. */
export const RESERVED: string[] = [...Object.values(PAGE), ...Object.values(MENU), 'site_pages', 'site_menus', DETAILS, DESIGN];
const PLAIN = /^[a-z][a-z0-9-]{0,62}$/, ADDRESS = /^\/(?!-(\/|$))([A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*)?$/;
/** Where a menu’s link may go. drafts.fits has the same rule. */
const HREF = /^((https?:\/\/[^\s/?#]|mailto:[^\s]|tel:[0-9+])[^\s<>"\\]*|\/([^\s<>"\\/][^\s<>"\\]*)?)$/i;

/** `parts` of a manifest: the pages, menus and settings that people will edit. What is wrong goes to `wrong`, and is left out. */
export function readParts(given: unknown, { wrong, only, field, kind, targets, taken = [], inCode = false }: Reader): SiteParts | undefined {
  if (!plain(given) || !Object.keys(given).length) { wrong('"parts" must have at least one part.', 'write "pages", "menus", "details", "design" or "collections" in it, or remove it.', 'parts'); return undefined; }
  only(given, ['pages', 'menus', 'details', 'design', 'collections'], '"parts"');
  const list = (value: unknown, what: string, about: string): unknown[] => { if (Array.isArray(value)) return value; wrong(`${what} must be a list.`, 'write it in square brackets.', about); return []; };
  const fields = (value: unknown, part: string) => list(value, `The fields of ${part}`, part).flatMap(f => field(f) ?? []);
  /** Those of `values` that fit, by field. */
  const start = (value: unknown, of: Field[], about: string, at: string): Values => {
    if (value === undefined) return {};
    if (!plain(value)) { wrong(`What ${about} starts with isn’t an object.`, 'write { <field ID>: <value> }.', at); return {}; }
    return Object.fromEntries(Object.entries(value).filter(([id, v]) => {
      const f = of.find(x => x.id === id), no = f?.type === 'document' && v !== null ? { says: `The ${id} of ${about} can’t start with a document.`, fix: 'leave it out. People add documents in Media, on the site itself, and choose one here.', at: id } : f ? unfit(f, v, kind(id), targets, about) : { says: `${about.replace(/^the /, 'The ')} has a value for ${id}, which it doesn’t show.`, fix: `use one of ${of.map(x => x.id).join(', ') || 'its fields once it has any'}, or remove it.`, at: id };
      if (no) wrong(no.says, no.fix, no.at ?? at, [`${at} ${id}`, at === 'details' || at === 'design' ? id : at]);
      return !no;
    })) as Values;
  };
  const parts: SiteParts = {};

  const pages = given.pages;
  if (pages !== undefined && !plain(pages)) wrong('The part "pages" isn’t an object.', 'write { "fields": [ … ], "templates": [ … ], "start": [ … ] }.', 'pages');
  if (plain(pages)) {
    only(pages, ['fields', 'templates', 'start'], 'The part "pages"');
    const of = fields(pages.fields ?? [], 'pages'), templates: PageTemplate[] = [], paths = new Map<string, string>(), known = new Set<string>();
    for (const t of list(pages.templates, 'The templates of pages', 'pages')) {
      if (!plain(t) || typeof t.id !== 'string' || !PLAIN.test(t.id) || !isWords(t.label)) { wrong('Every template needs an "id" and a "label".', 'use lower-case letters, digits and dashes for the ID, and one line of text for the label.', plain(t) && typeof t.id === 'string' ? t.id : 'templates'); continue; }
      only(t, ['id', 'label', 'help', 'fields'], `The template ${t.id}`);
      if (templates.some(x => x.id === t.id)) wrong(`Two templates have the ID ${t.id}.`, 'give each its own.', t.id);
      if (t.help !== undefined && !isWords(t.help)) wrong(`The help of ${t.id} isn’t one line of text.`, 'shorten it or remove it.', t.id);
      const shows = list(t.fields, `The fields of the template ${t.id}`, t.id).filter((f): f is string => { const has = of.some(x => x.id === f); if (!has) wrong(`The template ${t.id} shows ${String(f)}, which isn’t a field of pages.`, `use one of ${of.map(x => x.id).join(', ') || 'them once there are any'}, or add it to the fields of pages. The title and the address are always there.`, t.id as string); return has; });
      if (new Set(shows).size !== shows.length) wrong(`The template ${t.id} names a field twice.`, 'name each once.', t.id);
      templates.push({ id: t.id, label: t.label, ...(isWords(t.help) ? { help: t.help } : {}), fields: shows });
    }
    if (!templates.length) wrong('Pages need at least one template.', 'add one with an "id", a "label" and the "fields" it shows.', 'pages');
    const first: NonNullable<SiteParts['pages']>['start'] = [];
    for (const s of list(pages.start ?? [], 'What pages start with', 'pages')) {
      // An underscore marks what isn’t a page, such as a menu.
      if (!plain(s) || typeof s.id !== 'string' || !/^[A-Za-z0-9-]{1,100}$/.test(s.id) || !isWords(s.title)) { wrong('Every page in "start" needs an "id" and a "title".', 'use letters, digits and dashes for the ID, and one line of text for the title.', plain(s) && typeof s.id === 'string' ? s.id : 'start'); continue; }
      only(s, ['id', 'path', 'title', 'template', 'values'], `The page ${s.id}`);
      if (known.has(s.id)) wrong(`Two pages have the ID ${s.id}.`, 'give each its own.', s.id);
      known.add(s.id);
      if (typeof s.path !== 'string' || !ADDRESS.test(s.path) || s.path.length > 200) { wrong(`The page ${s.id} has no address.`, 'set "path" to / or to something like /about, with letters, digits, _, - and /. What begins with /-/ is kept for Wiblet.', s.id); continue; }
      if (paths.has(s.path)) wrong(`${paths.get(s.path)} and ${s.id} have the same address, ${s.path}.`, 'give each its own.', s.id);
      paths.set(s.path, s.id);
      const t = templates.find(x => x.id === s.template);
      if (!t) { wrong(`The page ${s.id} uses a template that isn’t there.`, `set "template" to one of ${templates.map(x => x.id).join(', ') || 'them once there are any'}.`, s.id); continue; }
      first.push({ id: s.id, path: s.path, title: s.title, template: t.id, values: start(s.values, of.filter(f => t.fields.includes(f.id)), `the page ${s.id}`, s.id) });
    }
    parts.pages = { fields: of, templates, start: first };
  }

  if (given.menus !== undefined) {
    const menus: NonNullable<SiteParts['menus']> = [];
    for (const m of list(given.menus, 'The part "menus"', 'menus')) {
      if (!plain(m) || typeof m.id !== 'string' || !PLAIN.test(m.id) || !isWords(m.label)) { wrong('Every menu needs an "id" and a "label".', 'use lower-case letters, digits and dashes for the ID, and one line of text for the label.', plain(m) && typeof m.id === 'string' ? m.id : 'menus'); continue; }
      only(m, ['id', 'label', 'start'], `The menu ${m.id}`);
      if (menus.some(x => x.id === m.id)) wrong(`Two menus have the ID ${m.id}.`, 'give each its own.', m.id);
      const items: MenuItem[] = [];
      for (const i of list(m.start ?? [], `What the menu ${m.id} starts with`, m.id)) {
        const at = plain(i) && typeof i.label === 'string' ? i.label : m.id;
        if (!plain(i) || !isWords(i.label) || (i.entry === undefined) === (i.href === undefined)) { wrong(`An item of the menu ${m.id} needs a "label", and one of "entry" and "href".`, 'write { "label": "About", "entry": "about" } for a page here, or { "label": "Write", "href": "mailto:hello@example.test" }.', at, [m.id]); continue; }
        only(i, ['label', 'entry', 'href'], `An item of the menu ${m.id}`);
        if (i.entry !== undefined) {
          if (!parts.pages?.start.some(p => p.id === i.entry)) wrong(`The menu ${m.id} goes to ${String(i.entry)}, which isn’t a page ${inCode ? 'of the site' : 'in "start"'}.`, `${inCode ? 'add that page to the site’s own list of pages, or ' : ''}use one of ${parts.pages?.start.map(p => p.id).join(', ') || 'them once there are any'}. Nothing else is there yet when a site is imported.`, at, [m.id]);
          else items.push({ label: i.label, entry: i.entry as string });
        } else if (typeof i.href !== 'string' || !HREF.test(i.href) || i.href.length > 1000) wrong(`The menu ${m.id} goes to ${String(i.href).slice(0, 100)}, which isn’t an address a link can have.`, 'start it with https://, http://, mailto:, tel: or /, and keep it to 1000 characters.', at, [m.id]);
        else items.push({ label: i.label, href: i.href });
      }
      if (items.length > 50) wrong(`The menu ${m.id} has more than 50 items.`, 'take some out.', m.id);
      menus.push({ id: m.id, label: m.label, start: items });
    }
    parts.menus = menus;
  }
  for (const part of ['details', 'design'] as const) {
    const value = given[part];
    if (value === undefined) continue;
    if (!plain(value)) { wrong(`The part "${part}" isn’t an object.`, 'write { "fields": [ … ], "start": { … } }.', part); continue; }
    only(value, ['fields', 'start'], `The part "${part}"`);
    const of = fields(value.fields, part);
    if (!of.length) wrong(`The part "${part}" has no fields.`, 'add one, or remove the part.', part);
    parts[part] = { fields: of, start: start(value.start, of, `the ${part}`, part) };
  }
  if (given.collections !== undefined) parts.collections = readCollections(list(given.collections, 'The part "collections"', 'collections'), { wrong, only }, [...taken, ...partFields(parts).map(f => f.id)]);
  return parts;
}

const DRAWN = ['text', 'long-text', 'date', 'choice', 'image', 'document', 'video'];
/** What the site’s code draws of collections made in the admin. `taken` are the IDs of its own fields, as each is used once on a site. */
function readCollections(given: unknown[], { wrong, only }: Pick<Reader, 'wrong' | 'only'>, taken: string[]): DrawnCollection[] {
  const all: DrawnCollection[] = [], ids = new Set(taken);
  const free = (id: string, near: string[]) => { if (RESERVED.includes(id) || id in {}) wrong(`${id} is an ID of Wiblet’s own.`, 'copy the ID from Collections and fields in the admin.', id, near); else if (ids.has(id)) wrong(taken.includes(id) ? `${id} is something else on this site already.` : `${id} stands for two things.`, 'give one of them another ID. Each is used once on a site: by the fields of its pages and of its entries, its collections and its lists. For a collection that is there already, copy the IDs from Collections and fields in the admin.', id, near); ids.add(id); };
  const odd = (x: unknown, what: string, near?: string[]) => { const id = plain(x) ? x.id : undefined; if (typeof id !== 'string' || PLAIN.test(id)) return false; wrong(`“${id}” can’t be the ID of a ${what}.`, 'start it with a small letter, and use only small letters, digits and hyphens, such as front-photo. For a collection that is there already, copy it from Collections and fields in the admin.', id, near); return true; };
  for (const c of given) {
    if (odd(c, 'collection')) continue;
    if (!plain(c) || typeof c.id !== 'string' || !PLAIN.test(c.id) || !isWords(c.label) || !isWords(c.plural)) { wrong('Every collection needs an "id", a "label" and a "plural".', 'copy its ID from Collections and fields in the admin.', plain(c) && typeof c.id === 'string' ? c.id : 'collections'); continue; }
    only(c, ['id', 'label', 'plural', 'path', 'address', 'fields'], `The collection ${c.id}`);
    free(c.id, [c.id]);
    const fields: DrawnField[] = [], near = (f: string) => [`${c.id as string} ${f}`, f];
    for (const f of Array.isArray(c.fields) ? c.fields : []) {
      if (odd(f, 'field', near(String(Object(f).id)))) continue;
      if (!plain(f) || typeof f.id !== 'string' || !PLAIN.test(f.id) || !isWords(f.label) || !DRAWN.includes(f.type as string)) { wrong(`Every field of ${c.id} needs an "id", a "label" and a "type".`, `use one of the types ${DRAWN.join(', ')}.`, plain(f) && typeof f.id === 'string' ? f.id : c.id); continue; }
      only(f, ['id', 'label', 'type', 'target', 'sample'], `The field ${f.id}`);
      free(f.id, near(f.id));
      if (f.target !== undefined && (f.type !== 'choice' || typeof f.target !== 'string' || !PLAIN.test(f.target))) wrong(`The field ${f.id} can’t lead to ${String(f.target)}.`, 'only a choice leads to a collection. Name that by its ID.', f.id, near(f.id));
      if (f.sample !== undefined && typeof f.sample !== 'string') wrong(`The sample of ${f.id} isn’t text.`, 'write words to try the pages with, or leave it out.', f.id, near(f.id));
      fields.push(f as unknown as DrawnField);
    }
    if (c.path !== undefined && (typeof c.path !== 'string' || !ADDRESS.test(c.path) || c.path.length > 100)) { wrong(`The pages of ${c.id} have no address.`, 'write where they are, such as /work. Each entry’s own part comes after it.', c.id); continue; }
    if (c.path !== undefined && all.some(x => x.path === c.path)) wrong(`${all.find(x => x.path === c.path)!.id} and ${c.id} have their pages at the same address, ${c.path as string}.`, 'give each its own.', c.id);
    if (c.address !== undefined && !fields.some(f => f.id === c.address && f.type === 'text')) wrong(`${String(c.address)} can’t make the address of ${c.id}.`, 'use a field of one line of that collection, or leave it out to use the name.', String(c.address), near(String(c.address)));
    all.push({ id: c.id, label: c.label, plural: c.plural, ...(typeof c.path === 'string' ? { path: c.path } : {}), ...(typeof c.address === 'string' ? { address: c.address } : {}), fields });
  }
  return all;
}
/** A choice to try the pages with leads to one of the entries they are tried with, if the code asks for that collection too. */
export const sampleChoice = (parts: SiteParts | undefined, f: DrawnField): string => parts?.collections?.some(c => c.id === f.target) ? `sample-${f.target}-1` : `sample-${f.id}`;
/** The name of an entry to try the pages with. No field of a site has such an ID. */
export const SAMPLE_NAME = 'sample_name';
/** Invented entries of these collections: two with something in everything and one with only a name, or, `only`, as many as that with nothing in them. */
export function sampleEntries(parts: SiteParts | undefined, only?: 'empty' | 'hidden' | 'full'): HeldEntries {
  return Object.fromEntries((parts?.collections ?? []).map(c => {
    const values = (n: number): Values => Object.fromEntries(c.fields.map(f => [f.id, f.id === c.address && n > 1 ? `${f.sample || 'Sample words'} ${n}` : f.type === 'choice' ? sampleChoice(parts, f) : f.type === 'date' ? f.sample || `2027-03-0${n}` : f.type === 'image' ? { asset: `sample-${f.id}`, alt: 'A sample description' } : f.type === 'document' ? { file: SAMPLE_DOCUMENT } : f.type === 'video' ? SAMPLE_FILM : f.sample || (f.type === 'long-text' ? 'Sample words.\nOn two lines.' : 'Sample words')])), none = Object.fromEntries(c.fields.map(f => [f.id, null]));
    const one = (n: number, body: Values, name: Json = `Sample ${c.label}${n > 1 ? ` ${n}` : ''}`): [string, Values] => [`sample-${c.id}-${n}`, { ...body, ...(only === 'hidden' ? {} : { [SAMPLE_NAME]: name }) }];
    return [c.id, { name: SAMPLE_NAME, entries: Object.fromEntries(only === 'empty' ? [one(1, none, null)] : only === 'hidden' ? [one(1, {})] : [one(1, values(1)), one(2, values(2)), ...(only === 'full' ? [] : [one(3, none)])]) }];
  }));
}

/** What people can edit of the site itself, for whoever wrote it: each template with its fields, and what is on every page. */
export function editable({ schema: { parts } }: { schema: { parts?: SiteParts } }): string {
  if (!parts) return '';
  const names = (fields: { id: string; label: string }[]) => fields.map(f => `${f.label} (${f.id})`).join(', ') || 'its title alone', { fields = [], templates = [], start = [] } = parts.pages ?? {};
  const lines = [...templates.map(t => { const at = start.filter(p => p.template === t.id).map(p => p.path); return `${t.label}${at.length ? `, at ${at.join(' and ')}` : ', for new pages'}: ${names(t.fields.flatMap(id => fields.find(f => f.id === id) ?? []))}`; }),
    ...(parts.menus?.length ? [`Menus: ${names(parts.menus)}`] : []), ...(parts.details ? [`Site details: ${names(parts.details.fields)}`] : []), ...(parts.design ? [`Design: ${names(parts.design.fields)}`] : []),
    ...(parts.collections ?? []).map(c => `${c.plural} (${c.id})${c.path === undefined ? ', in lists' : `, at ${c.path === '/' ? '' : c.path}/…`}: ${['its name', ...c.fields.map(f => `${f.label} (${f.id})`)].join(', ')}`)];
  return `People can edit:\n${lines.map(l => `  ${l}`).join('\n')}\n`;
}

/** Every field of the parts, Wiblet’s own first. */
export const partFields = (parts: SiteParts | undefined): Field[] => [...parts?.pages?.fields ?? [], ...parts?.details?.fields ?? [], ...parts?.design?.fields ?? []];
const full = (fields: Field[], values: Values): Values => Object.fromEntries(fields.map(f => [f.id, Object.hasOwn(values, f.id) ? values[f.id] ?? null : null]));
/** What an import writes for each part, by entry, as drafts.part_starts does. */
export const startsOf = (parts: SiteParts | undefined): Records => ({
  ...Object.fromEntries((parts?.pages?.start ?? []).map(p => [p.id, { [PAGE.title]: p.title, [PAGE.path]: p.path, [PAGE.template]: p.template, ...full(parts!.pages!.fields, p.values) }])),
  ...Object.fromEntries((parts?.menus ?? []).map(m => [MENUS + m.id, { [MENU.name]: m.label, [MENU.items]: m.start }])),
  ...(parts?.details ? { [DETAILS]: full(parts.details.fields, parts.details.start) } : {}), ...(parts?.design ? { [DESIGN]: full(parts.design.fields, parts.design.start) } : {}),
});

/** A film that is on neither of the two. */
const SAMPLE_FILM = { from: 'youtube', id: 'sample-film', title: 'A sample film' };
/** Something to try a field with. Null when the project has nothing that it could hold. */
export function sampleOf(f: Field, kind: string | undefined, targets: Target[]): Json {
  const found = targets.find(t => t.kind === kind)?.id;
  switch (f.type) {
    case 'image': return found ? { asset: found, alt: 'A sample description' } : null;
    case 'choice': return found ?? null;
    case 'document': return { file: SAMPLE_DOCUMENT };
    case 'video': return SAMPLE_FILM;
    case 'date': return '2027-03-06';
    case 'colour': return '#4a5b6c';
    case 'option': return (f.of as Option[])[0]?.value ?? null;
    case 'long-text': return 'Sample words.\nOn two lines.';
    default: return 'Sample words';
  }
}
/** The same entries with a page for each template that none of them uses, and with nothing left empty in any if `everything`. */
export function tried(parts: SiteParts | undefined, held: Records, sample: (f: Field) => Json, everything = false): Records {
  if (!parts) return held;
  const { templates = [], fields = [] } = parts.pages ?? {}, unused = templates.filter(t => !Object.values(held).some(b => b[PAGE.template] === t.id));
  const pages = Object.fromEntries(unused.map(t => [`page-from-${t.id}`, { [PAGE.title]: `A page from ${t.label}`, [PAGE.path]: `/page-from-${t.id}`, [PAGE.template]: t.id, ...Object.fromEntries(fields.map(f => [f.id, t.fields.includes(f.id) ? sample(f) : null])) }]));
  const all: Records = { ...held, ...pages };
  if (!everything) return all;
  const samples = new Map(partFields(parts).map(f => [f.id, f]));
  return Object.fromEntries(Object.entries(all).map(([id, body]) => [id, Object.fromEntries(Object.entries(body).map(([f, v]) => [f, (v === null || v === '') && samples.has(f) ? sample(samples.get(f)!) : v]))]));
}
/** What is left of them when everything a person could leave empty is, or, with `hidden`, can’t be seen. A page is still a page. */
export const emptied = (held: Records, hidden = false): Records => Object.fromEntries(Object.entries(held).map(([id, body]) =>
  [id, Object.fromEntries(Object.entries(body).filter(([f]) => !hidden || f === PAGE.path || f === PAGE.template).map(([f, v]) => [f, f === PAGE.path || f === PAGE.template ? v : null]))]));
