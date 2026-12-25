import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type BuildOptions } from 'esbuild';
import type { Body, Field, Json, PageLink, RecordSchema } from '../../../admin/src/contracts.ts';
import { PAGE, partOf } from '../../../admin/src/site.ts';
import { asFiles, embedded, ENDINGS, held, type OwnFile } from '../embedded.ts';
import type { DrawnParts } from './site-design.ts';
import { canonical, digestOf, sha256, type Bundle, type Manifest } from '../../../../internal/publishing/delivery.ts';

/** What a picture or a linked record was called when the copy was made. A picture’s `file` names its bytes. */
export interface Pinned { label: string; file?: string; type?: string }
/**
 * Everything the pages are drawn from. No drafts, people or history. `linked` has the entries these records link to, such as artists, each
 * with its name and nothing else. `parts` has the site’s own pages, menus and settings. Each is left out when there are none, so content
 * from before there could be any keeps its digest.
 */
export interface Content { records: { [recordId: string]: Body }; links: { [fieldId: string]: { [id: string]: Pinned } }; linked?: { [recordId: string]: Body }; parts?: { [entryId: string]: Body } }
export type Look = (fieldId: string, id: string) => { label: string; src?: string } | string;

/** A site’s page design: code, written by a developer. It gets only what is passed in and gives back whole pages. */
export interface SiteDesign {
  /** What it uses. A copy is refused if the site’s fields don’t provide this. A site may still lack a field marked `ready`, and the design draws it once it is there. */
  contract: { id: string; fields: { [fieldId: string]: { type: string; required?: true; ready?: true } }; parts?: DesignParts };
  pages(content: Content['records'], parts?: Content['parts']): PageLink[];
  /** Null for a page there isn’t. */
  render(path: string, content: Content['records'], look: Look, parts?: Content['parts']): string | null;
  missing(content: Content['records'], look: Look, parts?: Content['parts']): string;
  /** What menus link to that has no page in this content. Only for a design that draws menus. */
  lost?(content: Content['records'], parts?: Content['parts']): { menu: string; label: string; entry: string }[];
}
/** What a design draws of the site’s own pages, menus and settings: the fields that each page template shows, all fields of pages and settings, and the menus. */
export interface DesignParts { templates: { [templateId: string]: string[] }; fields: { [fieldId: string]: { type: string } }; menus: string[] }
/** Why this content and this design don’t make a release, for the person who asked. */
export class Unfit extends Error {}
export interface Built { id: string; design: SiteDesign }

const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** Compiles the site’s code once and keeps the result under the SHA-256 of its bytes, so any release can be drawn again. */
export const buildDesign = (entry: string, folder: string): Promise<Built> => keep({ entryPoints: [entry] }, folder);

