import { createHash } from 'node:crypto';
import { SourceMap } from 'node:module';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build as bundle, type Message, type Plugin } from 'esbuild';
import type { Field, ReadyField, RecordSchema, SiteParts } from '../../admin/src/contracts.ts';
import { MENU, PAGE, wholeSite, type KeptPage, type Site, type SitePage } from '../../admin/src/site.ts';
import { asFiles, embedded, ENDINGS, fontType, LARGEST_FILE, type OwnFile } from './embedded.ts';
import { Stop } from './installation.ts';
import { emptied, partFields, readParts, RESERVED, sampleOf, startsOf, tried, type Reader } from './parts.ts';
import { marked, sharing } from './releases/design.ts';
import { inspect } from './pictures.ts';
import { isDay, isWords, plain, unfit, type Records } from './shapes.ts';

/** Something wrong in a project, and what to do about it. */
export interface Problem { file: string; line?: number | undefined; column?: number | undefined; source?: string | undefined; says: string; fix: string }
export class Broken extends Stop {
  problems: Problem[];
  /** `also` is one more thing to know, after them. */
  constructor(problems: Problem[], also?: string) { super([...problems.map(told), ...(also ? [also] : [])].join('\n\n')); this.problems = problems; }
}
export const told = (p: Problem) => `${p.file}${p.line ? `:${p.line}${p.column ? `:${p.column}` : ''}` : ''}: ${p.says}${p.source ? `\n    ${p.source.replace(/\p{C}+/gu, ' ').trim().slice(0, 300)}` : ''}\n  To fix it: ${p.fix}`;

export type Look = (fieldId: string, value: string) => { label: string; src?: string } | string;
/** What a project's template module exports. projects/gallery/template/contract.ts is the site's own copy. */
interface Template {
  pages(records: Records, site?: Site): { path: string; label: string }[];
  /** `site` and `page` are there for a project with `parts`. */
  render(request: { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site?: Site; page?: KeptPage | null }): { html: string; occurrences: { id: string; fieldIds: string[]; entry?: string }[] };
  /** What people edit of the site itself, for a project that says so in its code. The same as "parts" in wiblet.json. */
  parts?: unknown;
}
export interface Project {
  /** As it was named on the command line, for messages. */
  at: string;
  id: string;
  name: string;
  /** As the Workbench takes it. What a field may choose comes from the server, so its options are empty here. */
  schema: RecordSchema;
  /** Which fields name something kept beside the content, and what kind. */
  links: { field: string; kind: string }[];
  targets: { kind: string; id: string; label: string; src?: string }[];
  fixtures: Records;
  /** The site’s own pages, menus and settings, by entry. In a project, what it starts them with. */
  kept: Records;
  /** Where an ID of the parts is written, if that is in the template’s code. */
  written(id: string): { file: string; line?: number | undefined; column?: number | undefined; source?: string | undefined } | undefined;
  /** “template field” for each field that a template draws under a condition of its own, as its code says. */
  sometimes: Set<string>;
  /** The template’s own file, from the project’s folder. */
  entry: string;
  /** The template and its own files as one JavaScript module. */
  code: string;
  map: SourceMap;
  template: Template;
  /** Of everything an import would take. Fixtures aren't part of it. */
  digest: string;
}

export const PICTURES: { [end: string]: string } = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
export const LARGEST = 1_000_000;
const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

/** A JSON file, with the line each named thing is on. */
export function readJson(dir: string, at: string, name: string, missing?: string) {
  const file = join(at, name);
  let text: string;
  try { text = readFileSync(join(dir, name), 'utf8').replace(/^\ufeff/, ''); } // Some programs start a file with a mark that isn’t JSON.
  catch { throw new Broken([{ file, says: 'There is no such file.', fix: missing ?? (name === 'wiblet.json' ? 'name the folder that holds the project’s wiblet.json.' : `create it, or correct its name in ${join(at, 'wiblet.json')}.`) }]); }
  const problems: Problem[] = [];
  /** `about` is an ID, a value or a key in the file. The last thing with that ID, or else its first appearance, is where to look. */
  const wrong = (says: string, fix: string, about?: string) => {
    const quoted = JSON.stringify(about ?? null), named = about === undefined ? -1 : text.lastIndexOf(`"id": ${quoted}`);
    const from = about === undefined || named >= 0 ? named : text.indexOf(quoted);
    const line = from < 0 ? undefined : text.slice(0, from).split('\n').length;
    problems.push({ file, line, source: line === undefined ? undefined : text.split('\n')[line - 1], says, fix });
  };
  try { return { value: JSON.parse(text) as unknown, text, wrong, problems }; }
  catch (error) {
    const [, line, column] = /line (\d+) column (\d+)/.exec((error as Error).message) ?? [];
    throw new Broken([{ file, ...(line ? { line: Number(line), column: Number(column), source: text.split('\n')[Number(line) - 1] } : {}), says: 'This isn’t valid JSON.', fix: 'look here and just before for a missing comma, quote or bracket, or a comma too many.' }]);
  }
}

