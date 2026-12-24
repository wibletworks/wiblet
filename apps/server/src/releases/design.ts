import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, type BuildOptions } from 'esbuild';
import type { Body, Field, PageLink, RecordSchema } from '../../../admin/src/contracts.ts';
import { embedded } from '../embedded.ts';
import { canonical, digestOf, sha256, type Bundle, type Manifest } from '../../../../internal/publishing/delivery.ts';

/** What a picture or a linked record was called when the copy was made. A picture’s `file` names its bytes. */
export interface Pinned { label: string; file?: string; type?: string }
/**
 * Everything the pages are drawn from. No drafts, people or history. `linked` has the entries these records link to, such as artists, each
 * with its name and nothing else. It is left out when there are none, so content from before there could be any keeps its digest.
 */
export interface Content { records: { [recordId: string]: Body }; links: { [fieldId: string]: { [id: string]: Pinned } }; linked?: { [recordId: string]: Body } }
export type Look = (fieldId: string, id: string) => { label: string; src?: string } | string;

/** A site’s page design: code, written by a developer. It gets only what is passed in and gives back whole pages. */
export interface SiteDesign {
  /** What it uses. A copy is refused if the site’s fields don’t provide this. A site may still lack a field marked `ready`, and the design draws it once it is there. */
  contract: { id: string; fields: { [fieldId: string]: { type: string; required?: true; ready?: true } } };
  pages(content: Content['records']): PageLink[];
  /** Null for a page there isn’t. */
  render(path: string, content: Content['records'], look: Look): string | null;
  missing(content: Content['records'], look: Look): string;
}
/** Why this content and this design don’t make a release, for the person who asked. */
export class Unfit extends Error {}
export interface Built { id: string; design: SiteDesign }

const root = fileURLToPath(new URL('../../../../', import.meta.url));

/** Compiles the site’s code once and keeps the result under the SHA-256 of its bytes, so any release can be drawn again. */
export const buildDesign = (entry: string, folder: string): Promise<Built> => keep({ entryPoints: [entry] }, folder);

/** The same for an imported template, which is one module already. It runs in this server, as it ran in the operator’s import. A site whose project is ready for nothing gets the very design it had before that existed. */
export function templateDesign(site: string, schema: RecordSchema, template: string, folder: string): Promise<Built> {
  const plain = (fields: { id: string; type: string }[]) => fields.map(({ id, type }) => ({ id, type })), ready = schema.ready ?? [];
  const made = `designOf(${JSON.stringify(site)}, ${JSON.stringify({ titleField: schema.titleField, fields: plain([...schema.fields, ...ready]) })}, template)`;
  return keep({
    stdin: { contents: `import { designOf${ready.length ? ', readyFor' : ''} } from './apps/server/src/releases/template.ts';\nimport * as template from 'site:template';\nexport default ${ready.length ? `readyFor(${made}, ${JSON.stringify(ready.map(r => r.id))})` : made};`, resolveDir: root, sourcefile: 'imported.ts' },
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
/** Why this design can’t draw this site’s records. It names both sides, so a developer can find them. `retired` are fields the site’s project no longer has, which its records still hold. */
export function mismatches({ contract }: SiteDesign, schema: RecordSchema, retired: Field[] = []): string[] {
  return Object.entries(contract.fields).flatMap(([id, wants]) => {
    const has = [...schema.fields, ...retired].find(f => f.id === id);
    return !has ? wants.ready ? [] : [`The page design “${contract.id}” needs a field “${id}”, which this site no longer has.`]
      : holds(has.type) !== holds(wants.type) ? [`The page design “${contract.id}” needs “${id}” to be ${wants.type}, but on this site it is ${has.type}.`] : [];
  });
}

const ENDINGS: { [type: string]: string } = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
/** The bytes in a `data:` picture. */
export function picture(url: string): { type: string; bytes: Buffer } {
  const [, type = '', coded, data = ''] = /^data:([\w/+.-]+)(?:;charset=[\w-]+)?(;base64)?,(.*)$/s.exec(url) ?? [];
  if (!ENDINGS[type]) throw new Unfit('A picture here is of a kind that can’t be published. Use SVG, PNG, JPEG, WebP or GIF.');
  return { type, bytes: coded ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data)) };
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

/** Draws every page. The same content and design always give the same digest. `bytes` finds a picture by its hash. */
export async function assemble({ id, design }: Built, content: Content, bytes: (hash: string) => Promise<Buffer>): Promise<Bundle> {
  // The design draws from a copy, so nothing it does to it can become content nobody approved.
  const text = canonical(content), { records }: Content = JSON.parse(text);
  const files: Bundle['files'] = new Map(), media = new Map<string, Manifest['media'][number]>();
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
    const [lost] = embedded(html);
    if (lost) throw new Unfit(`The page design wrote a ${lost} into ${path} that visitors wouldn’t see. Its developer has to correct that.`);
    return keep(Buffer.from(html));
  };
  const pages = run('listing its pages', () => design.pages(records).map(({ path, label }) => ({ path, label })))
    .map(({ path, label }) => ({ path, label, file: draw(path, () => design.render(path, records, look)) }));
  if (new Set(pages.map(p => p.path)).size !== pages.length) throw new Unfit('The page design uses one address twice.');
  if (pages.some(p => p.path.startsWith('/-/'))) throw new Unfit('The page design uses an address that begins with /-/. Those are kept for Wiblet.');
  const missing = draw('its “not found” page', () => design.missing(records, look));
  for (const m of media.values()) keep(await bytes(m.file));
  const manifest: Manifest = { format: 1, content: sha256(text), design: id, pages, media: [...media.values()].sort((a, b) => a.path < b.path ? -1 : 1), missing };
  return { digest: digestOf(manifest), manifest, files };
}
