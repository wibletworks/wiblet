import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions } from 'esbuild';
import type { Body, Field, Json, PageLink, RecordSchema } from '../../../admin/src/contracts.ts';
import { PAGE, partOf } from '../../../admin/src/site.ts';
import { DOCUMENTS, type DocumentKind } from '../documents.ts';
import { embedded, ENDINGS, fontType, held, LARGEST_FILE } from '../embedded.ts';
import { ask, NoAnswer, Stopped } from '../room/ask.ts';
import type { DrawnAs } from '../room/works.ts';
import { addressOf, marked, sharing, Unfit, type Content, type SiteDesign } from './drawing.ts';
import type { DrawnParts } from './site-design.ts';
import { canonical, digestOf, sha256, type Bundle, type Manifest } from '../../../../internal/publishing/delivery.ts';
import { playersIn } from '../../../../internal/publishing/players.ts';
import { finds } from '../../../../internal/publishing/search.ts';

export { sharing, Unfit, type Content, type DesignEntries, type DesignParts, type Look, type Pinned, type SiteDesign } from './drawing.ts';
/** Its name, what it uses, and the code itself, which never runs here. */
export interface Built { id: string; design: Pick<SiteDesign, 'contract'>; code: string }

const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** Compiles the site’s code once and keeps the result under the SHA-256 of its bytes, so any release can be drawn again. */
export const buildDesign = (entry: string, folder: string): Promise<Built> => keep({ entryPoints: [entry] }, folder);

/** The same for an imported template, which is one module already. It never runs in this server. A site whose project is ready for nothing, or has no parts, gets the very design it had before that existed. */
export function templateDesign(site: string, schema: RecordSchema, template: string, folder: string): Promise<Built> {
  const plain = (fields: { id: string; type: string }[]) => fields.map(({ id, type }) => ({ id, type })), ready = schema.ready ?? [], { parts } = schema;
  const drawn: DrawnParts | undefined = parts && { templates: (parts.pages?.templates ?? []).map(({ id, fields }) => ({ id, fields })), pages: plain(parts.pages?.fields ?? []), menus: (parts.menus ?? []).map(m => m.id), details: plain(parts.details?.fields ?? []), design: plain(parts.design?.fields ?? []) };
  const has = parts?.collections?.length ? parts.collections.map(({ id, path, address, fields }) => ({ id, ...(path === undefined ? {} : { path }), ...(address === undefined ? {} : { address }), fields: fields.map(({ id, label, type }) => ({ id, label, type })) })) : undefined;
  const inner = `${drawn ? 'siteDesign' : 'designOf'}(${JSON.stringify(site)}, ${JSON.stringify({ titleField: schema.titleField, fields: plain([...schema.fields, ...ready]) })}, ${drawn ? `${JSON.stringify(drawn)}, ` : ''}${has ? 'drawn' : 'template'})`, made = has ? `entryDesign(drawn => ${inner}, ${JSON.stringify(has)}, template)` : inner;
  return keep({
    stdin: { contents: `${has ? "import { entryDesign } from './apps/server/src/releases/entry-design.ts';\n" : ''}${drawn ? "import { siteDesign } from './apps/server/src/releases/site-design.ts';\n" : ''}import { ${[...(drawn ? [] : ['designOf']), ...(ready.length ? ['readyFor'] : [])].join(', ')} } from './apps/server/src/releases/template.ts';\nimport * as template from 'site:template';\nexport default ${ready.length ? `readyFor(${made}, ${JSON.stringify(ready.map(r => r.id))})` : made};`, resolveDir: root, sourcefile: 'imported.ts' },
    plugins: [{ name: 'template', setup(b) {
      b.onResolve({ filter: /^site:template$/ }, () => ({ path: 'template.js', namespace: 'site' }));
      b.onLoad({ filter: /.*/, namespace: 'site' }, () => ({ contents: template, loader: 'js' }));
    } }],
  }, folder);
}