/** Reads and bundles a project without changing anything. Its template is code: only load one you trust. */
export async function load(at: string): Promise<Project> {
  const dir = resolve(at);
  const { value: m, text: json, wrong: inManifest, problems } = readJson(dir, at, 'wiblet.json');
  /** Set once the template is there: what it exports as its parts, and where each of their IDs is written. */
  let code: InCode | undefined;
  const wrong: Reader['wrong'] = (says, fix, about, near = []) => {
    const found = code && [...near, ...(about === undefined ? [] : [about])].flatMap(id => code!.written(id) ?? [])[0];
    if (found) problems.push({ ...found, says, fix });
    else if (code && !(about !== undefined && json.includes(JSON.stringify(about)))) problems.push({ file: join(at, entry!), says, fix });
    else inManifest(says, fix, about);
  };
  const stop = () => { if (problems.length) throw new Broken(problems); };
  const only = (value: { [key: string]: unknown }, keys: string[], about: string) => {
    for (const k of Object.keys(value)) if (!keys.includes(k)) wrong(`${about} can’t have “${k}”.`, `remove it. ${about} takes ${keys.join(', ')}.`, k);
  };
  if (!plain(m)) { wrong('The manifest isn’t an object.', 'start from projects/gallery/wiblet.json.'); throw new Broken(problems); }
  if (m.format !== 1) { wrong(`This Wiblet reads format 1, not ${JSON.stringify(m.format)}.`, 'set "format": 1, or use a Wiblet made for this project.', 'format'); stop(); }
  only(m, ['format', 'id', 'name', 'template', 'fixtures', 'schema', 'parts', 'records', 'pictures'], 'The manifest');
  if (typeof m.id !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(m.id)) wrong('The project needs an ID.', 'set "id" to lower-case letters, digits and dashes, starting with a letter. It can’t change after an import.', 'id');
  if (!isWords(m.name)) wrong('The project needs a name.', 'set "name" to one line of text.', 'name');
  /** Names a file inside the project, and nothing outside it. */
  const own = (value: unknown, what: string): string | null => {
    if (typeof value !== 'string' || !value || isAbsolute(value)) { wrong(`${what} needs a file in this project.`, 'give its path from wiblet.json, such as "template/site.ts".', typeof value === 'string' ? value : undefined); return null; }
    const file = join(dir, value);
    if (isLink(file)) wrong(`${what} names ${value}, which is a link.`, NOT_LINKED, value);
    else if (!existsSync(file) || !lstatSync(file).isFile()) wrong(`${what} names ${value}, which isn’t a file here.`, `create it, or correct the path.${near(dir, file)}`, value);
    else if (!inside(dir, file)) wrong(`${what} names a file outside this project.`, 'copy it into the project.', value);
    else return value;
    return null;
  };
  const entry = own(m.template, 'The template'), fixtureFile = own(m.fixtures, 'The fixtures');

  const links: Project['links'] = [], targets: Project['targets'] = [], seen = new Set<string>();
  const known = (kind: string, given: unknown, what: string, more: string[]) => {
    if (!Array.isArray(given)) return wrong(`${what} must be a list.`, 'write it in square brackets.', kind);
    for (const t of given) {
      if (!plain(t) || typeof t.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(t.id) || !isWords(t.label)) { wrong(`Everything in ${what} needs an "id" and a "label".`, 'use letters, digits, _ and - for the ID, and one line of text for the label.', plain(t) && typeof t.id === 'string' ? t.id : kind); continue; }
      only(t, ['id', 'label', ...more], `One of ${what}`);
      if (seen.has(`${kind} ${t.id}`)) wrong(`Two of ${what} have the ID ${t.id}.`, 'give each its own.', t.id);
      seen.add(`${kind} ${t.id}`);
      if (kind !== 'asset') { targets.push({ kind, id: t.id, label: t.label }); continue; }
      const file = own(t.file, `The picture ${t.id}`), type = file && PICTURES[extname(file).toLowerCase()];
      if (!file) continue;
      const bytes = readFileSync(join(dir, file));
      if (!type || bytes.length > LARGEST) wrong(`The picture ${t.id} can’t be used.`, 'use an SVG, PNG, JPEG or WebP file of at most 1 MB.', file);
      else targets.push({ kind, id: t.id, label: t.label, src: `data:${type};base64,${bytes.toString('base64')}` });
    }
  };
  if (m.pictures !== undefined) known('asset', m.pictures, 'pictures', ['file']);
  if (m.records !== undefined && !plain(m.records)) wrong('"records" must be an object of lists.', 'write { "artists": [ … ] }.', 'records');
  for (const [kind, list] of Object.entries(plain(m.records) ? m.records : {})) {
    if (kind === 'asset' || !/^[a-z][a-z0-9-]{0,62}$/.test(kind)) wrong(`Records can’t be called ${kind}.`, 'use lower-case letters, digits and dashes. "asset" is taken by pictures.', kind);
    else known(kind, list, kind, []);
  }

  const s = m.schema, fields: RecordSchema['fields'] = [], ready: ReadyField[] = [], taken = new Set<string>();
  /** One field of the schema, or, with `part`, of the pages or settings. Those can also be an option or a colour. */
  const readField = (f: unknown, part = false): Field | undefined => {
    if (!plain(f) || typeof f.id !== 'string' || !/^[a-z][a-zA-Z0-9_-]{0,62}$/.test(f.id) || !isWords(f.label)) { wrong('Every field needs an "id" and a "label".', 'start the ID with a lower-case letter, then use letters, digits, _ and -.', plain(f) && typeof f.id === 'string' ? f.id : 'fields'); return undefined; }
    const { id, label, help, type } = f as { id: string; label: string; help?: unknown; type: unknown };
    if (taken.has(id)) wrong(`Two fields have the ID ${id}.`, 'give each its own. A field keeps its ID when its label or place changes.', id);
    else if ((m.parts !== undefined || code) && RESERVED.includes(id)) wrong(`${id} is a field of Wiblet’s own.`, 'give yours another ID.', id);
    else if (part && (id === 'asset' || plain(m.records) && Object.hasOwn(m.records, id))) wrong(`A field can’t have the ID ${id}, which is that of a list here.`, 'choose another. Each ID is used once on a site.', id);
    taken.add(id);
    if (help !== undefined && !isWords(help)) wrong(`The help of ${id} isn’t one line of text.`, 'shorten it or remove it.', id);
    const base = { id, label, ...(isWords(help) ? { help } : {}) }, common = ['id', 'label', 'help', 'type'], about = `The field ${id}`;
    if (type === 'text') { only(f, part ? common : [...common, 'display'], about); if (f.display !== undefined && f.display !== 'title') wrong(`The field ${id} can only have "display": "title".`, 'correct or remove it.', id); return { ...base, type, ...(f.display === 'title' ? { display: 'title' as const } : {}) }; }
    if (type === 'long-text') { only(f, common, about); return { ...base, type }; }
    if (type === 'date') { only(f, part ? common : [...common, 'notBefore'], about); return { ...base, type, ...(typeof f.notBefore === 'string' ? { notBefore: f.notBefore } : {}) }; }
    if (type === 'image') { only(f, common, about); links.push({ field: id, kind: 'asset' }); return { ...base, type, options: [] }; }
    if (type === 'choice') {
      only(f, [...common, 'records'], about);
      if (typeof f.records !== 'string' || !plain(m.records) || !Object.hasOwn(m.records, f.records)) wrong(`The field ${id} doesn’t say which records it chooses from.`, `set "records" to a list in this file’s "records"${plain(m.records) ? `: ${Object.keys(m.records).join(', ')}` : ''}.`, id);
      else links.push({ field: id, kind: f.records });
      return { ...base, type, options: [] };
    }
    if (part && type === 'colour') { only(f, common, about); return { ...base, type }; }
    if (part && type === 'option') {
      only(f, [...common, 'of'], about);
      const of = Array.isArray(f.of) ? f.of : [], good = of.filter((o): o is { value: string; label: string; help?: string } => plain(o) && typeof o.value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(o.value) && isWords(o.label) && (o.help === undefined || isWords(o.help)) && Object.keys(o).every(k => ['value', 'label', 'help'].includes(k)));
      if (!good.length || good.length !== of.length || new Set(good.map(o => o.value)).size !== good.length) wrong(`The field ${id} needs a list of its options, each once.`, 'write "of": [{ "value": "round", "label": "Round corners" }, … ], with letters, digits, _ and - in each value.', id);
      return { ...base, type, of: good };
    }
    wrong(`The field ${id} has no type Wiblet knows.`, part ? 'use text, long-text, date, choice, image, option or colour.' : 'use text, long-text, date, choice or image.', id);
    return undefined;
  };
  if (!plain(s) || !Array.isArray(s.fields) || !s.fields.length || !isWords(s.label)) wrong('The schema needs a "label", a "titleField" and at least one field.', 'see "schema" in projects/gallery/wiblet.json.', 'schema');
  else {
    only(s, ['label', 'plural', 'titleField', 'fields', 'ready'], 'The schema');
    if (s.plural !== undefined && !isWords(s.plural)) wrong('"plural" isn’t one line of text.', 'say what several of them are called, such as "Exhibitions", or remove it.', 'plural');
    fields.push(...s.fields.flatMap(f => readField(f) ?? []));
    for (const f of fields) if (f.type === 'date' && f.notBefore !== undefined && !fields.some(o => o.id === f.notBefore && o.type === 'date')) wrong(`${f.id} can’t come after ${f.notBefore}, which isn’t a date field.`, 'name a date field in "notBefore", or remove it.', f.notBefore);
    if (s.ready !== undefined && !(Array.isArray(s.ready) && s.ready.length)) wrong('"ready" must be a list.', 'write it in square brackets, or remove it.', 'ready');
    // Every ID on a site is used once, for collections, fields and lists alike. The database makes the collection’s own from the label.
    const itself = s.label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
    for (const r of Array.isArray(s.ready) ? s.ready : []) {
      if (!plain(r) || typeof r.id !== 'string' || !/^[a-z][a-zA-Z0-9_-]{0,62}$/.test(r.id) || !isWords(r.label)) { wrong('Everything in "ready" needs an "id" and a "label".', 'start the ID with a lower-case letter, then use letters, digits, _ and -.', plain(r) && typeof r.id === 'string' ? r.id : 'ready'); continue; }
      const { id, label, type, sample } = r as { id: string; label: string; type: unknown; sample: unknown };
      only(r, ['id', 'label', 'type', 'sample'], `The ready field ${id}`);
      if (taken.has(id)) wrong(`${id} is a field already, or is in "ready" twice.`, 'give it an ID of its own. A site has a field once it is in "fields", so don’t list it as ready too.', id);
      else if ((m.parts !== undefined || code) && RESERVED.includes(id)) wrong(`${id} is a field of Wiblet’s own.`, 'give yours another ID.', id);
      else if (id === 'asset' || id === itself || !/^[a-z]/.test(itself) && id === 'entry' || plain(m.records) && Object.hasOwn(m.records, id)) wrong(`A ready field can’t have the ID ${id}.`, 'choose another. A list in "records", the collection itself and pictures have IDs of their own, and each is used once on a site.', id);
      taken.add(id);
      if (type !== 'text' && type !== 'long-text' && type !== 'date' && type !== 'choice') wrong(`The ready field ${id} has no type an owner can add.`, 'use text, long-text, date or choice.', id);
      else if (type === 'date' ? !isDay(sample) : type === 'long-text' ? typeof sample !== 'string' || !sample.trim() : !isWords(sample)) wrong(`The ready field ${id} needs a "sample" to try its pages with.`, type === 'date' ? 'write a date as 2027-03-06.' : type === 'choice' ? 'write the name of something it could link to, such as an invented person.' : 'write some invented text.', id);
      else ready.push({ id, label, type, sample: sample as string });
    }
    if (!fields.some(f => f.id === s.titleField && f.type === 'text')) wrong('"titleField" doesn’t name a text field.', 'name the field that holds the title.', 'titleField');
  }
  // Compiled before the parts are read, because they can be in there. What is wrong with the code is told after what is wrong here.
  const made = entry ? await compile(dir, at, entry).catch((error: unknown) => { if (error instanceof Broken) return error; throw error; }) : undefined;
  let given: unknown = m.parts;
  if (made && !(made instanceof Broken) && made.template.parts !== undefined) {
    if (m.parts === undefined) for (const f of [...fields, ...ready]) if (RESERVED.includes(f.id)) wrong(`${f.id} is a field of Wiblet’s own.`, 'give yours another ID.', f.id);
    code = inCode({ at, entry: entry!, map: made.map }, made.template.parts);
    const here = plain(m.parts) ? m.parts : {};
    if (m.parts !== undefined && !Object.keys(here).length) inManifest('"parts" has nothing in it here.', 'remove it. What people edit is in the template’s code.', 'parts');
    for (const part of Object.keys(code.parts)) if (Object.hasOwn(here, part)) wrong(`"${part}" is in wiblet.json and in the template’s code.`, `take it out of "parts" in wiblet.json. With the same IDs in the code, everything people wrote stays where it is.`);
    given = { ...here, ...code.parts };
  }
  const parts = given === undefined ? undefined : readParts(given, { wrong, only, field: f => readField(f, true), kind: id => links.find(l => l.field === id)?.kind, targets });
  stop();
  // Left out when absent, so a project without it keeps the digest it was imported under.
  const { label, plural, titleField } = s as { label: string; plural?: string; titleField: string };
  const schema: RecordSchema = { label, ...(plural === undefined ? {} : { plural }), titleField, fields, ...(ready.length ? { ready } : {}), ...(parts ? { parts } : {}) };
  const fixtures = readFixtures(dir, at, fixtureFile!, schema, links, targets);
  if (made instanceof Broken) throw made;
  const { code: bundled, map, template } = made!, id = m.id as string, name = m.name as string;
  return { at, id, name, schema, links, targets, fixtures, kept: startsOf(parts), written: code?.written ?? (() => undefined), sometimes: code?.sometimes ?? new Set(), entry: entry!, code: bundled, map, template, digest: sha256(JSON.stringify([1, id, name, schema, links, targets, bundled])) };
}