/** The same for an imported template, which is one module already. It runs in this server, as it ran in the operator’s import. A site whose project is ready for nothing, or has no parts, gets the very design it had before that existed. */
export function templateDesign(site: string, schema: RecordSchema, template: string, folder: string): Promise<Built> {
  const plain = (fields: { id: string; type: string }[]) => fields.map(({ id, type }) => ({ id, type })), ready = schema.ready ?? [], { parts } = schema;
  const drawn: DrawnParts | undefined = parts && { templates: (parts.pages?.templates ?? []).map(({ id, fields }) => ({ id, fields })), pages: plain(parts.pages?.fields ?? []), menus: (parts.menus ?? []).map(m => m.id), details: plain(parts.details?.fields ?? []), design: plain(parts.design?.fields ?? []) };
  const made = `${drawn ? 'siteDesign' : 'designOf'}(${JSON.stringify(site)}, ${JSON.stringify({ titleField: schema.titleField, fields: plain([...schema.fields, ...ready]) })}, ${drawn ? `${JSON.stringify(drawn)}, ` : ''}template)`;
  return keep({
    stdin: { contents: `${drawn ? "import { siteDesign } from './apps/server/src/releases/site-design.ts';\n" : ''}import { ${[...(drawn ? [] : ['designOf']), ...(ready.length ? ['readyFor'] : [])].join(', ')} } from './apps/server/src/releases/template.ts';\nimport * as template from 'site:template';\nexport default ${ready.length ? `readyFor(${made}, ${JSON.stringify(ready.map(r => r.id))})` : made};`, resolveDir: root, sourcefile: 'imported.ts' },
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

export async function loadDesign(id: string, folder: string): Promise<Built> {
  const file = join(folder, `${id}.mjs`);
  // It is about to run here, so make sure it is the code that was reviewed.
  if (!/^[0-9a-f]{64}$/.test(id) || sha256(readFileSync(file)) !== id) throw new Error('a page design was changed after it was built');
  return { id, design: (await import(pathToFileURL(file).href)).default as SiteDesign };
}

/** Text and long text hold the same thing. A project can change its mind about which one a field is. */
const holds = (type: string) => type === 'long-text' ? 'text' : type;
/** Why this design can’t draw this site’s records. It names both sides, so a developer can find them. `retired` are fields the site’s project no longer has, which its records still hold. `parts` are the fields of the site’s own pages and settings, those that are gone too. */
export function mismatches({ contract }: SiteDesign, schema: RecordSchema, retired: Field[] = [], parts: Field[] = []): string[] {
  const all: [string, { type: string; ready?: true }, Field[]][] = [...Object.entries(contract.fields).map(([id, f]): [string, typeof f, Field[]] => [id, f, [...schema.fields, ...retired]]), ...Object.entries(contract.parts?.fields ?? {}).map(([id, f]): [string, typeof f, Field[]] => [id, f, parts])];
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
/** Marks are attributes. The same letters in someone’s words are only words. */
export function marked(html: string): boolean {
  // One attribute at a time, as a browser reads them: quotes, slashes and missing spaces included.
  const attribute = /[\s/]*([^\s/>=]*)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*))?/y;
  for (const tag of html.matchAll(/<[a-z][^\s/>]*/gi)) for (attribute.lastIndex = tag.index + tag[0].length; ;) {
    const found = attribute.exec(html);
    if (!found?.[0]) break;
    if (/^data-wb-/i.test(found[1]!)) return true;
  }
  return false;
}
const addressOf = ({ file, type }: Pinned) => `/media/${file}.${ENDINGS[type!]}`;

/** For two pages with one address, where people make pages: which they are, because either can move. */
export const sharing = (pages: { path: string; label: string }[], path: string) => `Two pages have the address ${path}: ${pages.filter(p => p.path === path).map(p => p.label).sort().join(' and ')}. Give one of them another.`;
/** Draws every page. The same content and design always give the same digest. `bytes` finds a picture by its hash. */
export async function assemble({ id, design }: Built, content: Content, bytes: (hash: string) => Promise<Buffer>): Promise<Bundle> {
  // The design draws from a copy, so nothing it does to it can become content nobody approved.
  const text = canonical(content), { records, parts }: Content = JSON.parse(text);
  const files: Bundle['files'] = new Map(), media = new Map<string, Manifest['media'][number]>(), brought = new Map<string, OwnFile | null>();
  const keep = (data: Buffer) => { const hash = sha256(data); files.set(hash, data); return hash; };
  const look: Look = (fieldId, linked) => {
    // A name from the copy itself, or one pinned beside it. The design can’t tell which.
    const [name] = Object.values(content.linked?.[linked] ?? {}), found = content.links[fieldId]?.[linked] ?? (typeof name === 'string' ? { label: name } as Pinned : undefined);
    if (!found) throw new Unfit(`The page design names something in ${fieldId} that isn’t in this copy.`);
    if (!found.file) return { label: found.label };
    const path = addressOf(found);
    media.set(path, { path, type: found.type!, file: found.file });
    return { label: found.label, src: path };
  };
  // Its words can quote what someone wrote, so they stay here.
  const run = <T>(doing: string, part: () => T): T => { try { return part(); } catch (error) { throw error instanceof Unfit ? error : new Unfit(`The page design stopped while ${doing}. Its developer has to correct that.`); } };
  const draw = (path: string, part: () => string | null) => {
    const html = run(`drawing ${path}`, part);
    if (html === null) throw new Unfit('The page design lists a page it doesn’t draw.');
    if (typeof html !== 'string') throw new Unfit(`The page design gave no page for ${path}. Its developer has to correct that.`);
    if (marked(html)) throw new Unfit('The page design left editing marks in a public page.');
    // Fonts and pictures of the design itself go out as files beside the pages.
    const { html: whole, files: own } = asFiles(html, brought), [lost] = embedded(whole);
    if (lost) throw new Unfit(`The page design wrote a ${lost} into ${path} that visitors wouldn’t see. Its developer has to correct that.`);
    for (const { path, type, bytes } of own) media.set(path, { path, type, file: keep(bytes) });
    return keep(Buffer.from(whole));
  };
  const list = run('listing its pages', () => design.pages(records, parts).map(({ path, label }) => ({ path, label })));
  const twice = list.find(({ path }, i) => list.findIndex(p => p.path === path) !== i);
  // With pages that people make, it needn’t be the design’s doing, and either of the two can move.
  if (twice && parts) throw new Unfit(sharing(list, twice.path));
  const pages = list.map(({ path, label }) => ({ path, label, file: draw(path, () => design.render(path, records, look, parts)) }));
  if (twice) throw new Unfit('The page design uses one address twice.');
  if (pages.some(p => p.path.startsWith('/-/'))) throw new Unfit('The page design uses an address that begins with /-/. Those are kept for Wiblet.');
  const missing = draw('its “not found” page', () => design.missing(records, look, parts));
  for (const m of media.values()) if (!files.has(m.file)) keep(await bytes(m.file));
  const manifest: Manifest = { format: 1, content: sha256(text), design: id, pages, media: [...media.values()].sort((a, b) => a.path < b.path ? -1 : 1), missing };
  return { digest: digestOf(manifest), manifest, files };
}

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

/**
 * Fields that these pages show now and would stop showing under another design, though they aren’t empty. A design’s list of fields can’t tell,
 * because an imported one lists them all. So entries that have it are drawn by both, with the value and without, until three were found that show it now, or fifty were tried. One example of each is given. `had` leaves out what isn’t shown there now at all.
 */
export function vanishing(before: Built, after: Built, content: Content, fieldIds: string[], had: (recordId: string, fieldId: string) => boolean = () => true): { fieldId: string; recordId: string }[] {
  const look: Look = (fieldId, id) => {
    const [name] = Object.values(content.linked?.[id] ?? {}), pin = content.links[fieldId]?.[id];
    return pin ? { label: pin.label, ...(pin.file ? { src: addressOf(pin) } : {}) } : { label: String(name ?? '') };
  };
  /** The digest of all its pages for a site with this one entry, because whole ones would fill the memory. Null if it stops. */
  const drawn = ({ design }: Built, recordId: string, body: Body): string | null => {
    // One of the site’s own pages, menus or settings shows with the rest of them, and without any record.
    const own = Object.hasOwn(content.parts ?? {}, recordId), mine = (): [Content['records'], Content['parts']] => structuredClone(own ? [{}, { ...content.parts, [recordId]: body }] : [{ [recordId]: body }, content.parts]);
    try { const [records, parts] = mine(); return sha256(JSON.stringify(design.pages(records, parts).map(({ path, label }) => [path, label, design.render(path, records, look, parts)]))); } catch { return null; }
  };
  /** One of the site’s own pages by itself. Null if it stops. */
  const alone = ({ design }: Built, recordId: string, body: Body, path: string): string | null => { try { return design.render(path, {}, look, structuredClone({ ...content.parts, [recordId]: body })); } catch { return null; } };
  const all = { ...content.records, ...content.parts };
  /** Whether it makes a difference there. When it can’t be tried, whatever keeps someone from losing it unasked. */
  const reacts = (built: Built, whole: Map<string, string | null>, recordId: string, fieldId: string, unsure: boolean) => {
    const body = all[recordId]!;
    // Most fields of a page show on that page. Then there is no need to draw all the others four times.
    if (typeof body[PAGE.path] === 'string' && Object.hasOwn(content.parts ?? {}, recordId)) {
      const [has, hasnt] = [body, { ...body, [fieldId]: null }].map(b => alone(built, recordId, b, body[PAGE.path] as string));
      if (has !== null && hasnt !== null && has !== hasnt) return true;
    }
    if (!whole.has(recordId)) whole.set(recordId, drawn(built, recordId, body));
    return whole.get(recordId) === null ? unsure : whole.get(recordId) !== drawn(built, recordId, { ...body, [fieldId]: null });
  };
  const [was, now] = [new Map<string, string | null>(), new Map<string, string | null>()];
  return fieldIds.flatMap(fieldId => {
    // Three that show it now, because a design may show it only beside something else.
    let shown = 0, tried = 0;
    for (const recordId of Object.keys(all)) {
      if (empty(all[recordId]![fieldId]) || !had(recordId, fieldId)) continue;
      if (++tried > 50) break;
      if (!reacts(before, was, recordId, fieldId, true)) continue;
      if (!reacts(after, now, recordId, fieldId, false)) return [{ fieldId, recordId }];
      if (was.get(recordId) !== null && ++shown === 3) break;
    }
    return [];
  });
}
