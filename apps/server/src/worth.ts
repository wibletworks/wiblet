import { join } from 'node:path';
import { a, lower } from '../../admin/connected/words.ts';
import type { Field, Json } from '../../admin/src/contracts.ts';
import { DESIGN, DETAILS, MENU, MENUS, PAGE, partOf, type Site } from '../../admin/src/site.ts';
import { distance, draw, origins, placeIn, unusedIn, wholeOf, type Drawable, type Loaded, type Problem } from './checking.ts';
import { refused, type Refused } from './embedded.ts';
import { partFields, sampleEntries, sampleOf, tried } from './parts.ts';
import { inReact } from './react/name.ts';
import type { Body, Records } from './shapes.ts';
import { finds } from '../../../internal/publishing/search.ts';

// What is allowed in a template and probably wrong: words that go missing without a sign. `check` lists it under “Worth a look”.
// It never stops an import or an update, so a site that works today goes on working. It draws, so it runs in the room (room/inside.ts).

type Whole = ReturnType<typeof wholeOf>;
type Drawn = { html: string; occurrences: { fieldIds?: string[] }[] };

/** An ID a template asked for, and the trace of each place that did. */
interface Asked { what: string; id: string; known: string[]; traces: Set<string> }
/** Everything has these, so asking for one says nothing. */
const everywhere = (key: string) => key in Object.prototype || ['then', 'toJSON', 'undefined', 'null', 'NaN'].includes(key);
/** Gives things that behave as they are, and notes who asks for an ID that isn’t `known`. With `also`, for one that is. */
export function noticer(also: (id: string) => boolean = () => false) {
  const asked = new Map<string, Asked>();
  const watch = <T extends object>(value: T, what: string, known: string[]): T => {
    // A template can put things of its own in what it is given, and those are there.
    const see = (at: object, key: string | symbol) => {
      if (typeof key !== 'string' || everywhere(key) || (known.includes(key) || Object.hasOwn(at, key)) && !also(key)) return;
      const one = asked.get(`${what} ${key}`) ?? { what, id: key, known, traces: new Set<string>() }, deep = Error.stackTraceLimit;
      asked.set(`${what} ${key}`, one);
      if (one.traces.size >= 20) return;
      Error.stackTraceLimit = 40;
      one.traces.add(new Error().stack ?? '');
      Error.stackTraceLimit = deep;
    };
    return new Proxy(value, {
      get: (at, key, self) => { see(at, key); return Reflect.get(at, key, self) as unknown; },
      set: (at, key, value) => Reflect.set(at, key, value),
      has: (at, key) => { see(at, key); return Reflect.has(at, key); },
      getOwnPropertyDescriptor: (at, key) => { see(at, key); return Reflect.getOwnPropertyDescriptor(at, key); },
    });
  };
  return { asked, watch };
}

type Place = Pick<Problem, 'file' | 'line' | 'column' | 'source'>;
/** Whether a line says this ID, and not only reads whatever it is given. */
const says = (id: string, { source = '' }: Place) => new RegExp(`['"\`]${id}['"\`]|\\.${id}(?![\\w-])|(?:^|[{,])\\s*${id}\\s*(?:[,}:=]|$)`).test(source);
/** The lines these traces lead to, in the project’s own files. A helper that reads any field is passed over for the line that names this one. */
export function placesOf(p: Pick<Drawable, 'at' | 'trace'>, id: string, traces: Iterable<string>): Place[] {
  const found = new Map<string, Place>();
  const called = id.replace(/[^\w]/g, '\\$&'), said = new RegExp(`['"\`]${called}['"\`]|\\.${called}(?![\\w-])`), names = new RegExp(`(?<![\\w-])${called}(?![\\w-])`);
  for (const trace of traces) {
    const way: Place[] = [...origins(p, trace)];
    // A helper can have a variable of the same name, so a line that says it as an ID comes first.
    const best = way.find(w => said.test(w.source ?? '')) ?? way.findLast(w => names.test(w.source ?? '')) ?? way[0];
    if (best) found.set(`${best.file}:${best.line}`, best);
  }
  return [...found.values()];
}