/** The parts as a template exports them. `where` beside them is for messages: a trace for each ID, from when the template was loaded. */
interface InCode { parts: { [part: string]: unknown }; written: Project['written']; sometimes: Set<string> }
function inCode(p: Pick<Project, 'at' | 'entry' | 'map'>, given: unknown): InCode {
  const where = Object(given).where as unknown, traces = Array.isArray(where) ? where.filter((w): w is { id: string; stack: string } => plain(w) && typeof w.id === 'string' && typeof w.stack === 'string') : [];
  const { where: _, ...parts } = (JSON.parse(JSON.stringify(given) ?? 'null') ?? {}) as { [part: string]: unknown }, sometimes = new Set<string>();
  // Only the check asks for this, so it isn’t kept with the site.
  if (plain(parts.pages) && Array.isArray(parts.pages.templates)) for (const t of parts.pages.templates) if (plain(t) && Array.isArray(t.sometimes)) { for (const f of t.sometimes) sometimes.add(`${t.id} ${f}`); delete t.sometimes; }
  return { parts, sometimes, written: id => { const last = traces.findLast(w => w.id === id); return last && origin(p, last.stack); } };
}

function readFixtures(dir: string, at: string, name: string, schema: RecordSchema, links: Project['links'], targets: Project['targets']): Records {
  const { value, wrong, problems } = readJson(dir, at, name);
  if (!plain(value) || !Object.values(value).every(plain)) { wrong('Fixtures must be records by ID.', 'write { "paper-weather": { "title": … } }.'); throw new Broken(problems); }
  for (const [id, body] of Object.entries(value as Records)) {
    if (!/^[\w-]{1,100}$/.test(id)) wrong(`${id} can’t be an ID.`, 'use letters, digits, _ and -.', id);
    if (Object.hasOwn(startsOf(schema.parts), id)) wrong(`${id} is a page that the site starts with.`, 'give the record another ID. A menu couldn’t tell them apart.', id);
    for (const k of Object.keys(body)) if (!schema.fields.some(f => f.id === k)) wrong(`${id} has a field the schema doesn’t: ${k}.`, schema.ready?.some(r => r.id === k) ? 'leave it out. The pages are tried with its "sample" in wiblet.json.' : 'correct its name, or add it to the schema in wiblet.json.', k);
    for (const f of schema.fields) {
      const v = body[f.id], kind = links.find(l => l.field === f.id)?.kind;
      if (v === undefined) { wrong(`${id} leaves out ${f.id}.`, 'add it. Use null when it is empty.', id); continue; }
      const no = unfit(f, v, kind, targets, id);
      if (no) wrong(no.says, no.fix, no.at ?? id);
    }
  }
  if (!Object.keys(value).length) wrong('There are no fixtures, so no page can be tried.', 'add at least one invented record.');
  if (problems.length) throw new Broken(problems);
  return value as Records;
}
export const inside = (dir: string, file: string) => { const root = realpathSync(dir) + sep; return realpathSync(file).startsWith(root); };
const isLink = (file: string) => lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
export const NOT_LINKED = 'put the file itself there. A link isn’t followed, because an import would leave what it points to behind.';

