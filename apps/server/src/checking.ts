import { createHash } from 'node:crypto';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { join } from 'node:path';
import type { Field, Json, ReadyField, RecordSchema, SiteParts } from '../../admin/src/contracts.ts';
import { withEntries, type HeldEntries } from '../../admin/src/entry-pages.ts';
import { MENU, PAGE, wholeSite, type KeptPage, type Site, type SitePage } from '../../admin/src/site.ts';
import { asFiles, embedded, type OwnFile } from './embedded.ts';
import { withoutFilms } from '../../../internal/publishing/players.ts';
import { emptied, partFields, SAMPLE_NAME, sampleChoice, sampleEntries, sampleOf, tried } from './parts.ts';
import { inReact, OWN } from './react/name.ts';
import { marked, sharing, withFilm } from './releases/drawing.ts';
import { NOT_FOUND } from './releases/template.ts';
import { isWords, plain, SAMPLE_DOCUMENT, type Records } from './shapes.ts';

// Everything that loads a project’s template or draws with it. It runs in the room (room/inside.ts), so it can read no file: what it needs of
// the project comes along. `project.ts` asks for it.

/** Something wrong in a project, and what to do about it. */
export interface Problem { file: string; line?: number | undefined; column?: number | undefined; source?: string | undefined; says: string; fix: string }
/** A place in the project’s own files. */
export interface Place { file: string; line?: number | undefined; column?: number | undefined; source?: string | undefined }

export interface Look { (fieldId: string, value: string): { label: string; src?: string; about?: string } | string; film?(value: Json): string }
/** What a project's template module exports. projects/gallery/template/contract.ts is the site's own copy. */
export interface Template {
  pages(records: Records, site?: Site): { path: string; label: string }[];
  /** `site` and `page` are there for a project with `parts`. */
  render(request: { path: string; records: Records; purpose: 'preview' | 'public'; look: Look; site?: Site; page?: KeptPage | null }): { html: string; occurrences: { id: string; fieldIds: string[]; entry?: string }[] };
  /** What people edit of the site itself, for a project that says so in its code. The same as "parts" in wiblet.json. */
  parts?: unknown;
}
/** The bundled code’s way back to the files it came from, and those files. */
export interface Trace { map: SourceMapPayload; sources: { [file: string]: string } }
/** What of a project is needed to draw it and to say what is wrong. All of it can be written down. */
export interface Drawable {
  /** As it was named on the command line, for messages. */
  at: string;
  /** The template’s own file, from the project’s folder. */
  entry: string;
  trace: Trace;
  /** As the Workbench takes it. What a field may choose comes from the server, so its options are empty here. */
  schema: RecordSchema;
  /** Which fields name something kept beside the content, and what kind. */
  links: { field: string; kind: string }[];
  targets: { field?: string; kind: string; id: string; label: string; src?: string; about?: string }[];
  fixtures: Records;
  /** The site’s own pages, menus and settings, by entry. In a project, what it starts them with. */
  kept: Records;
  /** Where an ID of the parts is written, if that is in the template’s code. */
  places: { [id: string]: Place };
  /** “template field” for each field that a template draws under a condition of its own, as its code says. */
  sometimes: string[];
  /** What is in the collections that its code draws, on a site that is here. A project by itself is tried with invented ones. */
  held?: HeldEntries | undefined;
}
export type Loaded = Drawable & { template: Template };
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