/** What visitors read and see of a page, without its code. */
const seen = (html: string) => html.replace(/^[\s\S]*?<body[^>]*>/i, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<img\b[^>]*?\bsrc="([^"]*)"[^>]*>/gi, ' $1 ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const listed = (all: string[]) => new Intl.ListFormat('en', { type: 'conjunction' }).format(all);
const quiet = <T>(run: () => T): T | undefined => { try { return run(); } catch { return undefined; } };

/** What people write beside a thing that they choose. */
const AROUND: { [type: string]: [key: string, called: string] | undefined } = { image: ['alt', 'the description of'], document: ['words', 'the words of'], video: ['title', 'the title of'] };
/** One thing that people write on this site: a field of an entry, of a page or of the details, a page’s title, or a menu. */
interface Written { id: string; called: string; entry: string | null; type: Field['type'] | 'menu'; value: Json }

const REFUSED: { [what in Refused['what']]: (name: string, path: string) => { says: string; fix: string } } = {
  picture: (name, path) => ({ says: `${path} has a picture from another site, ${name}, and visitors wouldn’t see it.`, fix: 'copy the file into the project, import it in your code, and use what the import gives as its address.' }),
  font: (name, path) => ({ says: `${path} has a font from another site, ${name}, and visitors would get another one.`, fix: 'copy the file into the project, import it in your code, and use what the import gives as its address.' }),
  'style sheet': (name, path) => ({ says: `${path} asks for a style sheet, ${name}, and a browser wouldn’t load it.`, fix: 'copy it into the project, import it as words, and print those in a <style>.' }),
  'film or sound': (name, path) => ({ says: `${path} has ${name}>, and nothing would play.`, fix: name === '<video'
    ? 'use a video field for a film on YouTube or Vimeo. For any other film, link to where it can be played.'
    : 'link to where the sound can be played.' }),
  form: (_, path) => ({ says: `${path} has a form, and sending it does nothing.`, fix: 'give an address to write to, such as a mailto: link. The only form a page can have is one that looks something up on a page of yours with data-wiblet-results.' }),
  script: (name, path) => ({ says: `${path} has ${name}, and nothing would happen.`, fix: 'take it out. Pages can’t have scripts yet. <details> opens and closes without one.' }),
};
/** `manifest` is the words of wiblet.json. */
export function worthALook(p: Loaded, { manifest }: { manifest: string }): Problem[] {
  const problems: Problem[] = [], react = inReact(p.entry), { parts, ready = [] } = p.schema, main = join(p.at, p.entry);
  const written = (id: string) => Object.hasOwn(p.places, id) ? p.places[id] : undefined;
  const sample = (f: Field) => sampleOf(f, p.links.find(l => l.field === f.id)?.kind, p.targets);
  const starts = tried(parts, p.kept, sample, true), first = Object.keys(p.fixtures)[0]!;
  const fieldOf = (id: string) => partFields(parts).find(f => f.id === id) as { of?: { value: string }[] } | undefined;
  /** Entries of the other collections that the code asks for. What it asks for there, `check` looks at itself. */
  const others = sampleEntries(parts, 'full');
  const siteOf = (records: Records, kept: Records, those = others) => quiet(() => wholeOf(p.template, parts, records, kept, those));
  /** The first of these places, and the others in words. */
  const at = (id: string, traces: Iterable<string>): { place: Place; also: string } => { const [place = { file: main }, ...more] = placesOf(p, id, traces); return { place, also: more.length ? ` It is also read at ${listed(more.slice(0, 5).map(m => `${m.file === place.file ? 'line ' : `${m.file}:`}${m.line}`))}.` : '' }; };

  /** The site with every way in watched. */
  const watched = (n: ReturnType<typeof noticer>, records: Records, kept: Records, titles = false) => {
    const own = [...p.schema.fields.map(f => f.id), ...ready.map(r => r.id)], bodies = Object.fromEntries(Object.entries(records).map(([id, body]) => [id, n.watch(body, 'record', own)]));
    const site = (s: Site): Site => ({ ...s, pages: Object.fromEntries(Object.entries(s.pages).map(([id, k]) => [id, page(k)])), menus: n.watch(s.menus, 'menu', (parts?.menus ?? []).map(m => m.id)), details: n.watch(s.details, 'details', (parts?.details?.fields ?? []).map(f => f.id)), design: n.watch(s.design, 'design', (parts?.design?.fields ?? []).map(f => f.id)) });
    const page = <K extends { values: object }>(k: K): K => { const values = n.watch(k.values, 'page', (parts?.pages?.fields ?? []).map(f => f.id)); return titles ? n.watch({ ...k, values }, 'title', Object.keys(k)) : { ...k, values }; };
    const whole = quiet(() => wholeOf({ ...p.template, pages: (r, s) => p.template.pages(r, s && site(s)) }, parts, bodies, kept, others));
    return whole && { records: bodies, whole: { ...whole, at: (path: string) => { const g = whole.at(path); return g.site ? { ...g, site: site(g.site), page: g.page ? page(g.page) : null } : g; } } as Whole };
  };

  // IDs that aren’t there. JavaScript gives undefined for one, and a template that manages without it says nothing.
  const strange = noticer(), NOWHERE = '/not-found', full = Object.fromEntries(Object.entries(p.fixtures).map(([id, body]) => [id, { ...body, ...Object.fromEntries(ready.map(r => [r.id, r.sample])) }]));
  for (const [records, kept] of [[full, starts], [p.fixtures, p.kept]] as const) {
    const given = watched(strange, records, kept);
    if (given) for (const path of [...given.whole.pages.map(g => g.path), NOWHERE]) for (const purpose of ['preview', 'public'] as const) quiet(() => draw(p, given.whole, path, given.records, purpose));
  }
  const NOT: { [what: string]: string } = { record: `is no field of ${a(p.schema.label)}`, page: 'is no field of this site’s pages', menu: 'is no menu of this site', details: 'isn’t one of the site details', design: 'isn’t one of the design settings' };
  const meant = new Set<string>(), there = new Set([...p.schema.fields, ...partFields(parts)].map(f => f.id));
  for (const { what, id, known, traces } of strange.asked.values()) {
    if (what !== 'menu' && there.has(id)) continue; // One card can draw an entry and a page, and ask each for what only the other has.
    const [best] = known.map(k => ({ k, far: distance(k, id) })).sort((x, y) => x.far - y.far), near = known.find(k => letters(k) === letters(id)) ?? (best && best.far <= (id.length > 5 ? 2 : 1) ? best.k : undefined);
    if (near) meant.add(near);
    const { place, also } = at(id, traces);
    problems.push({ ...place, says: `The template asks for ${id}, which ${NOT[what]}, so it gets nothing.${also}`,
      fix: `${near ? `write ${near}` : known.length ? `use one of ${known.join(', ')}` : 'take it out'}, or add ${id} ${what === 'record' || p.template.parts === undefined ? 'to wiblet.json' : 'where the others are written'}.` });
  }

  // Everything people write, each with something in it. Two dates are never the same day, as a page can say less when they are.
  let day = 0;
  const some = (f: Field): Json => f.type === 'date' ? `2027-03-${String(1 + day++ % 28).padStart(2, '0')}` : sample(f), fields = [...p.schema.fields, ...ready.map(({ id, label, type }) => ({ id, label, type, options: [] }) as Field)];
  const held: Written[] = [
    ...fields.map((f): Written => ({ id: f.id, called: f.label, entry: null, type: f.type, value: ready.find(r => r.id === f.id)?.sample ?? some(f) })),
    ...Object.entries(starts).flatMap(([entry, body]): Written[] => {
      const part = partOf(entry);
      if (part === 'menus') return [{ id: MENU.items, called: `the menu ${entry.slice(MENUS.length)}`, entry, type: 'menu', value: body[MENU.items] as Json }];
      const of = part === 'details' ? parts!.details!.fields : part === 'design' ? parts!.design!.fields : parts!.pages!.fields.filter(f => parts!.pages!.templates.find(t => t.id === body[PAGE.template])?.fields.includes(f.id));
      return [...(part === 'pages' ? [{ id: PAGE.title, called: 'the title of a page', entry, type: 'text' as const, value: body[PAGE.title] as Json }] : []), ...of.map((f): Written => ({ id: f.id, called: f.label, entry, type: f.type, value: body[f.id] as Json }))];
    }),
  ];
  /** Without one, the project says nothing of its entries: what stands there is Wiblet’s, as project.ts has it. */
  const empty = (JSON.parse(manifest.replace(/^\ufeff/, '')) as { schema?: unknown }).schema === undefined;
  const own = held.filter(w => w.entry === null), full1 = Object.fromEntries(own.map(w => [w.id, w.value])), firstTwo = [first, Object.keys(p.fixtures)[1] ?? 'another-one'] as const;
  /** Two entries with something in every field. What only one of them brings is its own page. */
  const two: Records = Object.fromEntries(firstTwo.map(id => [id, full1])), one: Records = { [firstTwo[1]]: full1 };
  const put = (records: Records, kept: Records, w: Written, value: Json): [Records, Records] => w.entry === null ? [Object.fromEntries(Object.entries(records).map(([id, b]) => [id, { ...b, [w.id]: value }])), kept] : [records, { ...kept, [w.entry]: { ...kept[w.entry], [w.id]: value } }];
  const pageOf = (records: Records, kept: Records, purpose: 'preview' | 'public' = 'public', those = others) => { const site = siteOf(records, kept, those), made = new Map<string, Drawn | undefined>(); return { pages: site?.pages ?? [], of: (path: string) => { if (!made.has(path)) made.set(path, site && (path === NOWHERE || site.pages.some(g => g.path === path)) ? quiet(() => { const d: Drawn = draw(p, site, path, records, purpose); return typeof d.html === 'string' && Array.isArray(d.occurrences) ? d : undefined; }) : undefined); return made.get(path); } }; };
  /** What a developer calls it: a menu’s own ID, and not that of the list in it. */
  const idOf = (w: Written) => w.type === 'menu' ? w.entry!.slice(MENUS.length) : w.id;
  const code = Object.entries(p.trace.sources).filter(([s]) => !/(^|\/)wiblet\.json$/.test(s)).map(([, text]) => text).join('\n');
  /** Whether the template’s code has this ID anywhere, as a word of its own or a key: in a table of what to show, for one. */
  const named = (id: string) => new RegExp(`['"\`]${id}['"\`]|[{,]\\s*${id}\\s*[:,}]`).test(code);
  /** The first line of the project’s own code that has the first of these that is there. One that is only a comment draws nothing. */
  const wordsIn = (...whats: RegExp[]): Place | undefined => { for (const what of whats) for (const [s, text] of Object.entries(p.trace.sources)) { const lines = text.split('\n'), n = lines.findIndex(l => what.test(l) && !/^\s*(?:\/\/|\/?\*|\{\/\*|<!--)/.test(l)); if (n >= 0) return { file: join(p.at, s), line: n + 1, source: lines[n]! }; } return undefined; };
  /** Where wiblet.json has it, among the fields. A picture or a list further up can have the same ID. */
  const declared = (id: string): Place => {
    const inCode = written(id); if (inCode) return inCode;
    const text = manifest, from = Math.max(0, text.search(/"(schema|parts)"\s*:/)), found = new RegExp(`"id"\\s*:\\s*"${id}"`), at = [text.slice(from).search(found) + from, text.search(found)].find((n, i) => n >= (i ? 0 : from));
    if (at === undefined) return { file: join(p.at, 'wiblet.json') };
    const line = text.slice(0, at).split('\n').length; return { file: join(p.at, 'wiblet.json'), line, source: text.split('\n')[line - 1] };
  };
  /** The places that read this, on one page or on all. A field that is written in the page’s code is told there. */
  const readAt = (w: Written, paths: string[]) => {
    const title = w.id === PAGE.title, id = title ? 'title' : idOf(w), what = title ? 'title' : w.entry === null ? 'record' : w.type === 'menu' ? 'menu' : partOf(w.entry) === 'pages' ? 'page' : partOf(w.entry), n = noticer(x => x === id), given = watched(n, two, starts, title);
    if (given) for (const path of paths) quiet(() => draw(p, given.whole, path, given.records, 'public'));
    const traces = [...n.asked.values()].filter(x => x.id === id && x.what === what).flatMap(x => [...x.traces]), inCode = w.entry === null || title ? undefined : written(id);
    return inCode ? { place: inCode, also: '', named: false } : { ...at(id, traces), named: placesOf(p, id, traces).some(place => says(id, place)) };
  };

  /** Whether words on a page can be this picture, choice or date. A date is written in many ways, and each has the day. */
  const looksLike = ({ type, value }: Written) => {
    if (type === 'date') { const day = new RegExp(`(?<!\\d)0?${Number(String(value).slice(8))}(?!\\d)`); return (words: string) => day.test(words); }
    const { asset = String(value), alt, file, title } = Object(value) as { asset?: string; alt?: string; file?: string; title?: string }, target = p.targets.find(t => t.id === asset);
    return (words: string) => [target?.src, alt, target?.label, asset, title, file && 'Sample document'].some(x => x && words.includes(x));
  };
  const everything = pageOf(two, starts), editors = pageOf(two, starts, 'preview'), without1 = new Set(pageOf(one, starts).pages.map(g => g.path)), asIs = pageOf(p.fixtures, p.kept);
  const nothing = Object.fromEntries(own.map(w => [w.id, null])), told = new Set<string>(), never: Problem[] = [], unmarked: Problem[] = [], unsafe: Problem[] = [];
  const called = (w: Written) => w.type === 'menu' || w.id === PAGE.title ? w.called : `${w.called} (${w.id})`;
  const keyOf = (w: Written) => w.type === 'menu' ? w.entry! : `${w.entry === null ? 'record' : partOf(w.entry)} ${w.id}`;
  for (const w of held) {
    const page = w.entry !== null && partOf(w.entry) === 'pages';
    if (w.value === null || w.value === '' || told.has(keyOf(w)) ) continue;
    const mine = (pages: { path: string; entry?: string | undefined }[]) => pages.filter(g => !page || g.entry === w.entry).map(g => g.path);

    // Whether anything is different without it. `check` asks that of a page’s own fields, and of those the design is ready for.
    if (!page && !meant.has(idOf(w)) && !ready.some(r => r.id === w.id)) {
      const other: Json[] = w.type === 'option' ? (fieldOf(w.id)?.of ?? []).map(o => o.value) : w.type === 'colour' ? ['#010203', null] : w.type === 'menu' ? [[]]
        // A setting of the design can go on with what it started with when there is nothing in it.
        : w.entry !== null && partOf(w.entry) === 'design' ? [null, w.type === 'image' ? { asset: 'another-one', alt: 'Another' } : 'Wordsofmine'] : [null];
      const differs = (records: Records, kept: Records, was = pageOf(records, kept)) => other.some(v => { const now = pageOf(...put(records, kept, w, v)), paths = new Set([...was.pages, ...now.pages].map(g => g.path)).add(NOWHERE); return [...paths].some(path => was.of(path)?.html !== now.of(path)?.html); });
      // With what the project came with, with everything there is, and with nothing beside it.
      const shows = differs(p.fixtures, p.kept, asIs) || differs(two, starts, everything) || w.entry === null && differs(Object.fromEntries(firstTwo.map(id => [id, { ...nothing, [w.id]: w.value }])), starts);
      // One that decides something for certain words only is read by its name, and nobody can say here which words.
      if (empty && w.entry === null) {
        if (shows) never.push({ file: main, says: 'A list of entries is on a page, and wiblet.json says nothing of what an entry is, so it stays empty.', fix: react ? "say which collection it is of: useEntries(collection('event'))." : 'write what one is called and its fields under "schema" in wiblet.json.' });
        told.add(keyOf(w)); continue;
      }
      if (!shows && !(w.entry === null && named(w.id)) && !readAt(w, [...mine(everything.pages), NOWHERE]).named) {
        never.push({ ...declared(idOf(w)), says: `No page shows ${called(w)}. Whatever people write in it, visitors never see it.`, fix: `draw it in the template, or take it out${w.entry === null ? ` of "fields" if ${a(p.schema.label)} doesn’t need it` : ' if the site doesn’t need it'}.` });
        told.add(keyOf(w)); continue;
      }
    }

    // Words that can be read on a page, and that no mark there leads to. An entry’s are looked for on its own page: a list can be in
    // groups, or be made of many. Elsewhere it is enough that one place on the site has a mark.
    if (w.type === 'colour' || w.type === 'option') continue;
    const words = w.type === 'text' || w.type === 'long-text' ? 'Wordsofmine' : w.type === 'menu' ? (w.value as { label: string }[]).map(l => ({ ...l, label: 'Wordsofmine' })) : w.value;
    const [records, kept] = put(two, starts, w, words), now = pageOf(records, kept), edits = pageOf(records, kept, 'preview'), gone = w.entry === null ? pageOf({ ...two, [first]: { ...full1, [w.id]: null } }, starts) : pageOf(...put(two, starts, w, w.type === 'menu' ? [] : null));
    const read = words === 'Wordsofmine' || w.type === 'menu', says = read ? () => true : looksLike(w);
    // A choice or a date can also decide what is listed. Then the page is another, and the value isn’t on it.
    const reads = (path: string) => { const has = now.of(path), not = gone.of(path); return !!has && (read ? seen(has.html).includes('Wordsofmine') : !!not && seen(has.html) !== seen(not.html) && says(seen(has.html))); };
    const marks = (path: string) => !!edits.of(path)?.occurrences.some(o => o.fieldIds?.includes(w.id));
    const paths = mine(now.pages), anywhere = paths.some(marks), bare = paths.filter(path => !marks(path) && reads(path) && (page || w.entry === null && !without1.has(path) || !anywhere && read));
    // A list of every page has their titles, and nobody would mark those.
    if (bare.length && !(w.id === PAGE.title && now.pages.some(g => g.entry !== w.entry && reads(g.path)))) {
      told.add(keyOf(w)); const { place, also } = readAt(w, bare.slice(0, 1));
      unmarked.push({ ...place, says: `Nobody can press ${called(w)} on ${bare[0]} to change it.${bare.length > 1 ? ` The same on ${bare.length - 1} more.` : ''}${also}`, fix: react ? w.type === 'menu' ? 'print the menu itself. To write its links your own way, use {nav.as(links => …)}.' : `print the field itself, ${w.id === PAGE.title ? '{title}' : w.entry === null ? `{entry.${({ 'long-text': 'longText', image: 'picture' } as { [type: string]: string })[w.type] ?? w.type}('${w.id}')}` : `{${/^[\w$]+$/.test(w.id) ? w.id : 'field'}}`}, and not its words from \`…\`, String(…) or .value. For other words use {field.as(words => …)}.` : 'mark the part that shows it, for "preview" only. See “What a template does” in projects/gallery/README.md.' });
    }
  }

  // Words with <, " and ' in them, everywhere at once. Each has its own mark, so that it can be told apart in the page.
  const typed = held.filter(w => w.type === 'text' || w.type === 'long-text' || w.type === 'menu' || AROUND[w.type] && w.value !== null), found = new Set<string>();
  for (const quote of ['"', "'"]) {
    let [records, kept] = [two, starts];
    typed.forEach((w, n) => { const words = `Sample${quote} wb-${n}=${quote}<wb-${n}>`; [records, kept] = put(records, kept, w, w.type === 'menu' ? (w.value as { label: string }[]).map(i => ({ ...i, label: words })) : AROUND[w.type] ? { ...w.value as object, [AROUND[w.type]![0]]: words } as Json : words); });
    for (const purpose of ['public', 'preview'] as const) {
      const site = pageOf(records, kept, purpose);
      for (const { path } of site.pages) {
        const html = site.of(path)?.html ?? '', names = namesIn(html), styles = [...html.matchAll(/<style[^>]*>([^]*?)<\/style>|\sstyle=("[^"]*"|'[^']*')/gi)].map(m => m[1] ?? m[2]).join('\n');
        typed.forEach((w, n) => {
          const inStyle = new RegExp(`wb-${n}(?!\\d)`).test(styles); if (!names.has(`wb-${n}`) && !inStyle || found.has(keyOf(w))) return;
          found.add(keyOf(w)); const { place, also } = readAt(w, [path]);
          unsafe.push({ ...place, says: `${cap(AROUND[w.type] ? `${AROUND[w.type]![1]} ${called(w)}` : called(w))} goes into ${inStyle ? `a style on ${path}` : path} as it is. ${inStyle ? 'A ; or a }' : 'A <, " or \''} that someone writes there can break the page.${also}`, fix: inStyle ? `let only a colour, a number or plain words into a style${react ? ': design.text(…) and the others of design do that by themselves' : ''}.` : react ? 'print it without dangerouslySetInnerHTML. React makes it safe.' : 'put it through the function that makes text safe, which is text(…) in the examples, and write quotes round an attribute.' });
        });
      }
    }
  }
  // The same two for what the code asks for of a collection made in the admin, and for the name that every entry has.
  const asks = (parts?.collections ?? []).flatMap(c => [{ c, id: others[c.id]!.name, type: 'text', name: true, called: `The name of ${a(c.label)}` }, ...c.fields.filter(f => ['text', 'long-text', 'image'].includes(f.type)).map(f => ({ c, id: f.id, type: f.type as string, name: false, called: `${f.label} (${f.id}) of ${a(c.label)}` }))]);
  const holding = (these: typeof asks, words: (n: number) => string) => { const all = structuredClone(others); for (const q of these) { const [body] = Object.values(all[q.c.id]!.entries); body![q.id] = q.type === 'image' ? { ...body![q.id] as object, alt: words(asks.indexOf(q)) } : words(asks.indexOf(q)); } return all; };
  const placeOf = (q: typeof asks[number]): Place => (q.name ? undefined : written(`${q.c.id} ${q.id}`)) ?? written(q.c.id) ?? { file: main };
  // A name is tried by itself, as it makes the address too.
  for (const quote of ['"', "'"]) for (const { path, of } of [false, true].map(name => pageOf(p.fixtures, starts, 'public', holding(asks.filter(q => q.name === name), n => `Sample${quote} wb-${n}=${quote}<wb-${n}>`))).flatMap(site => site.pages.map(g => ({ path: g.path, of: site.of })))) {
    const names = namesIn(of(path)?.html ?? ''); asks.forEach((q, n) => { if (!names.has(`wb-${n}`) || found.has(`${q.c.id} ${q.id}`)) return; found.add(`${q.c.id} ${q.id}`);
      unsafe.push({ ...placeOf(q), says: `${q.type === 'image' ? `The description of ${q.called}` : q.called} goes into ${path} as it is. A <, " or ' that someone writes there can break the page.`, fix: react ? 'print it without dangerouslySetInnerHTML. React makes it safe.' : 'print the field itself, without raw(…). Then it is made safe.' }); });
  }
  for (const q of asks) if (q.type !== 'image') {
    const those = holding([q], () => 'Wordsofmine'), id = Object.keys(those[q.c.id]!.entries)[0]!, now = pageOf(p.fixtures, starts, 'public', those), edits = pageOf(p.fixtures, starts, 'preview', those);
    const reads = now.pages.filter(g => seen(now.of(g.path)?.html ?? '').includes('Wordsofmine')), marks = (path: string) => !!edits.of(path)?.occurrences.some(o => o.fieldIds?.includes(q.id)), bare = reads.find(g => g.entry === id && !marks(g.path)) ?? (reads.some(g => marks(g.path)) ? undefined : reads[0]);
    if (bare) unmarked.push({ ...placeOf(q), says: `Nobody can press ${q.called.replace(/^The name/, 'the name')} on ${bare.path} to change it.`, fix: react ? `print the field itself, {entry.${q.name ? 'title' : `${q.type === 'text' ? 'text' : 'longText'}('${q.id}')`}}, and not its words from \`…\`, String(…) or .value.` : `print the field itself, \${${q.name ? 'title' : `….${q.type === 'text' ? 'text' : 'longText'}('${q.id}')`}}, and not what is in “values”.` });
  }
  // An address on the site that nothing is at. A page has its pictures and fonts in it until it is published.
  const lost: Problem[] = [], ours = new Set(p.targets.map(t => t.src));
  for (const { path } of asIs.pages) for (const [, to] of (asIs.of(path)?.html ?? '').matchAll(/<(?:img|image)\b[^>]*? (?:src|href)="(\/[^/"][^"]*)"/g)) if (!ours.has(to) && !lost.some(l => l.says.startsWith(`${to} `))) lost.push({ ...placeIn(p, to!) ?? { file: main }, says: `${to} is a picture on ${path}, and nothing is at that address.`, fix: 'import the file in your code, and use what the import gives as its address.' });
  // `check` follows the links between the pages. It leaves out what a menu goes to, as people write that, and the page for an unknown address.
  const pages = new Set([...asIs.pages, ...everything.pages].map(g => g.path)), dead = (href: string) => /^\/(?!\/)/.test(href) && !pages.has(href.replace(/[?#].*/s, ''));
  for (const [id, body] of Object.entries(p.kept)) if (partOf(id) === 'menus') for (const { label, href } of (body[MENU.items] ?? []) as { label: string; href?: string }[]) if (href && dead(href)) lost.push({ ...placeIn(p, href) ?? written(id.slice(MENUS.length)) ?? { file: main }, says: `The menu ${id.slice(MENUS.length)} starts with ${label}, which goes to ${href}, and that isn’t a page.`, fix: 'correct the address, or put the page itself in the menu.' });
  const nowhere = quiet(() => draw(p, wholeOf(p.template, parts, p.fixtures, p.kept, others), NOWHERE, p.fixtures, 'public').html) ?? '', menus = new Set(lost.flatMap(l => / goes to (\S+), and that/.exec(l.says)?.[1] ?? []));
  for (const [, href] of nowhere.matchAll(/<a\b[^>]*? href="([^"]*)"/g)) if (dead(href!) && !menus.has(href!) && !lost.some(l => l.says.includes(` ${href},`))) lost.push({ ...placeIn(p, href!) ?? { file: main }, says: `The page for an address that isn’t there links to ${href}, which isn’t a page either.`, fix: 'correct the link.' });
  // What the published site’s policy refuses. The preview refuses it too, and says so only in the browser’s own tools.
  const away = new Set<string>(), searched = new Set(asIs.pages.map(g => g.path).filter(path => finds(asIs.of(path)?.html ?? '')));
  for (const { path } of [...asIs.pages, { path: NOWHERE }]) for (const { what, name } of refused(path === NOWHERE ? nowhere : asIs.of(path)?.html ?? '', address => searched.has(address || path))) {
    if (away.has(`${what} ${name}`)) continue; away.add(`${what} ${name}`);
    problems.push({ ...wordsIn(...name.startsWith('on') ? [new RegExp(`\\b${name.replace(/[^\w]/g, '\\$&')}\\s*=`, 'i')] : [name, name.replaceAll('&', '&amp;'), ...(/\/\//.test(name) ? [name.replace(/[?#].*/s, ''), name.replace(/[?#].*/s, '').split('/').at(-1)!, name.split('/')[2]!] : [])].filter(Boolean).map(words => new RegExp(`${words.replace(/[^\w<@]/g, '\\$&')}(?![\\w-])`, 'i'))) ?? { file: main }, ...REFUSED[what](name, path) });
  }
  problems.push(...never, ...unusedIn(p).filter(u => !never.some(n => n.line === u.line && n.file === u.file)), ...unsafe, ...unmarked, ...lost);

  // `check` tries one entry with nothing in it. Two are compared where a list is put in order.
  if (Object.keys(p.fixtures).length) for (const { path } of siteOf(Object.fromEntries(firstTwo.map(id => [id, nothing])), p.kept)?.pages ?? []) {
    const records = Object.fromEntries(firstTwo.map(id => [id, nothing]));
    try { draw(p, wholeOf(p.template, parts, records, p.kept, others), path, records, 'preview'); }
    catch (error) { const { message = String(error), stack = '' } = Object(error) as Error; const [place = { file: main }] = placesOf(p, path, [stack]); problems.push({ ...place, says: `${path} stops when two ${lower(p.schema.plural ?? `${p.schema.label}s`)} have nothing in them yet: ${message}.`, fix: 'correct this line. Any field can be empty while someone is still writing.' }); break; }
  }
  // A release asks for this page too, and gives visitors a plain one if it stops.
  try { draw(p, wholeOf(p.template, parts, p.fixtures, p.kept, others), NOWHERE, p.fixtures, 'public'); }
  catch (error) { const { message = String(error), stack = '' } = Object(error) as Error; const [place = { file: main }] = placesOf(p, NOWHERE, [stack]); problems.push({ ...place, says: `The page for an address that isn’t there could not be drawn: ${message}. Visitors get a plain one instead.`, fix: 'correct this line. No record and no page belongs to that address.' }); }
  return problems;
}
/** The names of every tag and attribute in a page, as a browser reads them. */
function namesIn(html: string): Set<string> {
  const names = new Set<string>();
  for (const [, tag, inside] of html.matchAll(/<([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>?/gi)) { names.add(tag!); for (const [, name] of inside!.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+))?/g)) names.add(name!); }
  return names;
}
/** The same for two words with letters in another order, such as title and titel. */
const letters = (word: string) => [...word].sort().join('');
const cap = (words: string) => words[0]!.toUpperCase() + words.slice(1);