/** The likeliest file someone meant, in the folder they named. */
function near(dir: string, file: string): string {
  const folder = dirname(file);
  if (!existsSync(folder)) return ` There is no folder ${relative(dir, folder) || '.'}.`;
  const [best] = readdirSync(folder).map(n => ({ n, far: distance(n, basename(file)) })).sort((a, b) => a.far - b.far);
  return best && best.far <= 3 ? ` The closest file there is ${best.n}.` : '';
}
export function distance(a: string, b: string): number {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => [...next, j ? Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1])) : i], []);
  return row[b.length]!;
}

/** Files a template can import beside code: a font, or a picture that belongs to no record. */
const BROUGHT = /\.(?:woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i;
function typeOf(file: string, bytes: Buffer): string | undefined {
  const end = extname(file).slice(1).toLowerCase(), named = Object.entries(ENDINGS).find(([, e]) => e === (end === 'jpeg' ? 'jpg' : end))?.[0], font = fontType(bytes);
  if (named?.startsWith('font/') || font) return font === named ? font : undefined;
  const seen = inspect(bytes), is = typeof seen === 'object' ? seen.type : seen === 'svg' ? 'image/svg+xml' : bytes.toString('latin1', 0, 4) === 'GIF8' ? 'image/gif' : undefined;
  return is === named ? is : undefined;
}

/** Imports reach this project's own files and nothing else: no packages, no addresses, nothing outside its folder. */
const ownFiles = (dir: string, at: string): Plugin => ({
  name: 'own-files',
  setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path, importer, resolveDir, kind }) => {
      if (kind === 'entry-point') return;
      const refuse = (text: string, fix: string) => ({ errors: [{ text, detail: fix }] });
      if (!/^\.\.?\//.test(path)) return refuse(`${path} isn’t a file of this project.`, 'a template can only use its own files, with a path that starts with ./ or ../. Nothing is installed or downloaded for it. Copy what you need into the project.');
      const file = resolve(resolveDir, path), found = existsSync(file) && lstatSync(file).isFile();
      if (isLink(file)) return refuse(`${path} is a link.`, NOT_LINKED);
      if (!found) return refuse(`There is no ${path} beside ${relative(dir, importer)}.`, `correct the import, or create ${join(at, relative(dir, file))}.${near(dir, file)}`);
      if (!inside(dir, file)) return refuse(`${path} is outside this project.`, 'copy it into the project. An import would leave it behind.');
      if (BROUGHT.test(file)) {
        const bytes = readFileSync(file);
        if (bytes.length > LARGEST_FILE) return refuse(`${path} is larger than 1 MB.`, 'make it smaller. Every page is drawn with it. For a font, WOFF2 with only the letters that you need is the smallest.');
        if (!typeOf(file, bytes)) return refuse(`${path} isn’t the kind of file its name says.`, 'save it again as that kind, or give it the right ending.');
      }
      return { path: file };
    });
    // The template gets its address. That is the file itself while someone edits, and a file of its own on the published site.
    b.onLoad({ filter: BROUGHT }, ({ path }) => { const bytes = readFileSync(path); return { contents: `export default "data:${typeOf(path, bytes)};base64,${bytes.toString('base64')}"`, loader: 'js' }; });
  },
});
async function compile(dir: string, at: string, entry: string): Promise<{ code: string; map: SourceMap; template: Template }> {
  const problem = ({ text, location, detail }: Message): Problem => ({
    file: location ? join(at, location.file) : join(at, entry), line: location?.line, column: location ? location.column + 1 : undefined, source: location?.lineText, says: text.replace(/([^.])$/, '$1.'),
    fix: typeof detail === 'string' && detail ? detail : 'correct this line. Nothing after it was checked.',
  });
  let code: string, map: SourceMap, template: Partial<Template>;
  try {
    const { outputFiles } = await bundle({ absWorkingDir: dir, entryPoints: [`./${entry}`], bundle: true, write: false, outdir: '.', format: 'esm', platform: 'neutral', target: 'es2022', charset: 'utf8', sourcemap: 'external', sourcesContent: false, logLevel: 'silent', plugins: [ownFiles(dir, at)] });
    const file = (end: string) => outputFiles.find(f => f.path.endsWith(end))!.text;
    code = file('.js'); map = new SourceMap(JSON.parse(file('.js.map')));
  } catch (error) {
    const { errors } = error as { errors?: Message[] };
    throw errors?.length ? new Broken(errors.map(problem)) : error;
  }
  const module = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  try {
    template = await import(module);
    // Every server and every update loads it again, and has to find the same.
    if (template.parts !== undefined && JSON.stringify(template.parts) !== JSON.stringify((await import(`${module}#again`)).parts)) throw Object.assign(new Error('What people can edit isn’t the same each time the template is loaded'), { fix: 'write IDs, labels and what a field starts with as they are. They can’t depend on the time, on chance or on anything outside the project.', stack: '' });
  } catch (error) { throw new Broken([thrown({ at, entry, map }, 'The template stopped while loading', error)]); }
  if (typeof template.pages !== 'function' || typeof template.render !== 'function') throw new Broken([{ file: join(at, entry), says: 'The template doesn’t export both pages and render.', fix: 'export two functions with those names. See projects/gallery/README.md.' }]);
  return { code, map, template: template as Template };
}
/** The project's own line that a trace leads to, or nothing. */
function origin({ at, map }: Pick<Project, 'at' | 'map'>, stack: string): { file: string; line: number; column: number; source: string | undefined } | undefined {
  for (const [, line, column] of stack.matchAll(/data:text\/javascript\S*?:(\d+):(\d+)/g)) {
    const from = map.findOrigin(Number(line), Number(column));
    if ('fileName' in from) return { file: join(at, from.fileName), line: from.lineNumber, column: from.columnNumber, source: readFileSync(join(resolve(at), from.fileName), 'utf8').split('\n')[from.lineNumber - 1] };
  }
  return undefined;
}
/** What was thrown, and the project's own line it came from if its trace says. An error can bring its own `fix`, and as its `cause` another line that it is about. */
function thrown({ at, entry, map }: Pick<Project, 'at' | 'entry' | 'map'>, what: string, error: unknown): Problem {
  const { message = String(error), stack = '', fix: own, cause } = Object(error) as Error & { fix?: unknown }, from = origin({ at, map }, stack);
  if (typeof own === 'string') { const other = cause instanceof Error ? origin({ at, map }, cause.stack ?? '') : undefined; return { ...(from ?? { file: join(at, entry) }), says: `${message.replace(/\.$/, '')}.${other ? ` The other is at ${other.file}:${other.line}.` : ''}`, fix: own }; }
  const says = `${what}: ${message}.`;
  return from ? { ...from, says, fix: 'correct this line. A field can be missing, null or empty while someone is still writing.' } : { file: join(at, entry), says, fix: 'look for what throws this in the template.' };
}

