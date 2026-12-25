import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { build as bundle, type Message, type Plugin } from 'esbuild';
import type { Field, ReadyField, RecordSchema, SiteParts } from '../../admin/src/contracts.ts';
import { distance, origin, thrown, type check as checking, type pagesAs as viewing, type Drawable, type Place, type Problem, type seen as seeing, type Seen, type Trace, type View } from './checking.ts';
import { ENDINGS, fontType, LARGEST_FILE } from './embedded.ts';
import { Stop } from '../../../internal/bridge/private.ts';
import { readParts, RESERVED, startsOf, type Reader } from './parts.ts';
import { inspect } from './pictures.ts';
import { projectPicture } from './project-picture.ts';
import { styles, unused } from './styles.ts';
import { forReact, neverAsked, reactOptions } from './react/bundle.ts';
import { inReact, OWN } from './react/name.ts';
import { ask, LONGEST, NoAnswer, Stopped } from './room/ask.ts';
import { idFor } from './site-id.ts';
import { isDay, isWords, plain, unfit, type Records } from './shapes.ts';
import { madeFor } from './version.ts';

export type { Problem, View };
export class Broken extends Stop {
  problems: Problem[];
  /** `also` is one more thing to know, after them. */
  constructor(problems: Problem[], also?: string) { super([...problems.map(told), ...(also ? [also] : [])].join('\n\n')); this.problems = problems; }
}
export const told = (p: Problem) => `${p.file}${p.line ? `:${p.line}${p.column ? `:${p.column}` : ''}` : ''}: ${p.says}${p.source ? `\n    ${p.source.replace(/\p{C}+/gu, ' ').trim().slice(0, 300)}` : ''}\n  To fix it: ${p.fix}`;

export interface Project extends Drawable {
  id: string;
  name: string;
  /** `places`, asked for one. */
  written(id: string): Place | undefined;
  /** What is written in the code of a project in React and never comes on a page. The check stops at it. */
  loose: (Problem & { perhaps: boolean })[];
  /** The template and its own files as one JavaScript module. It never runs in this program. */
  code: string;
  /** Of everything an import would take. Fixtures aren't part of it. */
  digest: string;
}

export const PICTURES: { [end: string]: string } = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
export const LARGEST = 1_000_000;
/** A project can leave out "schema" and "fixtures", and then it has no entries. A site always has a collection of its own, so this stands there, with one entry to try it with. Its IDs are none that anyone would choose for something else. */
const NONE = { schema: { label: 'Site entry', plural: 'Site entries', titleField: 'entry_title', fields: [{ id: 'entry_title', label: 'Title', type: 'text', display: 'title' }] }, fixtures: { 'an-entry-of-none': { entry_title: 'An entry' } } };
const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