async function keep(what: BuildOptions, folder: string): Promise<Built> {
  const { outputFiles } = await build({ ...what, absWorkingDir: root, bundle: true, write: false, format: 'esm', platform: 'neutral', target: 'node24', logLevel: 'warning' });
  const code = Buffer.from(outputFiles[0]!.contents), id = sha256(code), file = join(folder, `${id}.mjs`);
  if (!existsSync(file)) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(`${file}.${process.pid}`, code, { mode: 0o600 });
    renameSync(`${file}.${process.pid}`, file);
  }
  return loadDesign(id, folder);
}

const known = new Map<string, SiteDesign['contract']>();
export async function loadDesign(id: string, folder: string): Promise<Built> {
  const file = join(folder, `${id}.mjs`);
  // It is about to run, so make sure it is the code that was reviewed.
  if (!/^[0-9a-f]{64}$/.test(id) || sha256(readFileSync(file)) !== id) throw new Error('a page design was changed after it was built');
  const code = readFileSync(file, 'utf8');
  // What it uses is part of the code, so it is the same each time.
  if (!known.has(id)) {
    const { value } = await inRoom<SiteDesign['contract']>('contract', [{ id, code, design: { contract: { id: '', fields: {} } } }], null);
    if (typeof value?.id !== 'string' || typeof value.fields !== 'object' || !Object.values(value.fields ?? { no: 0 }).every(f => typeof f?.type === 'string')) throw new Unfit('The page design doesn’t say which fields it uses. Its developer has to correct that.');
    if (known.size > 200) known.clear();
    known.set(id, value);
  }
  return { id, code, design: { contract: structuredClone(known.get(id)!) } };
}

/** Text and long text hold the same thing. A project can change its mind about which one a field is. */
const holds = (type: string) => type === 'long-text' ? 'text' : type;
/** Why this design can’t draw this site’s records. It names both sides, so a developer can find them. `retired` are fields the site’s project no longer has, which its records still hold. `parts` are the fields of the site’s own pages and settings, those that are gone too, and `entries` the fields of each collection made in the admin. */
export function mismatches({ contract }: Built['design'], schema: RecordSchema, retired: Field[] = [], parts: Field[] = [], entries: { [collectionId: string]: Field[] } = {}): string[] {
  const all: [string, { type: string; ready?: true }, Field[]][] = [...Object.entries(contract.fields).map(([id, f]): [string, typeof f, Field[]] => [id, f, [...schema.fields, ...retired]]), ...Object.entries(contract.parts?.fields ?? {}).map(([id, f]): [string, typeof f, Field[]] => [id, f, parts]),
    ...Object.entries(contract.entries ?? {}).flatMap(([kind, { fields }]) => Object.entries(fields).map(([id, f]): [string, typeof f & { ready: true }, Field[]] => [id, { ...f, ready: true }, Object.hasOwn(entries, kind) ? entries[kind]! : []]))];
  return all.flatMap(([id, wants, among]) => {
    const has = among.find(f => f.id === id);
    return !has ? wants.ready ? [] : [`The page design “${contract.id}” needs a field “${id}”, which this site no longer has.`]
      : holds(has.type) !== holds(wants.type) ? [`The page design “${contract.id}” needs “${id}” to be ${wants.type}, but on this site it is ${has.type}.`] : [];
  });
}