/** What a record holds in a field its site has only once an owner adds it. A choice holds an ID, as a real one would. */
const sampled = (r: ReadyField) => r.type === 'choice' ? `sample-${r.id}` : r.sample;
const looksAt = ({ schema, links, targets }: Project): Look => (field, value) => {
  const ready = schema.ready?.find(r => r.id === field && r.type === 'choice');
  if (ready) return value === sampled(ready) ? { label: ready.sample } : `This ${ready.label.toLowerCase()} isn’t available to you`;
  const kind = links.find(l => l.field === field)?.kind, t = targets.find(t => t.kind === kind && t.id === value);
  return t ? { label: t.label, ...(t.src ? { src: t.src } : {}) } : `This ${[...schema.fields, ...partFields(schema.parts)].find(f => f.id === field)?.label.toLowerCase() ?? field} isn’t available to you`;
};
/** What a template gave as its pages, or one that nobody could take for a page, which `check` then names. */
const listed = (given: { path: string; label: string }[]) => Array.isArray(given) && given.every(g => plain(g) && typeof g.path === 'string') ? given : [{ path: '', label: '' }];
/** The pages of these records and kept entries, and what a template gets beside the records to draw each. Nothing, for a project without `parts`. */
interface Whole { pages: SitePage[]; at(path: string): { site?: Site; page?: KeptPage | null } }
export const wholeOf = (template: Template, parts: SiteParts | null | undefined, records: Records, kept: Records): Whole => parts ? wholeSite({ pages: (r, site) => listed(template.pages(r, site)) }, parts.pages?.templates ?? [], records as Parameters<typeof wholeSite>[2], kept as Parameters<typeof wholeSite>[3]) : { pages: template.pages(records), at: () => ({}) };
export const draw = (p: Project, whole: Whole, path: string, records: Records, purpose: 'preview' | 'public') => p.template.render({ path, records, purpose, look: looksAt(p), ...whole.at(path) });
/** Every page of the fixtures and of what the project starts with, as visitors would get it. */
export const publicPages = (p: Project) => { const whole = wholeOf(p.template, p.schema.parts, p.fixtures, p.kept); return whole.pages.map(({ path, label }) => ({ path, label, html: () => draw(p, whole, path, p.fixtures, 'public').html })); };