/** A JSON file, with the line each named thing is on. */
/** Where this key is, by the keys that lead to it, in text that is known to be JSON. */
function keyIn(text: string, path: string[]): number {
  const inside: (string | null)[] = []; let key: string | null = null;
  for (const m of text.matchAll(/"(?:[^"\\]|\\[^])*"(\s*:)?|[{}[\]]/g)) {
    if (m[1]) { key = JSON.parse(m[0].slice(0, -m[1].length)) as string; if (inside.length === path.length && [...inside.slice(1), key].every((k, i) => k === path[i])) return m.index; }
    else if (/^[{[]$/.test(m[0])) { inside.push(key); key = null; } else if (/^[}\]]$/.test(m[0])) inside.pop();
  }
  return -1;
}
export function readJson(dir: string, at: string, name: string, missing?: string) {
  const file = join(at, name);
  let text: string;
  try { text = readFileSync(join(dir, name), 'utf8').replace(/^\ufeff/, ''); } // Some programs start a file with a mark that isn’t JSON.
  catch { throw new Broken([{ file, says: 'There is no such file.', fix: missing ?? (name === 'wiblet.json' ? 'name the folder that holds the project’s wiblet.json.' : `create it, or correct its name in ${join(at, 'wiblet.json')}.`) }]); }
  const problems: Problem[] = [];
  /** `about` is an ID, a value or a key in the file. The last thing with that ID, or else its first appearance, is where to look. Several are keys, each inside the one before. */
  const wrong = (says: string, fix: string, about?: string | string[]): void => {
    if (Array.isArray(about)) { const at = keyIn(text, about); return at < 0 ? wrong(says, fix, about[0]) : tell(at, says, fix); }
    const quoted = JSON.stringify(about ?? null), named = about === undefined ? -1 : text.lastIndexOf(`"id": ${quoted}`);
    const from = about === undefined || named >= 0 ? named : text.indexOf(quoted);
    tell(from, says, fix);
  };
  const tell = (from: number, says: string, fix: string) => { const line = from < 0 ? undefined : text.slice(0, from).split('\n').length; problems.push({ file, line, source: line === undefined ? undefined : text.split('\n')[line - 1], says, fix }); };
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
    const found = code && [...near, ...(about === undefined ? [] : [about])].flatMap(id => code!.places[id] ?? [])[0];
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
  if (m.id === undefined || m.id === '') wrong('The project has no ID yet.', `write one in wiblet.json, such as "id": ${JSON.stringify(idFor(dir, m.name))}. It is for good once the site is imported.`, 'id');
  else if (typeof m.id !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(m.id)) wrong('The project needs an ID.', 'set "id" to lower-case letters, digits and dashes, starting with a letter. It can’t change after an import.', 'id');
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
  const entry = own(m.template, 'The template'), bare = m.schema === undefined && m.fixtures === undefined, fixtureFile = bare ? null : own(m.fixtures, 'The fixtures');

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
      else if (!matchesPicture(type, bytes)) wrong(`The picture ${t.id} isn’t a picture, or it is damaged or cut off.`, 'check the file ending, then open it and save it again.', file);
      else targets.push({ kind, id: t.id, label: t.label, src: `data:${type};base64,${bytes.toString('base64')}` });
    }
  };
  if (m.pictures !== undefined) known('asset', m.pictures, 'pictures', ['file']);
  if (m.records !== undefined && !plain(m.records)) wrong('"records" must be an object of lists.', 'write { "artists": [ … ] }.', 'records');
  for (const [kind, list] of Object.entries(plain(m.records) ? m.records : {})) {
    if (kind === 'asset' || !/^[a-z][a-z0-9-]{0,62}$/.test(kind)) wrong(`Records can’t be called ${kind}.`, 'use lower-case letters, digits and dashes. "asset" is taken by pictures.', kind);
    else known(kind, list, kind, []);
  }

  const s = bare ? NONE.schema : m.schema, fields: RecordSchema['fields'] = [], ready: ReadyField[] = [], taken = new Set<string>();
  /** One field of the schema, or, with `part`, of the pages or settings. Those can also be an option or a colour. */
  const readField = (f: unknown, part = false): Field | undefined => {
    if (!plain(f) || typeof f.id !== 'string' || !/^[a-z][a-zA-Z0-9_-]{0,62}$/.test(f.id) || !isWords(f.label)) { wrong('Every field needs an "id" and a "label".', 'start the ID with a lower-case letter, then use letters, digits, _ and -.', plain(f) && typeof f.id === 'string' ? f.id : 'fields'); return undefined; }
    const { id, label, help, type } = f as { id: string; label: string; help?: unknown; type: unknown };
    if (taken.has(id)) wrong(`Two fields have the ID ${id}.`, `give each its own.${part ? ` Those of an entry, in wiblet.json, count too.` : ''} A field keeps its ID when its label or place changes.`, id);
    else if ((m.parts !== undefined || code) && RESERVED.includes(id)) wrong(`${id} is a field of Wiblet’s own.`, 'give yours another ID.', id);
    else if (part && (id === 'asset' || plain(m.records) && Object.hasOwn(m.records, id))) wrong(`A field can’t have the ID ${id}, which is that of a list here.`, 'choose another. Each ID is used once on a site.', id);
    taken.add(id);
    if (help !== undefined && !isWords(help)) wrong(`The help of ${id} isn’t one line of text.`, 'shorten it or remove it.', id);
    const base = { id, label, ...(isWords(help) ? { help } : {}) }, common = ['id', 'label', 'help', 'type'], about = `The field ${id}`;
    if (type === 'text') { only(f, part ? common : [...common, 'display'], about); if (f.display !== undefined && f.display !== 'title') wrong(`The field ${id} can only have "display": "title".`, 'correct or remove it.', id); return { ...base, type, ...(f.display === 'title' ? { display: 'title' as const } : {}) }; }
    if (type === 'long-text') { only(f, common, about); return { ...base, type }; }
    if (type === 'date') { only(f, part ? common : [...common, 'notBefore'], about); return { ...base, type, ...(typeof f.notBefore === 'string' ? { notBefore: f.notBefore } : {}) }; }
    if (type === 'image') { only(f, common, about); links.push({ field: id, kind: 'asset' }); return { ...base, type, options: [] }; }
    if (type === 'document') { only(f, common, about); links.push({ field: id, kind: '_file' }); return { ...base, type, options: [] }; }
    if (type === 'video') { only(f, common, about); return { ...base, type }; }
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
    wrong(`The field ${id} has no type Wiblet knows.`, part ? 'use text, long-text, date, choice, image, document, video, option or colour.' : 'use text, long-text, date, choice, image, document or video.', id);
    return undefined;
  };
  if (!plain(s) || !Array.isArray(s.fields) || !s.fields.length || !isWords(s.label)) wrong('The schema needs a "label", a "titleField" and at least one field.', 'write { "label": "Workshop", "titleField": "title", "fields": [{ "id": "title", "label": "Title", "type": "text", "display": "title" }] }. A site with no entries leaves out both "schema" and "fixtures".', 'schema');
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
  // esbuild resolves directory aliases (including /var on macOS). Compare its paths under that same root, but report the spelling the developer used.
  const made = entry ? await compile(realpathSync(dir), at, entry, { titleField: String(plain(s) ? s.titleField : ''), fields, ready }).catch((error: unknown) => { if (error instanceof Broken) return error; throw error; }) : undefined;
  let given: unknown = m.parts;
  if (made && !(made instanceof Broken) && made.parts !== undefined) {
    if (m.parts === undefined) for (const f of [...fields, ...ready]) if (RESERVED.includes(f.id)) wrong(`${f.id} is a field of Wiblet’s own.`, 'give yours another ID.', f.id);
    code = inCode({ at, trace: made.trace }, made.parts);
    const here = plain(m.parts) ? m.parts : {};
    if (m.parts !== undefined && !Object.keys(here).length) inManifest('"parts" has nothing in it here.', 'remove it. What people edit is in the template’s code.', 'parts');
    for (const part of Object.keys(code.parts)) if (Object.hasOwn(here, part)) wrong(`"${part}" is in wiblet.json and in the template’s code.`, `take it out of "parts" in wiblet.json. With the same IDs in the code, everything people wrote stays where it is.`);
    given = { ...here, ...code.parts };
  }
  const parts = given === undefined ? undefined : readParts(given, { wrong, only, field: f => readField(f, true), kind: id => links.find(l => l.field === id)?.kind, targets, taken: [...fields, ...ready].map(f => f.id).concat(ownId(Object(s) as { label?: unknown }), links.map(l => l.kind)), inCode: Boolean(code) });
  stop();
  // Left out when absent, so a project without it keeps the digest it was imported under.
  const { label, plural, titleField } = s as { label: string; plural?: string; titleField: string };
  const schema: RecordSchema = { label, ...(plural === undefined ? {} : { plural }), titleField, fields, ...(ready.length ? { ready } : {}), ...(parts ? { parts } : {}), ...(bare ? { none: true as const } : {}) };
  const fixtures = bare ? NONE.fixtures : readFixtures(dir, at, fixtureFile!, schema, links, targets);
  if (made instanceof Broken) throw made;
  const { code: bundled, trace } = made!, places = code?.places ?? {}, id = m.id as string, name = m.name as string;
  return { at, id, name, schema, links, targets, fixtures, kept: startsOf(parts), places, written: id => Object.hasOwn(places, id) ? places[id] : undefined, sometimes: code?.sometimes ?? [], loose: inReact(entry!) ? loose(made!, { at, entry: entry! }, [...schema.fields, ...schema.ready ?? []].map(f => f.id)) : [], entry: entry!, code: bundled, trace, digest: sha256(JSON.stringify([1, id, name, schema, links, targets, bundled])) };
}