/** The bytes in a `data:` picture. */
export function picture(url: string): { type: string; bytes: Buffer } {
  const found = held(url);
  if (!found || !found.type.startsWith('image/') || !ENDINGS[found.type]) throw new Unfit('A picture here is of a kind that can’t be published. Use SVG, PNG, JPEG, WebP or GIF.');
  return found;
}
/** The database ends whoever holds a stage’s turn after seven. */
const SECONDS = 6.5;
/** Asks the room. What a person may hear about a design that stopped is said there already. */
async function inRoom<T>(work: string, built: Built[], given: unknown): Promise<{ value: T; bytes: Buffer[] }> {
  try { return await ask<T>(work, built.map(b => b.code), given, SECONDS); } catch (error) {
    if (error instanceof NoAnswer) throw new Unfit(`The pages couldn’t be drawn: ${error.message}. Try again. If it stays, the page design’s developer has to look at it.`, { cause: error });
    if (error instanceof Stopped) throw new Unfit(error.loading ? 'The page design stopped while it was started. Its developer has to correct that.' : 'The page design stopped. Its developer has to correct that.');
    throw error;
  }
}
const strings = (list: unknown, names: string[]) => Array.isArray(list) && list.every(x => x !== null && typeof x === 'object' && names.every(n => typeof x[n] === 'string'));
/** What came back has to be a list of these, whatever the code did in there. */
function listOf<T>({ value }: { value: T[] }, names: string[]): T[] {
  if (!strings(value, names)) throw new Unfit('The page design gave no list where one was asked for. Its developer has to correct that.');
  return value;
}
/** The addresses of its pages for this content. */
export const pagesOf = async (built: Built, content: Pick<Content, 'records' | 'parts' | 'entries'>): Promise<PageLink[]> => listOf(await inRoom<PageLink[]>('pages', [built], { records: content.records, parts: content.parts, entries: content.entries }), ['path', 'label']);
/** What menus link to that has no page in this content. */
export const lostIn = async (built: Built, content: Pick<Content, 'records' | 'parts' | 'entries'>) => built.design.contract.parts?.menus.length ? listOf(await inRoom<{ menu: string; label: string; entry: string }[]>('lost', [built], { records: content.records, parts: content.parts, entries: content.entries }), ['menu', 'label', 'entry']) : [];
/** `vanishing` in drawing.ts. `had` says where a value shows now at all. */
export async function vanishing(before: Built, after: Built, content: Content, fieldIds: string[], had: (recordId: string, fieldId: string) => boolean = () => true) {
  const ids = Object.keys({ ...content.records, ...content.parts });
  return listOf(await inRoom<{ fieldId: string; recordId: string }[]>('vanishing', [before, after], { content, fieldIds, had: Object.fromEntries(fieldIds.map(f => [f, ids.filter(id => had(id, f))])) }), ['fieldId', 'recordId']).filter(v => ids.includes(v.recordId) && fieldIds.includes(v.fieldId));
}

/** Draws every page. The same content and design always give the same digest. `bytes` finds a picture by its hash. */
export async function assemble(built: Built, content: Content, bytes: (hash: string) => Promise<Buffer>): Promise<Bundle> {
  const text = canonical(content), { parts, entries } = content, { value: { list, sizes, shows, own, stopped }, bytes: given } = await inRoom<DrawnAs>('draw', [built], JSON.parse(text));
  const files: Bundle['files'] = new Map(), media = new Map<string, Manifest['media'][number]>(), next = given.values();
  const keep = (data: Buffer) => { const hash = sha256(data); files.set(hash, data); return hash; };
  if (!strings(list, ['path', 'label'])) throw new Unfit('The page design gave no list of its pages. Its developer has to correct that.');
  if (!Array.isArray(sizes) || !strings(shows, ['path']) || !strings(own, ['path', 'type']) || given.length !== sizes.filter(Boolean).length + own.length) throw new Unfit('The page design gave something other than its pages. Its developer has to correct that.');
  const twice = list.find(({ path }, i) => list.findIndex(p => p.path === path) !== i);
  // With pages that people make, it needn’t be the design’s doing, and either of the two can move.
  if (twice && (parts || entries)) throw new Unfit(sharing(list, twice.path));
  // Its own fonts and pictures come first, each once. A name that isn’t that of its bytes is no file of these pages.
  const pages = sizes.map(there => there ? next.next().value as Buffer : null);
  for (const { path, type } of own) {
    const data = next.next().value as Buffer;
    if (!ENDINGS[type] || path !== `/media/${sha256(data)}.${ENDINGS[type]}` || data.length > LARGEST_FILE || type.startsWith('font/') && fontType(data) !== type) throw new Unfit('The page design gave a file that isn’t one of its own.');
    media.set(path, { path, type, file: keep(data) });
  }
  const page = (path: string, html: Buffer | null) => {
    if (html === null) throw new Unfit('The page design lists a page it doesn’t draw.');
    if (!html.length) throw new Unfit(`The page design gave no page for ${path}. Its developer has to correct that.`);
    const whole = html.toString();
    if (marked(whole)) throw new Unfit('The page design left editing marks in a public page.');
    const [lost] = embedded(whole);
    if (lost) throw new Unfit(`The page design wrote a ${lost} into ${path} that visitors wouldn’t see. Its developer has to correct that.`);
    return keep(html);
  };
  // Entries that the site’s code asks for are no part of this: the code says itself which of their fields it shows. A few of each stand in for all, because a menu or a setting can show on their pages, and hundreds would be drawn again for every field.
  const few: Content['entries'] = content.entries && Object.fromEntries(Object.entries(content.entries).map(([c, h]) => [c, { ...h, entries: Object.fromEntries(Object.entries(h.entries).slice(0, 3)) }]));
  const drawn = pages.slice(0, list.length).map((html, i) => ({ path: list[i]!.path, label: list[i]!.label, ...framed(html), file: page(list[i]!.path, html) }));
  if (stopped) throw new Unfit(stopped);
  if (twice) throw new Unfit('The page design uses one address twice.');
  if (drawn.some(p => p.path.startsWith('/-/'))) throw new Unfit('The page design uses an address that begins with /-/. Those are kept for Wiblet.');
  if (drawn.length !== list.length) throw new Unfit('The page design lists a page it doesn’t draw.');
  const missing = page('its “not found” page', pages[list.length] ?? null), pinned = new Map(Object.values(content.links).flatMap(of => Object.values(of)).filter(p => p.file).map(p => [addressOf(p), p]));
  for (const { path } of shows) {
    const pin = pinned.get(path);
    if (!pin) throw new Unfit('The page design shows a picture or a document that isn’t in this copy.');
    media.set(path, pin.size === undefined ? { path, type: pin.type!, file: pin.file! } : { path, type: DOCUMENTS[pin.type as DocumentKind].type, file: pin.file!, size: pin.size, name: pin.label });
  }
  for (const m of media.values()) if (m.size === undefined && !files.has(m.file)) keep(await bytes(m.file));
  const manifest: Manifest = { format: 1, content: sha256(text), design: built.id, pages: drawn, media: [...media.values()].sort((a, b) => a.path < b.path ? -1 : 1), missing };
  return { digest: digestOf(manifest), manifest, files };
}