type Line = { file: string; line: number; column: number; source: string | undefined };
const maps = new WeakMap<Trace, SourceMap>();
/** The project's own lines that a trace leads through, the innermost first. */
export function* origins({ at, trace }: Pick<Drawable, 'at' | 'trace'>, stack: string): Generator<Line, undefined> {
  const map = maps.get(trace) ?? new SourceMap(trace.map); maps.set(trace, map);
  // What the room calls the code.
  for (const [, line, column] of stack.matchAll(/\bsite:\d+:(\d+):(\d+)/g)) {
    const from = map.findOrigin(Number(line), Number(column));
    // Wiblet’s own files are in a project that is written in React. A message is about the project’s.
    if (!('fileName' in from) || from.fileName.startsWith(`${OWN}:`) || !Object.hasOwn(trace.sources, from.fileName)) continue;
    yield { file: join(at, from.fileName), line: from.lineNumber, column: from.columnNumber, source: trace.sources[from.fileName]?.split('\n')[from.lineNumber - 1] };
  }
}
/** The first of them, or nothing. */
export const origin = (p: Pick<Drawable, 'at' | 'trace'>, stack: string): Line | undefined => origins(p, stack).next().value;
/** What was thrown, and the project's own line it came from if its trace says. An error can bring its own `fix`, and as its `cause` another line that it is about. */
export function thrown({ at, entry, trace }: Pick<Drawable, 'at' | 'entry' | 'trace'>, what: string, error: unknown): Problem {
  const { message = String(error), stack = '', fix: own, cause } = Object(error) as Error & { fix?: unknown }, from = origin({ at, trace }, stack);
  if (typeof own === 'string') { const other = cause instanceof Error ? origin({ at, trace }, cause.stack ?? '') : undefined; return { ...(from ?? { file: join(at, entry) }), says: `${message.replace(/\.$/, '')}.${other ? ` The other is at ${other.file}:${other.line}.` : ''}`, fix: own }; }
  const says = `${what}: ${message}.`;
  const strange = /^(\S+) is not defined$/.exec(message)?.[1], away = /^(process|Buffer|require|module|__dirname|fetch|WebSocket|window|document|navigator|localStorage|sessionStorage)$/;
  return from ? { ...from, says, fix: strange && away.test(strange) ? 'take it out. A page is drawn away from any browser, network and computer, from what it is given.' : strange ? `write ${strange} above this, or import it. Nothing here has that name.` : 'correct this line. A field can be missing, null or empty while someone is still writing.' } : { file: join(at, entry), says, fix: 'look for what throws this in the template.' };
}

/** Where the project’s own code has this address first, for a message about it. */
export const placeIn = ({ at, trace }: Pick<Drawable, 'at' | 'trace'>, address: string): Place | undefined => {
  const said = new RegExp(`["'\`]${address.replace(/[^\w/]/g, '\\$&')}(?=["'\`?#])`);
  for (const [s, text] of Object.entries(trace.sources)) { const lines = text.split('\n'), n = lines.findIndex(l => said.test(l)); if (n >= 0) return { file: join(at, s), line: n + 1, source: lines[n]! }; }
  return undefined;
};

/** Fields that a component asks for, and that no page drawn so far did anything with. For after all of them are drawn. */
export const unusedIn = (p: Loaded): Problem[] => ((Object(p.template.parts) as { unused?: { says: string; fix: string; stack?: string }[] }).unused ?? []).map(({ says, fix, stack }) => ({ file: join(p.at, p.entry), ...origin(p, stack ?? ''), says, fix }));