/** The ID that an import gives the site’s own collection, as drafts.fresh_id makes it. */
const ownId = (s: { label?: unknown }) => String(s.label).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
/** The parts as a template exports them. `where` beside them is for messages: a trace for each ID, from when the template was loaded. */
interface InCode { parts: { [part: string]: unknown }; places: Drawable['places']; sometimes: string[] }
function inCode(p: Pick<Drawable, 'at' | 'trace'>, given: unknown): InCode {
  const where = Object(given).where as unknown, traces = Array.isArray(where) ? where.filter((w): w is { id: string; stack: string } => plain(w) && typeof w.id === 'string' && typeof w.stack === 'string') : [];
  const { where: _, ...parts } = (JSON.parse(JSON.stringify(given) ?? 'null') ?? {}) as { [part: string]: unknown }, sometimes = new Set<string>();
  // Only the check asks for this, so it isn’t kept with the site.
  if (plain(parts.pages) && Array.isArray(parts.pages.templates)) for (const t of parts.pages.templates) if (plain(t) && Array.isArray(t.sometimes)) { for (const f of t.sometimes) sometimes.add(`${t.id} ${f}`); delete t.sometimes; }
  if (Array.isArray(parts.collections)) for (const c of parts.collections) if (plain(c) && Array.isArray(c.sometimes)) { for (const f of c.sometimes) sometimes.add(`${c.id} ${f}`); delete c.sometimes; }
  return { parts, sometimes: [...sometimes], places: Object.fromEntries(traces.flatMap(w => { const from = origin(p, w.stack); return from ? [[w.id, from]] : []; })) };
}