/** Which players a visitor may bring into this page, and whether it is where search results go. */
const framed = (html: Buffer | null) => { const whole = html?.toString() ?? '', players = playersIn(whole); return { ...(finds(whole) ? { finds: true as const } : {}), ...(players.length ? { players } : {}) }; };

const empty = (v: unknown) => v === undefined || v === null || v === '' || Array.isArray(v) && !v.length;
/** Whether a design shows this field of one of the site’s own pages: the page needs an address, and a template there that has the field. */
export function onPage({ design: { contract: { parts } } }: Built, body: Body | undefined, fieldId: string): boolean {
  const template = body?.[PAGE.template], fields = typeof template === 'string' && Object.hasOwn(parts?.templates ?? {}, template) ? parts!.templates[template]! : null;
  return !!fields && !empty(body![PAGE.path]) && (Object.values<string>(PAGE).includes(fieldId) || fields.includes(fieldId));
}
/**
 * Fields of the site’s own pages that show now and that nobody would see there any more, though they aren’t empty: the page’s next template has no place
 * for them, or the page goes while another takes its address. Each stage’s own design says what its templates show, because the project can have changed
 * them since. `stays` says whether an address still has a page. One that goes with its address isn’t here, because that is asked about by itself.
 */
export const covered = (before: Built, after: Built, was: Content['parts'] = {}, next: Content['parts'] = {}, stays: (path: Json) => boolean): { fieldId: string; recordId: string }[] =>
  Object.entries(was).filter(([id, had]) => partOf(id) === 'pages' && onPage(before, had, PAGE.path)).flatMap(([recordId, had]) => {
    const body = next[recordId], there = onPage(after, body, PAGE.path);
    if (!there && !stays(had[PAGE.path]!)) return [];
    return Object.keys(had).filter(f => !empty(had[f]) && !(body && empty(body[f])) && f !== PAGE.path && f !== PAGE.template && onPage(before, had, f) && !(there && onPage(after, body, f))).map(fieldId => ({ fieldId, recordId }));
  });