export function distance(a: string, b: string): number {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, _, j) => [...next, j ? Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1])) : i], []);
  return row[b.length]!;
}
/** What a record holds in a field its site has only once an owner adds it. A choice holds an ID, as a real one would. */
const sampled = (r: ReadyField) => r.type === 'choice' ? `sample-${r.id}` : r.sample;
const PICTURE = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><path fill="#999" d="M0 0h3v2H0z"/></svg>').toString('base64')}`;
/** A sample document has this address only while the project is tried. */
const samplePaper = { label: 'Sample document', src: `/files/${SAMPLE_DOCUMENT}/document.pdf`, about: 'PDF, 240 kB' };
function target(links: Drawable['links'], targets: Drawable['targets'], field: string, value: string) {
  const kind = links.find(l => l.field === field)?.kind, t = targets.find(t => t.kind === kind && t.id === value && (!t.field || t.field === field));
  if (kind === '_file' && value === SAMPLE_DOCUMENT) return { ...samplePaper };
  return t && { label: t.label, ...(t.src ? { src: t.src } : {}), ...(t.about ? { about: t.about } : {}) };
}
/** `held` is there when real entries are tried, and then `links` and `targets` have what theirs lead to. */
const looksAt = ({ schema, links, targets, held }: Drawable): Look => withFilm((field: string, value: string) => {
  const ready = schema.ready?.find(r => r.id === field && r.type === 'choice');
  if (ready) return value === sampled(ready) ? { label: ready.sample } : `This ${ready.label.toLowerCase()} isn’t available to you`;
  const document = [...schema.fields, ...partFields(schema.parts), ...schema.parts?.collections?.flatMap(c => c.fields) ?? []].find(f => f.id === field && f.type === 'document');
  if (document) return value === SAMPLE_DOCUMENT ? { ...samplePaper } : target(links, targets, field, value) ?? 'This document isn’t available to you';
  const linked = held ? undefined : schema.parts?.collections?.flatMap(c => c.fields).find(f => f.id === field);
  if (linked?.type === 'image') return value === `sample-${field}` ? { label: `Sample ${linked.label.toLowerCase()}`, src: PICTURE } : 'This picture isn’t available to you';
  if (linked) return value === sampleChoice(schema.parts, linked) ? { label: linked.sample ?? `Sample ${linked.label.toLowerCase()}` } : `This ${linked.label.toLowerCase()} isn’t available to you`;
  return target(links, targets, field, value) ?? `This ${[...schema.fields, ...partFields(schema.parts)].find(f => f.id === field)?.label.toLowerCase() ?? field} isn’t available to you`;
});
/** What a template gave as its pages, or one that nobody could take for a page, which `check` then names. */
const listed = (given: { path: string; label: string }[]) => Array.isArray(given) && given.every(g => plain(g) && typeof g.path === 'string') ? given : [{ path: '', label: '' }];
/** The pages of these records and kept entries, and what a template gets beside the records to draw each. Nothing, for a project without `parts`. */
interface Whole { pages: SitePage[]; at(path: string): { site?: Site; page?: KeptPage | null }; /** The template that draws them. It isn’t the project’s own where that asks for collections. */ template: Template }
export function wholeOf(template: Template, parts: SiteParts | null | undefined, records: Records, kept: Records, held: HeldEntries = {}): Whole {
  if (!parts) return { pages: template.pages(records), at: () => ({}), template };
  const own = { ...template, pages: (r: Records, site: Site) => listed(template.pages(r, site)) } as Template, all = parts.collections ? withEntries(own as never, parts.collections, held) as unknown as Template : own;
  return { ...wholeSite(all as Parameters<typeof wholeSite>[0], parts.pages?.templates ?? [], records as Parameters<typeof wholeSite>[2], kept as Parameters<typeof wholeSite>[3]), template: all };
}
export const draw = (p: Loaded, whole: Whole, path: string, records: Records, purpose: 'preview' | 'public') => whole.template.render({ path, records, purpose, look: looksAt(p), ...whole.at(path) });
/** Every page of the fixtures and of what the project starts with, as visitors would get it. */
export const publicPages = (p: Loaded) => { const whole = wholeOf(p.template, p.schema.parts, p.fixtures, p.kept, sampleEntries(p.schema.parts)); return whole.pages.map(({ path, label }) => ({ path, label, html: draw(p, whole, path, p.fixtures, 'public').html })); };

/** Who a developer looks at the pages as. `empty` is what an editor has before anything is written. */
export type View = 'visitors' | 'editor' | 'empty';
/** The same pages for each of them, and what stands in for a page that isn’t there: the project’s own, or nothing if it has none or it stops.
 * The check draws one entry with nothing in it. Here all of them have nothing, and a page that stops says so. */