/** Draws every page every way the Workbench and visitors would, on a site as it is imported and on one that has the fields the design is ready for. Gives what is wrong, or nothing.
 * `real` is for what people keep on a site. They can move a page that the template links to, which is no fault of the template. */
export function check(p: Project, real = false): { problems: Problem[]; pages: string[] } {
  const problems: Problem[] = [], faults = new Set<string>(), file = join(p.at, p.entry);
  /** The same thing wrong on several pages is one problem. */
  const pageProblems = new Map<string, { paths: Set<string>; fix: string; on: string }>();
  /** The kind of site being tried, for the messages. Empty for one as it is imported. */
  let on = '';
  const wrong = (path: string, says: string, fix: string) => { const known = pageProblems.get(says); if (known) known.paths.add(path); else pageProblems.set(says, { paths: new Set([path]), fix, on }); };
  const attempt = <T>(what: string, run: () => T): T | undefined => {
    try { return run(); }
    catch (error) { // One fault can stop many pages. The first is enough to find it.
      const q = thrown(p, what, error), fault = `${q.file} ${q.line} ${(error as Error)?.message}`;
      if (!faults.has(fault)) { faults.add(fault); problems.push(q); }
      return undefined;
    }
  };
  const { parts } = p.schema, sample = (f: Field) => sampleOf(f, p.links.find(l => l.field === f.id)?.kind, p.targets), starts = tried(parts, p.kept, sample), NONE: Whole = { pages: [], at: () => ({}) };
  const siteOf = (records: Records, kept: Records, fewest = 1): Whole => {
    const whole = attempt('The list of pages could not be made', () => wholeOf(p.template, p.schema.parts, records, kept)), list = whole?.pages;
    if (whole && (!Array.isArray(list) || list.length < fewest || !list.every(g => plain(g) && typeof g.path === 'string' && /^\/([\w-]+(\/[\w-]+)*)?$/.test(g.path) && (g.entry !== undefined || isWords(g.label))))) {
      const says = `pages() must give ${fewest ? 'at least one { path, label }' : 'a list of { path, label } for a site with no entries too, and it can be an empty one'}.`;
      if (!problems.some(q => q.says.startsWith('pages() must give'))) problems.push({ file, says, fix: 'start each path with / and use letters, digits, _, - and / in it.' });
      return NONE;
    }
    return whole ?? NONE;
  };
  const ready = p.schema.ready ?? [], own = p.schema.fields.map(f => f.id), blank = (ids: string[]) => Object.fromEntries(ids.map(f => [f, null]));
  const given = (more: ReadyField[]): Records => Object.fromEntries(Object.entries(p.fixtures).map(([id, body]) => [id, { ...body, ...Object.fromEntries(more.map(r => [r.id, sampled(r)])) }]));

  const brought = new Map<string, OwnFile | null>();
  /** A picture or a font in a page goes out as a file of the published site. An editor would still see one that can’t. */
  const alone = (path: string, html: string) => {
    const has = embedded(asFiles(html, brought).html);
    if (has.has('picture')) wrong(path, 'has a picture written into it that can’t be published. An editor would see it and visitors wouldn’t.', 'keep it as a file in the project, an SVG, PNG, JPEG, WebP or GIF of at most 1 MB, import it in the template, and use what the import gives as its address.');
    if (has.has('font')) wrong(path, 'has a font written into it that can’t be published. An editor would see it and visitors wouldn’t.', 'keep it as a file in the project, a WOFF2, WOFF, TTF or OTF of at most 1 MB, import it in the template, and use what the import gives as its address.');
  };
  const one = (path: string, records: Records, site: Whole, purpose: 'preview' | 'public', when: string) => {
    const made = attempt(`${path} could not be drawn for ${purpose === 'preview' ? 'an editor' : 'visitors'}${when}`, () => draw(p, site, path, records, purpose));
    if (!made) return;
    if (!plain(made) || typeof made.html !== 'string' || !Array.isArray(made.occurrences) || !/^<!doctype html>/i.test(made.html) || !/<\/head>/.test(made.html) || !/<body[\s>]/.test(made.html)) { wrong(path, 'isn’t a whole page.', 'return { html, occurrences } from render(), with html from <!doctype html> to </html>.'); return; }
    if (/<(script|iframe|object|embed|base)[\s>]/i.test(made.html)) wrong(path, 'has a script, a frame or a <base>.', 'remove it. The preview drops these, so an editor would see another page than visitors.');
    if (purpose === 'public' && marked(made.html)) wrong(path, 'has editing marks in what visitors get.', 'add data-wb- marks only when purpose is "preview".');
    return made;
  };
  /** What the pages went on without, where the project keeps a list of it: see 01c. */
  const left: { says: string; fix: string; stack?: string }[] = (Object(p.template.parts) as { leftOut?: [] }).leftOut ?? [];
  /** Every page of a site whose owner has added these. Gives the digest of each as visitors get it. */
  const drawAll = (more: ReadyField[]): Map<string, string> => {
    on = more.length ? ` on a site with ${more.map(r => r.id).join(' and ')}` : '';
    const records = given(more), fields = new Set([...own, ...more.map(r => r.id), ...(parts ? [...Object.values(PAGE), ...Object.values(MENU), ...partFields(parts).map(f => f.id)] : [])]), out = new Map<string, string>();
    const site = siteOf(records, starts), pages = site.pages.map(g => g.path), twice = pages.find((path, i) => pages.indexOf(path) !== i), known = new Set(pages);
    // Where a menu goes is for whoever writes it to say, and no fault of the template.
    const said = new Set(Object.values(starts).flatMap(b => Array.isArray(b[MENU.items]) ? (b[MENU.items] as { href?: string }[]).map(i => i.href?.replace(/[?#].*/s, '')) : []));
    if (real) for (const s of parts?.pages?.start ?? []) known.add(s.path);
    // Someone can move a page that is kept here. Two that the template lists are its own doing, whoever asks.
    if (real && twice !== undefined && site.pages.some(g => g.path === twice && g.entry !== undefined)) problems.push({ file, says: sharing(site.pages, twice), fix: 'have someone move one of them, under Pages. It is nothing in the project’s code.' });
    else if (twice !== undefined) problems.push({ file, says: `Two pages have the same address${on}${parts ? `, ${twice}` : ''}.`, fix: site.pages.some(g => g.path === twice && g.entry !== undefined) ? 'take that page out of pages(). Wiblet lists the pages that people edit itself.' : 'give each record and page its own path in pages().' });
    for (const path of pages) {
      left.length = 0;
      const seen = one(path, records, site, 'preview', on), visitors = one(path, records, site, 'public', on);
      // With what the project came with, it is the project’s own mistake. What people wrote is left out without a word.
      if (!real) for (const { says, fix, stack } of left) if (!problems.some(p => p.says === says)) problems.push({ file, ...origin(p, stack ?? ''), says, fix });
      out.set(path, sha256(visitors?.html ?? '')); // Whole pages would fill the memory of a small computer: a font is in each.
      if (visitors) alone(path, visitors.html);
      if (!seen || !visitors) continue;
      const ids = seen.occurrences.map(o => o.id), marked = [...seen.html.matchAll(/ data-wb-occurrence="([^"]*)"/g)].map(m => m[1]!);
      if (new Set(ids).size !== ids.length || !ids.every(id => /^[\w:.-]+$/.test(id))) wrong(path, 'has an occurrence ID that is used twice or isn’t plain.', 'build each from its place on the page and the record, such as cover:paper-weather.');
      if (marked.length !== ids.length || !ids.every(id => marked.includes(id))) wrong(path, 'marks other parts than it lists.', 'give every marked part an entry in occurrences, and the other way round.');
      const nowhere = seen.occurrences.flatMap(o => Array.isArray(o.fieldIds) && o.fieldIds.length ? o.fieldIds.filter(f => !fields.has(f)) : ['']);
      if (nowhere.length) wrong(path, 'has a part that leads to no field in the schema.', ready.some(r => nowhere.includes(r.id)) ? 'mark a field from "ready" only when the record has it. Most sites won’t.' : 'list field IDs from wiblet.json in fieldIds.');
      const strange = seen.occurrences.map(o => o.entry).find(e => e !== undefined && !Object.hasOwn(records, String(e)) && !Object.hasOwn(starts, String(e)));
      if (strange !== undefined) wrong(path, `has a part of ${String(strange)}, which isn’t an entry here.`, 'give the ID of a record, or of the page, menu, details or design as it came to the template: page.id, menu_ and the menu’s ID, site_details or site_design. Or leave "entry" out.');
      if (ids.some(id => visitors.html.includes(id))) wrong(path, 'tells visitors the ID of an editable part.', 'use occurrence IDs only when purpose is "preview".');
      for (const [, to] of visitors.html.matchAll(/<a\b[^>]*? href="(\/[^"#?]*)/g)) if (!known.has(to!) && !said.has(to!)) wrong(path, `links to ${to}, which isn’t a page.`, `correct the link, or add the page to pages()${p.template.parts === undefined ? '' : ', or to declare() if people edit it'}.`);
      // The same page for both, but for the marks. Records with gaps are left out: an editor may be told what is missing.
      const whole = Object.fromEntries(Object.entries(records).filter(([, body]) => Object.values(body).every(v => v !== null && v !== '')));
      const filled = siteOf(whole, tried(parts, p.kept, sample, true)), [mine, theirs] = (['preview', 'public'] as const).map(purpose => one(path, whole, filled, purpose, on));
      if (mine && theirs && mine.html.replace(/ data-wb-(occurrence|part)="[^"]*"/g, '') !== theirs.html) wrong(path, 'isn’t the same page for an editor and for visitors.', 'draw both the same way and add only the marks for "preview".');
    }
    return out;
  };
  const plainly = drawAll([]), pages = [...plainly.keys()];
  // Each by itself as well: an owner may add one and never the other.
  for (const r of ready) if (![...drawAll([r])].some(([path, drawn]) => drawn !== plainly.get(path)) && !problems.length) problems.push({ file, says: `No page shows ${r.id}, which this design is said to be ready for.`, fix: 'draw it when a record has it, or take it out of "ready" in wiblet.json.' });
  if (ready.length > 1) drawAll(ready);
  on = '';
  // A new entry has nothing in it, and an editor may not see every field.
  const [id] = Object.keys(p.fixtures);
  for (const [body, when] of [[blank(own), ' while it is empty'], ...(ready.length ? [[blank([...own, ...ready.map(r => r.id)]), ' while it is empty'] as const] : []), [{}, ' when its fields are hidden']] as const) {
    const records = { [id!]: body }, site = siteOf(records, emptied(starts, !Object.keys(body).length));
    for (const { path } of site.pages) one(path, records, site, 'preview', when);
  }
  // Someone may see none of the site's own pages, menus and settings, and a new site has published none.
  const nothing = parts && siteOf(p.fixtures, {});
  for (const { path } of nothing?.pages ?? []) for (const purpose of ['preview', 'public'] as const) one(path, p.fixtures, nothing!, purpose, ' without the site’s own menus and settings');
  for (const kept of parts ? [starts, {}] : [{}]) {
    const site = siteOf({}, kept, 0);
    for (const { path } of site.pages) alone(path, one(path, {}, site, 'public', ' with nothing to show')?.html ?? '');
  }
  // What visitors get in place of something missing may be a picture itself, on the entry's page or in a list. A page that can't be drawn like this isn't published like this.
  const without = own.map((f): [Records, Records] => [Object.fromEntries(Object.entries(p.fixtures).map(([id, body]) => [id, { ...body, [f]: null }])), starts]);
  for (const [records, kept] of [[{ [id!]: blank(own) }, emptied(starts)], ...without] as [Records, Records][]) { const site = siteOf(records, kept); for (const { path } of site.pages) try { alone(path, String(draw(p, site, path, records, 'public').html)); } catch { /* An editor's was drawn above. */ } }
  // A release asks for this too, and does without if it stops.
  try { alone('/not-found', String(draw(p, wholeOf(p.template, p.schema.parts, p.fixtures, p.kept), '/not-found', p.fixtures, 'public').html)); } catch { /* A plain page takes its place. */ }
  // A field that a template lists and never draws would be asked for, and would show nowhere.
  if (parts && !problems.length && !pageProblems.size) {
    const all = tried(parts, {}, sample, true), html = (id: string, change: Records[string]) => { const path = all[id]![PAGE.path] as string; return attempt(`${path} could not be drawn with one field changed`, () => draw(p, wholeOf(p.template, p.schema.parts, p.fixtures, { ...all, [id]: { ...all[id], ...change } }), path, p.fixtures, 'public').html); };
    for (const t of parts.pages?.templates ?? []) for (const id of t.fields) if (!p.sometimes.has(`${t.id} ${id}`)) {
      // The first option can well be what the page is without one, so one of them has to make a difference.
      const page = `page-from-${t.id}`, f = parts.pages!.fields.find(f => f.id === id)!, values = f.type === 'option' ? f.of.map(o => o.value) : [all[page]![id]], empty = html(page, { [id]: null });
      if (values.some(v => v !== null) && values.every(v => html(page, { [id]: v }) === empty)) problems.push(p.written(id) ? { ...p.written(id)!, says: `The template ${t.id} has ${id}, and its page is the same without it.`, fix: 'print what is in it, or take it out.' } : { file, says: `The template ${t.id} doesn’t show ${id}, which wiblet.json says it does.`, fix: 'draw it from page.values, or take it out of the template’s "fields".' });
    }
  }
  for (const [says, { paths, fix, on }] of pageProblems) problems.push({ file, says: `${[...paths][0]} ${says}${on && ` That is${on}.`}${paths.size > 1 ? ` The same is wrong on ${paths.size - 1} more.` : ''}`, fix });
  return { problems, pages };
}

/** Loads it and refuses anything `check` finds. */
export async function sound(at: string): Promise<Project & { pages: string[] }> {
  const project = await load(at), { problems, pages } = check(project);
  if (problems.length) throw new Broken(problems);
  return { ...project, pages };
}

const RECORD = 'wiblet-build.json';
/** Writes the fixtures’ pages to a new folder, or over an earlier build. It is only for looking at: nothing can publish it. */
export async function build(at: string, out: string): Promise<{ out: string; digest: string; files: string[] }> {
  const p = await sound(at), to = resolve(out);
  if (existsSync(to) && readdirSync(to).length && !existsSync(join(to, RECORD))) throw new Stop(`${out} has something else in it. Name a new folder. Nothing was changed.`);
  const notice = '<p role="note" style="margin:0;padding:8px 5vw;background:#1c1b17;color:#fff;font:15px/1.5 system-ui,sans-serif">Fixture build. This is invented content, not a release, and can’t be published.</p>';
  const files = Object.fromEntries(publicPages(p).map(({ path, html }) => [path === '/' ? 'index.html' : `${path.slice(1)}/index.html`,
    html().replace('</head>', '<meta name="robots" content="noindex"></head>').replace(/<body[^>]*>/, body => body + notice)] as const).sort(([a], [b]) => a < b ? -1 : 1));
  const sums = Object.fromEntries(Object.entries(files).map(([name, html]) => [name, sha256(html)]));
  const digest = sha256(JSON.stringify([p.digest, sums]));
  mkdirSync(dirname(to), { recursive: true });
  const half = mkdtempSync(join(dirname(to), '.wiblet-build-'));
  try {
    chmodSync(half, 0o755);
    for (const [name, html] of Object.entries({ ...files, [RECORD]: `${JSON.stringify({ format: 1, kind: 'fixture', publishable: false, site: p.id, project: p.digest, digest, files: sums }, null, 2)}\n` })) {
      mkdirSync(dirname(join(half, name)), { recursive: true }); writeFileSync(join(half, name), html);
    }
    rmSync(to, { recursive: true, force: true });
    renameSync(half, to);
  } catch (error) { rmSync(half, { recursive: true, force: true }); throw error; }
  return { out, digest, files: Object.keys(files) };
}