function readFixtures(dir: string, at: string, name: string, schema: RecordSchema, links: Project['links'], targets: Project['targets']): Records {
  const { value, wrong, problems } = readJson(dir, at, name);
  if (!plain(value) || !Object.values(value).every(plain)) { wrong('Fixtures must be records by ID.', 'write { "paper-weather": { "title": … } }.'); throw new Broken(problems); }
  for (const [id, body] of Object.entries(value as Records)) {
    if (!/^[\w-]{1,100}$/.test(id)) wrong(`${id} can’t be an ID.`, 'use letters, digits, _ and -.', id);
    if (Object.hasOwn(startsOf(schema.parts), id)) wrong(`${id} is a page that the site starts with.`, 'give the record another ID. A menu couldn’t tell them apart.', id);
    for (const k of Object.keys(body)) if (!schema.fields.some(f => f.id === k)) wrong(`${id} has a field the schema doesn’t: ${k}.`, schema.ready?.some(r => r.id === k) ? 'leave it out. The pages are tried with its "sample" in wiblet.json.' : 'correct its name, or add it to the schema in wiblet.json.', [id, k]);
    for (const f of schema.fields) {
      const v = body[f.id], kind = links.find(l => l.field === f.id)?.kind;
      if (v === undefined) { wrong(`${id} leaves out ${f.id}.`, 'add it. Use null when it is empty.', id); continue; }
      const no = unfit(f, v, kind, targets, id);
      if (no) wrong(no.says, no.fix, [id, f.id]);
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

/** Files a template can import beside code: a font, or a picture that belongs to no record. */
const BROUGHT = /\.(?:woff2?|ttf|otf|svg|png|jpe?g|webp|gif)$/i;
function matchesPicture(type: string, bytes: Buffer): boolean {
  const picture = projectPicture(bytes);
  return picture?.type === type && picture.whole;
}
function typeOf(file: string, bytes: Buffer): string | undefined {
  const end = extname(file).slice(1).toLowerCase(), named = Object.entries(ENDINGS).find(([, e]) => e === (end === 'jpeg' ? 'jpg' : end))?.[0], font = fontType(bytes);
  if (named?.startsWith('font/') || font) return font === named ? font : undefined;
  if (named === 'image/gif') return bytes.toString('latin1', 0, 4) === 'GIF8' ? named : undefined;
  if (named === 'image/svg+xml') return matchesPicture(named, bytes) ? named : undefined;
  // Unlike pictures listed in the manifest, direct raster imports also have a pixel limit.
  const seen = inspect(bytes);
  return typeof seen === 'object' && seen.type === named ? named : undefined;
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
const ENDLESS = 'look for a loop in the template that never ends, or for something that grows and grows.';
async function compile(dir: string, at: string, entry: string, collection: Parameters<typeof forReact>[1]): Promise<{ code: string; trace: Trace; parts: unknown }> {
  const problem = ({ text, location, detail }: Message): Problem => ({
    file: location ? join(at, location.file) : join(at, entry), line: location?.line, column: location ? location.column + 1 : undefined, source: location?.lineText, says: text.replace(/([^.])$/, '$1.'),
    fix: typeof detail === 'string' && detail ? detail : 'correct this line. Nothing after it was checked.',
  });
  let code: string, trace: Trace;
  try {
    const { outputFiles, metafile } = await bundle({ metafile: true,  ...(inReact(entry) ? reactOptions : {}), absWorkingDir: dir, entryPoints: [`./${entry}`], bundle: true, write: false, outdir: '.', format: 'esm', platform: 'neutral', target: 'es2022', charset: 'utf8', sourcemap: 'external', sourcesContent: false, logLevel: 'silent', plugins: [styles(dir, inReact(entry)), ...(inReact(entry) ? [forReact(dir, collection)] : []), ownFiles(dir, at)] });
    const file = (end: string) => outputFiles.find(f => f.path.endsWith(end))!.text;
    code = file('.js');
    const map = JSON.parse(file('.js.map')) as Trace['map'] & { sources: string[] };
    // So that a message can show the line. Fonts and pictures have none, and nor does what Wiblet brings to a site in React.
    trace = { map, sources: Object.fromEntries(map.sources.filter(name => name !== null && !BROUGHT.test(name) && !name.startsWith(`${OWN}:`)).map(name => [name, readFileSync(join(dir, name!), 'utf8')])) };
    const lost = unused(dir, metafile!, inReact(entry)); if (lost.length) throw { errors: lost };
  } catch (error) {
    const { errors } = error as { errors?: Message[] };
    throw errors?.length ? new Broken(errors.map(problem)) : error;
  }
  const stopped = (error: unknown) => error instanceof NoAnswer ? new Broken([{ file: join(at, entry), says: `The template didn’t finish loading: ${error.message}.`, fix: ENDLESS }]) : new Broken([thrown({ at, entry, trace }, 'The template stopped while loading', error)]);
  let is: { pages: boolean; render: boolean; parts: unknown; again: boolean };
  // Every server and every update loads it again, and has to find the same.
  try { is = (await ask<typeof is>('template', [code, `${code}\n// again`], null)).value; } catch (error) { throw stopped(error); }
  if (!is.again) throw stopped(Object.assign(new Error('What people can edit isn’t the same each time the template is loaded'), { fix: 'write IDs, labels and what a field starts with as they are. They can’t depend on the time, on chance or on anything outside the project.', stack: '' }));
  if (!is.pages || !is.render) throw new Broken([{ file: join(at, entry), says: 'The template doesn’t export both pages and render.', fix: 'export two functions with those names. See projects/gallery/README.md.' }]);
  return { code, trace, parts: is.parts };
}
const loose = ({ code, trace, parts }: { code: string; trace: Trace; parts: unknown }, { at, entry }: Pick<Project, 'at' | 'entry'>, own: string[]): Project['loose'] =>
  neverAsked(code, parts, own).map(({ line, column, perhaps = false, says, fix }) => ({ perhaps, file: join(at, entry), ...origin({ at, trace }, `site:0:${line}:${column}`), says, fix }));
/** Asks the room for something that is drawn. A project of any size may take its time: nobody waits for it but whoever typed the command. */
async function drawn<T>(p: Drawable & { code: string }, work: string, more: object = {}, seconds = LONGEST): Promise<T> {
  const { at, entry, trace, schema, links, targets, fixtures, kept, places, sometimes, held } = p;
  try { return (await ask<T>(work, [p.code], { ...more, p: { at, entry, trace, schema, links, targets, fixtures, kept, places, sometimes, held } satisfies Drawable }, seconds)).value; } catch (error) {
    if (!(error instanceof NoAnswer) && !(error instanceof Stopped)) throw error;
    throw new Broken([error instanceof NoAnswer ? { file: join(at, entry), says: `The pages couldn’t all be drawn: ${error.message}.`, fix: ENDLESS } : thrown(p, 'The template stopped while its pages were drawn', error)]);
  }
}
/** Every page of the fixtures and of what the project starts with, as visitors would get it. */
export const publicPages = (p: Project, seconds?: number) => drawn<{ path: string; label: string; html: string }[]>(p, 'public', {}, seconds);
/** `pagesAs` in checking.ts. */
export const pagesAs = (p: Project, as: View, seconds?: number) => drawn<ReturnType<typeof viewing>>(p, 'view', { as }, seconds);
/** Whether the project says of this line, on it or on the one above, that it is on purpose. A line that stops an import can’t be excused like that. */
const meant = (p: Project, { file, line }: Problem): boolean => {
  const [, text] = Object.entries(p.trace.sources).find(([s]) => join(p.at, s) === file) ?? []; if (text === undefined || line === undefined) return false;
  const lines = text.split('\n'), says = (n: number, before: string) => new RegExp(`${before}(?:\\/\\/|\\/\\*|<!--)\\s*on purpose\\b`, 'i').test(lines[n] ?? '');
  return says(line - 1, '') || says(line - 2, '^\\s*(?:\\$?\\{)?');
};
/** `worthALook` in worth.ts. It goes further than the check, into pages that nobody asked for. Whatever happens there, a site that is sound is sound. */
export const worthALook = (p: Project): Promise<Problem[]> => drawn<Problem[]>(p, 'worth', { manifest: readFileSync(join(resolve(p.at), 'wiblet.json'), 'utf8') }).then(all => [...all, ...p.loose.filter(l => l.perhaps).map(({ perhaps: _, ...l }) => l)].filter(q => !meant(p, q))).catch(error => { if (error instanceof Broken) return []; throw error; });
/** `check` in checking.ts. */
export async function check(p: Project, real = false, seconds?: number): Promise<ReturnType<typeof checking>> {
  const { problems, ...more } = await drawn<ReturnType<typeof checking>>(p, 'check', { real }, seconds);
  const entry = p.schema.none && more.pages.find(path => path.split('/').includes(Object.keys(NONE.fixtures)[0]!));
  if (entry) problems.push({ file: join(p.at, p.entry), says: `There is a page for each entry, under ${entry.slice(0, entry.lastIndexOf('/')) || '/'}, and wiblet.json says nothing of what an entry is.`, fix: inReact(p.entry) ? "say which collection they are of: entryPages('/events', EventPage, { of: collection('event') }). Or write its fields under \"schema\" in wiblet.json." : 'write what one is called and its fields under "schema" in wiblet.json.' });
  return { problems: real ? problems : [...problems, ...p.loose.filter(l => !l.perhaps && !problems.some(q => q.says === l.says)).map(({ perhaps: _, ...l }) => l)], ...more };
}
/** `seen` in checking.ts, for any template that was bundled once. */
export const seen = async (code: string, given: Parameters<typeof seeing>[1]) => (await ask<Seen[]>('seen', [code], given, LONGEST)).value;
/** Loads it and refuses anything `check` finds. */
export async function sound(at: string, seconds?: number): Promise<Project & { pages: string[] }> {
  try {
    const project = await load(at), { problems, pages } = await check(project, false, seconds);
    if (problems.length) throw new Broken(problems);
    return { ...project, pages };
  } catch (error) { const other = error instanceof Broken && madeFor(at); throw other ? new Broken((error as Broken).problems, other) : error; }
}

const RECORD = 'wiblet-build.json';
/** Writes the fixtures’ pages to a new folder, or over an earlier build. It is only for looking at: nothing can publish it. */
export async function build(at: string, out: string): Promise<{ out: string; digest: string; files: string[] }> {
  const p = await sound(at), to = resolve(out);
  if (existsSync(to) && readdirSync(to).length && !existsSync(join(to, RECORD))) throw new Stop(`${out} has something else in it. Name a new folder. Nothing was changed.`);
  const notice = '<p role="note" style="margin:0;padding:8px 5vw;background:#1c1b17;color:#fff;font:15px/1.5 system-ui,sans-serif">Fixture build. This is invented content, not a release, and can’t be published.</p>';
  const files = Object.fromEntries((await publicPages(p)).map(({ path, html }) => [path === '/' ? 'index.html' : `${path.slice(1)}/index.html`,
    html.replace('</head>', '<meta name="robots" content="noindex"></head>').replace(/<body[^>]*>/, body => body + notice)] as const).sort(([a], [b]) => a < b ? -1 : 1));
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