export function pagesAs(p: Loaded, as: View): { pages: { path: string; html?: string; stopped?: string }[]; lost?: string } {
  const nothing = Object.fromEntries(Object.entries(p.fixtures).map(([id, body]) => [id, Object.fromEntries(Object.keys(body).map(f => [f, null]))]));
  const records = as === 'empty' ? nothing : p.fixtures, purpose = as === 'visitors' ? 'public' : 'preview', stopped = (error: unknown) => String(Object(error).message ?? error);
  const all = sampleEntries(p.schema.parts), held = as !== 'empty' ? all : Object.fromEntries(Object.entries(all).map(([id, c]) => [id, { ...c, entries: Object.fromEntries(Object.entries(c.entries).map(([id, body]) => [id, Object.fromEntries(Object.keys(body).map(f => [f, null]))])) }]));
  let whole: Whole;
  try { whole = wholeOf(p.template, p.schema.parts, records, as === 'empty' ? emptied(p.kept) : p.kept, held); }
  catch (error) { if (as === 'visitors') throw error; return { pages: pagesAs(p, 'visitors').pages.map(({ path }) => ({ path, stopped: stopped(error) })) }; }
  const pages: { path: string; html?: string; stopped?: string }[] = whole.pages.map(({ path }) => { try { return { path, html: draw(p, whole, path, records, purpose).html }; } catch (error) { return { path, stopped: stopped(error) }; } });
  // The address of such an entry is made from its words, and has to lead to it without them too.
  if (as === 'empty' && p.schema.parts?.collections) for (const { path, entry } of wholeOf(p.template, p.schema.parts, p.fixtures, p.kept, all).pages) { const same = pages[whole.pages.findIndex(g => g.entry === entry)]; if (same && entry !== undefined && !pages.some(g => g.path === path)) pages.push({ ...same, path }); }
  try { const { html } = draw(p, whole, '/not-found', records, purpose); if (typeof html === 'string' && /<body[\s>]/.test(html)) return { pages, lost: html }; } catch { /* It has none. */ }
  return { pages };
}

/** The template, told of what it reads of a collection that the code never asks for. That would be empty for ever, and nothing else would say so. */
function watched({ template, schema: { parts } }: Loaded): Template {
  const collections = parts?.collections, left = (Object(template.parts) as { leftOut?: { says: string; fix: string; stack?: string | undefined }[] }).leftOut;
  if (!collections || !left) return template;
  /** These, and behind them something that hears of any other key. They can still be copied, as a Proxy itself couldn’t. */
  const heard = <T extends object>(own: T, says: (key: string) => { says: string; fix: string } | undefined): T => {
    function get(_: object, key: string | symbol): unknown {
      const said = typeof key === 'string' && !(key in {}) && key !== 'toJSON' && key !== 'then' ? says(key) : undefined;
      if (said) { const at = new Error(); Error.captureStackTrace(at, get); left!.push({ ...said, stack: at.stack }); }
      return Reflect.get(Object.prototype, key);
    }
    return Object.assign(Object.create(new Proxy({}, { get })) as T, own);
  };
  type Values = { [fieldId: string]: Json };
  type Asked = { collections?: { [id: string]: { entries: { values: Values }[] } } };
  const values = (own: Values, id: string) => { const c = collections.find(c => c.id === id)!; return heard(own, key => c.fields.some(f => f.id === key) ? undefined
    : key === SAMPLE_NAME ? { says: `The code looks for the name of one of ${c.plural} among its values.`, fix: 'use title: every entry has one.' }
    : { says: `The code reads ${key} of ${c.plural}, and never asks for it.`, fix: `print it where the page shows it, or ask for it by itself, as the kind it has in the admin: declare(…, ….text('${key}')).` }); };
  const site = <S>(given: S): S => { const { collections: all } = Object(given) as Asked; return !all ? given : { ...given, collections: heard(Object.fromEntries(Object.entries(all).map(([id, c]) => [id, { ...c, entries: c.entries.map(e => ({ ...e, values: values(e.values, id) })) }])),
    key => ({ says: `The code reads the collection ${key}, and never asks for it.`, fix: `write collection('${key}') where the pages are, and print something of it.` })) }; };
  return { ...template, pages: (records, given) => template.pages(records, site(given)), render: request => {
    const { entry } = request as unknown as { entry?: { collection: string; values: Values } | null };
    return template.render({ ...request, ...(request.site ? { site: site(request.site) } : {}), ...(entry ? { entry: { ...entry, values: values(entry.values, entry.collection) } } : {}) });
  } };
}
/** Draws every page every way the Workbench and visitors would, on a site as it is imported and on one that has the fields the design is ready for. Gives what is wrong, or nothing.
 * `real` is for what people keep on a site. They can move a page that the template links to, which is no fault of the template. */
export function check(given_: Loaded, real = false): { problems: Problem[]; pages: string[]; /** Two real entries with one address, which is for whoever publishes them. */ shared?: string[] } {
  const p = real ? given_ : { ...given_, template: watched(given_) };
  const problems: Problem[] = [], shared: string[] = [], faults = new Set<string>(), file = join(p.at, p.entry);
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
  const { parts } = p.schema, sample = (f: Field) => sampleOf(f, p.links.find(l => l.field === f.id)?.kind, p.targets), starts = tried(parts, p.kept, sample), NONE: Whole = { pages: [], at: () => ({}), template: p.template };
  const siteOf = (records: Records, kept: Records, fewest = 1, held: HeldEntries = p.held ?? sampleEntries(parts)): Whole => {
    const whole = attempt('The list of pages could not be made', () => wholeOf(p.template, p.schema.parts, records, kept, held)), list = whole?.pages;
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
    if (!plain(made) || typeof made.html !== 'string' || !Array.isArray(made.occurrences) || !/^<!doctype html>/i.test(made.html) || !/<\/head>/.test(made.html) || !/<body[\s>]/.test(made.html)) { wrong(path, 'isn’t a whole page.', inReact(p.entry) ? 'have the layout draw <html>, with a <head> and a <body> in it.' : 'return { html, occurrences } from render(), with html from <!doctype html> to </html>.'); return; }
    if (/<(script|iframe|object|embed|base)[\s>]/i.test(withoutFilms(made.html))) wrong(path, 'has a script, a frame or a <base>.', 'remove it. The preview drops these, so an editor would see another page than visitors. A film from YouTube or Vimeo goes in a field of the type video.');
    if (purpose === 'public' && marked(made.html)) wrong(path, 'has editing marks in what visitors get.', 'add data-wb- marks only when purpose is "preview".');
    return made;
  };
  /** Fields of collections made in the admin, and those that name the entries the pages are tried with. */
  const drawnFields = [...(parts?.collections ?? []).flatMap(c => c.fields.map(f => f.id)), ...Object.values(p.held ?? sampleEntries(parts)).map(h => h.name)];
  /** What the pages went on without, where the project keeps a list of it: see 01c. */
  const linked = new Set<string>(); // One line for each collection whose addresses the code writes itself.
  const entryIn = (path: string) => parts?.collections?.find(c => c.path !== undefined && path.startsWith(`${c.path === '/' ? '' : c.path}/`));
  const left: { says: string; fix: string; stack?: string }[] = (Object(p.template.parts) as { leftOut?: [] }).leftOut ?? [];
  /** Every page of a site whose owner has added these. Gives the digest of each as visitors get it. */
  const drawAll = (more: ReadyField[]): Map<string, string> => {
    on = more.length ? ` on a site with ${more.map(r => r.id).join(' and ')}` : '';
    const records = given(more), fields = new Set([...own, ...more.map(r => r.id), ...(parts ? [...Object.values(PAGE), ...Object.values(MENU), ...partFields(parts).map(f => f.id), ...drawnFields] : [])]), out = new Map<string, string>();
    const site = siteOf(records, starts), pages = site.pages.map(g => g.path), held = new Set(Object.values(p.held ?? {}).flatMap(h => Object.keys(h.entries))), apart = new Set(real ? site.pages.filter(g => held.has(g.entry ?? '')).map(g => g.path) : []);
    const twice = pages.find((path, i) => !apart.has(path) && pages.indexOf(path) !== i), known = new Set(pages);
    // Where a menu goes is for whoever writes it to say, and no fault of the template.
    const said = new Set(Object.values(starts).flatMap(b => Array.isArray(b[MENU.items]) ? (b[MENU.items] as { href?: string }[]).map(i => i.href?.replace(/[?#].*/s, '')) : []));
    if (real) for (const s of parts?.pages?.start ?? []) known.add(s.path);
    // Someone can move a page that is kept here. Two that the template lists are its own doing, whoever asks.
    // An entry isn’t out before someone publishes it, and a copy with both is refused then.
    for (const path of new Set(pages.filter((x, i) => apart.has(x) && pages.indexOf(x) !== i))) shared.push(sharing(site.pages, path));
    if (real && twice !== undefined && site.pages.some(g => g.path === twice && g.entry !== undefined)) problems.push({ file, says: sharing(site.pages, twice), fix: 'have someone move one of them, under Pages. It is nothing in the project’s code.' });
    else if (twice !== undefined) problems.push({ file, says: `Two pages have the same address${on}${parts ? `, ${twice}` : ''}.`, fix: site.pages.some(g => g.path === twice && g.entry !== undefined) ? 'take that page out of pages(). Wiblet lists the pages that people edit itself.' : 'give each record and page its own path in pages().' });
    // The same pages with nothing left empty, to compare what an editor and a visitor get.
    const whole = Object.fromEntries(Object.entries(records).filter(([, body]) => Object.values(body).every(v => v !== null && v !== ''))), kept = Object.fromEntries(Object.entries(p.held ?? {}).map(([id, h]) => [id, { ...h, entries: Object.fromEntries(Object.entries(h.entries).filter(([, body]) => [h.name, ...parts?.collections?.find(c => c.id === id)?.fields.map(f => f.id) ?? []].every(f => (body[f] ?? '') !== ''))) }]));
    const filled = siteOf(whole, tried(parts, p.kept, sample, true), 0, p.held ? kept : sampleEntries(parts, 'full'));
    const tell = () => { if (!real) for (const { says, fix, stack } of left) if (!problems.some(q => q.says === says)) problems.push({ file, ...origin(p, stack ?? ''), says, fix }); left.length = 0; };
    tell(); // What pages() read.
    for (const path of new Set(pages)) {
      left.length = 0;
      const seen = one(path, records, site, 'preview', on), visitors = one(path, records, site, 'public', on);
      // With what the project came with, it is the project’s own mistake. What people wrote is left out without a word.
      tell();
      out.set(path, sha256(visitors?.html ?? '')); // Whole pages would fill the memory of a small computer: a font is in each.
      if (visitors) alone(path, visitors.html);
      if (!seen || !visitors) continue;
      const ids = seen.occurrences.map(o => o.id), marked = [...seen.html.matchAll(/ data-wb-occurrence="([^"]*)"/g)].map(m => m[1]!);
      if (new Set(ids).size !== ids.length || !ids.every(id => /^[\w:.-]+$/.test(id))) wrong(path, 'has an occurrence ID that is used twice or isn’t plain.', 'build each from its place on the page and the record, such as cover:paper-weather.');
      if (marked.length !== ids.length || !ids.every(id => marked.includes(id))) wrong(path, 'marks other parts than it lists.', 'give every marked part an entry in occurrences, and the other way round.');
      const nowhere = seen.occurrences.flatMap(o => Array.isArray(o.fieldIds) && o.fieldIds.length ? o.fieldIds.filter(f => !fields.has(f)) : ['']);
      if (nowhere.length) wrong(path, 'has a part that leads to no field in the schema.', ready.some(r => nowhere.includes(r.id)) ? 'mark a field from "ready" only when the record has it. Most sites won’t.' : 'list field IDs from wiblet.json in fieldIds.');
      const strange = seen.occurrences.map(o => o.entry).find(e => e !== undefined && !Object.hasOwn(records, String(e)) && !Object.hasOwn(starts, String(e)) && !Object.values(p.held ?? sampleEntries(parts)).some(h => Object.hasOwn(h.entries, String(e))));
      if (strange !== undefined) wrong(path, `has a part of ${String(strange)}, which isn’t an entry here.`, 'give the ID of a record, or of the page, menu, details or design as it came to the template: page.id, menu_ and the menu’s ID, site_details or site_design. Or leave "entry" out.');
      if (ids.some(id => visitors.html.includes(id))) wrong(path, 'tells visitors the ID of an editable part.', 'use occurrence IDs only when purpose is "preview".');
      for (const [, to] of visitors.html.matchAll(/<a\b[^>]*? href="(\/[^"#?]*)/g)) {
        const c = known.has(to!) || said.has(to!) || to === samplePaper.src || p.targets.some(t => t.kind === '_file' && t.src === to) ? null : entryIn(to!), react = inReact(p.entry);
        if (c === null || c && linked.has(c.id)) continue;
        if (c) linked.add(c.id);
        const at = placeIn(p, to!);
        wrong(path, `links to ${to}, which isn’t a page.${at ? ` It is written at ${at.file}:${at.line}.` : ''}`, c ? `write it with ${react ? 'the path of an entry from useEntries(…)' : '\${address} in each(…)'}. The address of one of ${c.plural} is made from what people write.` : react ? 'correct the link, or add the page to the pages of site({ … }).' : `correct the link, or add the page to pages()${p.template.parts === undefined ? '' : ', or to declare() if people edit it'}.`);
      }
      // The same page for both, but for the marks. Records with gaps are left out: an editor may be told what is missing.
      const [mine, theirs] = (['preview', 'public'] as const).map(purpose => one(path, whole, filled, purpose, on));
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
    const records = { [id!]: body }, site = siteOf(records, emptied(starts, !Object.keys(body).length), 1, sampleEntries(parts, Object.keys(body).length ? 'empty' : 'hidden'));
    for (const { path } of site.pages) one(path, records, site, 'preview', when);
  }
  // Someone may see none of the site's own pages, menus and settings, and a new site has published none.
  const nothing = parts && siteOf(p.fixtures, {}, starts && parts.pages?.start.length ? 0 : 1, {}); // Its only pages can be those.
  for (const { path } of nothing?.pages ?? []) for (const purpose of ['preview', 'public'] as const) one(path, p.fixtures, nothing!, purpose, ' without the site’s own menus and settings');
  for (const kept of parts ? [starts, {}] : [{}]) {
    const site = siteOf({}, kept, 0, {});
    for (const { path } of site.pages) alone(path, one(path, {}, site, 'public', ' with nothing to show')?.html ?? '');
  }
  // What visitors get in place of something missing may be a picture itself, on the entry's page or in a list. A page that can't be drawn like this isn't published like this.
  const without = own.map((f): [Records, Records] => [Object.fromEntries(Object.entries(p.fixtures).map(([id, body]) => [id, { ...body, [f]: null }])), starts]);
  for (const [records, kept] of [[{ [id!]: blank(own) }, emptied(starts)], ...without] as [Records, Records][]) { const site = siteOf(records, kept, 1, sampleEntries(parts, 'empty')); for (const { path } of site.pages) try { alone(path, String(draw(p, site, path, records, 'public').html)); } catch { /* An editor's was drawn above. */ } }
  // A release asks for this too, and does without if it stops.
  try { alone('/not-found', String(draw(p, wholeOf(p.template, p.schema.parts, p.fixtures, p.kept), '/not-found', p.fixtures, 'public').html)); } catch { /* A plain page takes its place. */ }
  // A field that a template lists and never draws would be asked for, and would show nowhere.
  if (parts && !problems.length && !pageProblems.size) {
    const all = tried(parts, {}, sample, true), html = (id: string, change: Records[string]) => { const path = all[id]![PAGE.path] as string; return attempt(`${path} could not be drawn with one field changed`, () => draw(p, wholeOf(p.template, p.schema.parts, p.fixtures, { ...all, [id]: { ...all[id], ...change } }), path, p.fixtures, 'public').html); };
    for (const t of parts.pages?.templates ?? []) for (const id of t.fields) if (!p.sometimes.includes(`${t.id} ${id}`)) {
      // The first option can well be what the page is without one, so one of them has to make a difference.
      const page = `page-from-${t.id}`, f = parts.pages!.fields.find(f => f.id === id)!, values = f.type === 'option' ? f.of.map(o => o.value) : [all[page]![id]], empty = html(page, { [id]: null });
      if (values.some(v => v !== null) && values.every(v => html(page, { [id]: v }) === empty)) problems.push(p.places[id] ? { ...p.places[id], says: `The template ${t.id} has ${id}, and its page is the same without it.`, fix: 'print what is in it, or take it out.' } : { file, says: `The template ${t.id} doesn’t show ${id}, which wiblet.json says it does.`, fix: 'draw it from page.values, or take it out of the template’s "fields".' });
    }
  }
  // The same for a field of a collection: it would go out with every release, and nobody would see it.
  if (parts?.collections && !real && !problems.length && !pageProblems.size) {
    const given = sampleEntries(parts, 'full'), looked = (held: HeldEntries) => { const whole = wholeOf(p.template, parts, p.fixtures, starts, held); return whole.pages.map(({ path }) => { try { return sha256(String(draw(p, whole, path, p.fixtures, 'public').html)); } catch { return path; } }).join(); };
    const plainly = looked(given);
    const same = new Set<string>();
    // An entry at the same address, with another name and nothing else in it. Its page can’t be the same, unless nothing draws it.
    for (const c of parts.collections) if (c.path !== undefined) {
      const [id, body] = Object.entries(given[c.id]!.entries)[0]!, more = (v: Json | undefined) => typeof v === 'string' ? `${v}!` : null, other = Object.fromEntries(Object.entries(body).map(([f, v]) => [f, f === given[c.id]!.name || f === c.address ? more(v) : null]));
      const html = (body: HeldEntries[string]['entries'][string]) => { const whole = wholeOf(p.template, parts, p.fixtures, starts, { ...given, [c.id]: { ...given[c.id]!, entries: { [id]: body } } }), page = whole.pages.find(g => g.entry === id); return page && attempt(`${page.path} could not be drawn`, () => draw(p, whole, page.path, p.fixtures, 'public').html.replace(/^.*?<\/head>/s, '')); };
      const drawn = html(body);
      if (drawn !== undefined && drawn === html(other) && same.add(c.id)) problems.push({ ...(p.places[c.id] ?? { file }), says: `The page of each of ${c.plural} is the same, whatever is in it.`, fix: inReact(p.entry) ? 'print something of it in the component of its page, such as {entry.title}.' : 'print the entry where render() draws a page: else if (request.entry) main = show(request.entry).' });
    }
    for (const c of parts.collections) for (const f of c.fields) if (!same.has(c.id) && f.id !== c.address && looked({ ...given, [c.id]: { ...given[c.id]!, entries: Object.fromEntries(Object.entries(given[c.id]!.entries).map(([id, body]) => [id, { ...body, [f.id]: null }])) } }) === plainly && !p.sometimes.includes(`${c.id} ${f.id}`))
      problems.push({ ...(p.places[`${c.id} ${f.id}`] ?? { file }), says: `No page shows ${f.id} of ${c.id}, though the code asks for it.`, fix: `print what is in it, or take it out. If it only shows for some words, give those as the example, after the ID.` });
  }
  for (const [says, { paths, fix, on }] of pageProblems) problems.push({ file, says: `${[...paths][0]} ${says}${on && ` That is${on}.`}${paths.size > 1 ? ` The same is wrong on ${paths.size - 1} more.` : ''}`, fix });
  return { problems, pages, ...(shared.length ? { shared: [...new Set(shared)] } : {}) };
}
/** What is kept of a page to compare it. Whole ones would fill the memory of a small computer, with a font in each, and a piece cut out of a page keeps all of it. */
export interface Seen { path: string; digest: string; to: string[] }
/** Where the page for an address that isn’t there is in that list. No page has this address. */
export const LOST = '';
/** Every page of a site, as visitors would get it, and at the end its page for an address that isn’t there. `links` and `targets` are what is there to choose from. */
export function seen(template: Template, { parts, records, kept, links, targets, held }: Pick<Drawable, 'kept' | 'links' | 'targets' | 'held'> & { parts: SiteParts | null | undefined; records: Records }): Seen[] {
  const look = withFilm((field, value) => target(links, targets, field, value) ?? value);
  const whole = wholeOf(template, parts, records, kept, held);
  const render = (path: string) => whole.template.render({ path, records: structuredClone(records), purpose: 'public', look, ...whole.at(path) }).html;
  const one = (path: string): Seen => {
    const html = render(path);
    return { path, digest: sha256(html), to: [...new Set([...html.matchAll(/<a\b[^>]*? href="(\/[^"#?]*)/g)].map(m => Buffer.from(m[1]!).toString()))] };
  };
  // Compare what a release serves, even when two different fragments both give the same fallback.
  const lost = (): Seen => {
    let at = '/not-found';
    while (whole.pages.some(g => g.path === at)) at += '-';
    let page = NOT_FOUND;
    try { const html = render(at); if (/^<!doctype html>/i.test(html)) page = html; } catch { /* Keep the plain page. */ }
    return { path: LOST, digest: sha256(page), to: [] };
  };
  return [...whole.pages.map(({ path }) => one(path)), lost()];
}
