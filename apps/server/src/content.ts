import { createHash } from 'node:crypto';
import { placed, readOwn } from './own-files.ts';
import { readdirSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { lower } from '../../admin/connected/words.ts';
import type { Body, Field, Json } from '../../admin/src/contracts.ts';
import { adminPool, type DatabaseSettings } from './database.ts';
import { Stop } from './installation.ts';
import { Broken, inside, LARGEST, NOT_LINKED, PICTURES, readJson, type Problem } from './project.ts';
import { distance } from './checking.ts';
import { isCrop, isDay, isWords, plain } from './shapes.ts';
import { drawing, SVG_REASONS } from './svg.ts';
import { filmAt, isFilm } from '../../../internal/publishing/players.ts';
import { inspect } from './pictures.ts';
import { clean, few, short, TYPES } from './update-words.ts';
import { addTargets, type Plan } from './update.ts';

/** The file that a folder of content has. */
export const CONTENT = 'content.json';
/** One save from the Workbench can be 200 kB with what goes round it. An entry past that could never be changed there. */
const MOST = 150_000;

interface Picture { id: string; label: string; type: string; file: string; size: number }
/** `body` is empty for one that is here already: nobody needs it. */
interface Row { from: string; collection: string; title: string; body: Body; sum: string }
interface Collection { id: string; main: boolean; label: string; plural: string; titleField: string; fields: Field[]; links: { [fieldId: string]: string }; mayAdd: boolean; /** An owner put all of it away. */ away: boolean; /** Fields that an owner put away. */ gone: Field[] }
/** What the installation has, as far as new entries touch it. IDs come from files, so they are looked up in maps. */
interface Now {
  id: string; name: string; owner: string; author: string; collections: Collection[];
  /** What each list that came with the project has, and the pictures under `asset`. `may` is whether the owner can use it. */
  targets: Map<string, Map<string, { label: string; may: boolean }>>;
  entries: { id: string; collection: string; title: string; may: boolean }[];
  /** Entries that an earlier run made, by where they came from. */
  brought: Map<string, { id: string; collection: string; sum: string }>;
}
interface Read { rows: Row[]; pictures: Picture[]; look: { about: string; rows: string[] }[] }
export interface Added { author: string; counts: { label: string; plural: string; n: number }[]; pictures: number }
/** `other` are entries that are here, and that the file says something else about than when it brought them. */
export type Said = { site: string } & ({ status: 'already'; other: string[] } | ({ status: 'done' } & Added) | { status: 'shown' | 'moved'; plan: Plan; mark: string });

const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const sized = (bytes: number) => bytes < 100_000 ? `${Math.ceil(bytes / 1000)} kB` : `${bytes < 10_000_000 ? (Math.ceil(bytes / 100_000) / 10).toFixed(1) : Math.ceil(bytes / 1_000_000)} MB`;
const count = (n: number, { label, plural }: { label: string; plural: string }) => `${n} ${lower(n === 1 ? label : plural)}`;
/** NUL, or half of a character. PostgreSQL holds neither. */
const unstorable = (words: string) => /[\0\p{Surrogate}]/u.test(words);
/** What a picture’s own first bytes say it is, whatever its name says. */
function kindOf(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  // A drawing can have a declaration, comments and a document type before it, and the last can hold names of its own.
  const text = bytes.toString('utf8').replace(/^\ufeff/, '');
  for (let at = 0; ;) {
    while (/\s/.test(text[at] ?? '')) at++;
    const next = text.slice(at, at + 9), ends = next.startsWith('<?') ? '?>' : next.startsWith('<!--') ? '-->' : /^<!doctype/i.test(next) ? '>' : undefined;
    if (!ends) return /^<svg[\s/>]/i.test(next) ? 'image/svg+xml' : undefined;
    const bracket = ends === '>' ? text.indexOf('[', at) : -1, from = bracket >= 0 && bracket < text.indexOf('>', at) ? text.indexOf(']', bracket) : at, end = from < 0 ? -1 : text.indexOf(ends, from);
    if (end < 0) return undefined;
    at = end + ends.length;
  }
}
/** Where each entry starts in the file, and each of its keys and fields. For text that is known to be JSON. */
function places(text: string): { start: number; keys: Map<string, number> }[] {
  let i = 0, found: { start: number; keys: Map<string, number> }[] = [];
  const space = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const string = () => { const from = i++; while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1; return text.slice(from, ++i); };
  const object = (each: (key: string, at: number) => void) => {
    for (i++, space(); text[i] !== '}';) { const at = i, key = JSON.parse(string()) as string; space(); i++; space(); each(key, at); space(); if (text[i] === ',') { i++; space(); } }
    i++;
  };
  const list = (each: () => void) => { for (i++, space(); text[i] !== ']';) { each(); space(); if (text[i] === ',') { i++; space(); } } i++; };
  const skip = (): void => { if (text[i] === '"') string(); else if (text[i] === '{') object(skip); else if (text[i] === '[') list(skip); else while (/[^\s,\]}]/.test(text[i] ?? '')) i++; };
  space(); i += text[i] === '\ufeff' ? 1 : 0; space();
  object(key => {
    if (key !== 'entries' || text[i] !== '[') return skip();
    found = [];
    list(() => {
      const one = { start: i, keys: new Map<string, number>() };
      if (text[i] !== '{') skip();
      else object((k, at) => { one.keys.set(k, at); if (k === 'fields' && text[i] === '{') object((f, at) => { one.keys.set(`fields ${f}`, at); skip(); }); else skip(); });
      found.push(one);
    });
  });
  return found;
}

async function look(client: PoolClient): Promise<Now> {
  const { rows: [r] } = await client.query(`SELECT s.id, s.name, i.owner, u.name AS author,
      (SELECT json_agg(json_build_object('id', c.id, 'main', c.owner = 'project', 'label', n.definition -> 'label', 'plural', n.definition -> 'plural', 'titleField', c.name_field, 'fields', n.definition -> 'fields', 'away', n.definition ? 'putAway', 'gone', coalesce(n.definition -> 'away', '[]'),
        'mayAdd', may_add(s.id, i.owner, c.id), 'links', (SELECT coalesce(json_object_agg(f.id, f.target), '{}') FROM collection_fields f WHERE f.site = s.id AND f.collection = c.id AND f.target IS NOT NULL)) ORDER BY c.owner, c.id)
        FROM collections c CROSS JOIN LATERAL newest(s.id, c.id) n WHERE c.site = s.id AND NOT EXISTS (SELECT FROM site_parts p WHERE p.site = c.site AND p.collection = c.id)) AS collections, -- a file brings no pages, menus or settings
      (SELECT coalesce(json_agg(json_build_object('kind', t.kind, 'id', t.id, 'label', t.label, 'may', may_link(s.id, t.kind, t.id, i.owner)) ORDER BY t.kind, t.id), '[]') FROM link_targets t WHERE t.site = s.id) AS targets,
      (SELECT coalesce(json_agg(json_build_object('id', e.name, 'collection', e.collection, 'title', entry_name(s.id, e.name), 'may', may_link(s.id, e.collection, e.name, i.owner)) ORDER BY e.name), '[]') FROM entry_collections e WHERE e.site = s.id) AS entries,
      (SELECT coalesce(json_agg(json_build_object('from', b.source, 'id', b.name, 'collection', e.collection, 'sum', b.sum)), '[]') FROM brought_entries b JOIN entry_collections e ON e.site = b.site AND e.name = b.name WHERE b.site = s.id) AS brought
    FROM installation.installation i JOIN installation.sites s ON true JOIN identity."user" u ON u.id = i.owner`);
  if (!r) throw new Stop('There is no site here yet, so there is nowhere to put content. Import one first. Nothing was changed.');
  const targets: Now['targets'] = new Map([['asset', new Map()]]);
  for (const { kind, id, ...t } of r.targets) targets.set(kind, (targets.get(kind) ?? new Map()).set(id, t));
  return { ...r, targets, brought: new Map(r.brought.map(({ from, ...b }: { from: string }) => [from, b])) };
}

/**
 * Reads a folder of content against what is here, and finds everything that is wrong with it. It changes nothing. An entry
 * that is here already is only recognised: its field may have gone since, or its picture may no longer be in the folder.
 */
function readContent(at: string, now: Now): Read {
  const dir = resolve(at), { value, text, wrong, problems } = readJson(dir, at, CONTENT, 'name the folder that holds your content.json. docs/import.md says what goes in it.'), file = join(at, CONTENT);
  const stop = () => { if (problems.length) throw new Broken(problems.map(q => ({ ...q, says: clean(q.says), fix: clean(q.fix) })), 'Nothing was changed.'); };
  if (!plain(value)) { wrong('This isn’t an object.', 'start from projects/quarry-steps/content/content.json.'); stop(); }
  const m = value as { [key: string]: unknown };
  if (m.format !== 1) { wrong(`This Wiblet reads format 1, not ${short(JSON.stringify(m.format) ?? 'nothing', 60)}.`, 'set "format": 1.', 'format'); stop(); }
  for (const k of Object.keys(m)) if (!['format', 'site', 'entries'].includes(k)) wrong(`The file can’t have “${short(k, 60)}”.`, 'remove it. It takes format, site and entries.', k);
  if (m.site !== now.id) wrong(`This content is for ${typeof m.site === 'string' ? short(m.site, 60) : 'no site by name'}, and the site here is ${now.name} (${now.id}).`, `set "site": "${now.id}", or use the installation it is for.`, 'site');
  if (!Array.isArray(m.entries) || !m.entries.length) wrong('There are no entries.', 'write "entries": [ { "from": …, "fields": { … } } ].', 'entries');
  stop();
  const entries = m.entries as unknown[], main = now.collections.find(c => c.main)!, rows: Row[] = [], pictures = new Map<string, Picture>(), files = new Map<string, Picture | null>();
  const where = places(text), breaks = [...text.matchAll(/\n/g)].map(x => x.index), lineAt = (i: number) => { let low = 0, high = breaks.length; while (low < high) { const mid = (low + high) >> 1; if (breaks[mid]! < i) low = mid + 1; else high = mid; } return low + 1; };
  const looks = new Map<string, string[]>(), note = (about: string, row: string) => { looks.set(about, [...looks.get(about) ?? [], row]); };
  const kinds = new Map(now.collections.map(c => [c.id, c])), order = new Map<Problem, number>(), later: (() => void)[] = [], barred = new Set<string>();
  let guesses = 0;
  const words = (e: unknown, key: string) => plain(e) && typeof e[key] === 'string' ? e[key] as string : '';
  const kindIn = (e: unknown) => plain(e) && e.collection !== undefined ? kinds.get(e.collection as string) : main;
  /** Whatever was written there, for a message. */
  const written = (v: unknown) => short(typeof v === 'string' ? v : JSON.stringify(v) ?? '', 60);
  const usable = new Set(now.entries.filter(x => x.may).map(x => x.id));

  // Every entry of the file, for the ones that name it. One that is here goes by what the file calls it, and by its name now.
  const seen = new Map<string, number>(), own = new Map<string, string>(), called = new Map<string, Set<string>>();
  const call = (kind: string, title: string, key: string) => { const at = `${kind}\n${title}`; if (title) called.set(at, (called.get(at) ?? new Set()).add(key)); };
  for (const x of now.entries) if (x.may) call(x.collection, x.title.trim(), x.id);
  for (const e of entries) {
    const from = words(e, 'from'), kind = kindIn(e), here = now.brought.get(from);
    if (!from || !kind || own.has(from)) continue;
    own.set(from, kind.id);
    if (plain(e) && plain(e.fields)) call(kind.id, words(e.fields, kind.titleField).trim(), here?.id ?? `new ${from}`);
  }

  entries.forEach((e, i) => {
    const from = words(e, 'from'), named = `entry ${i + 1}${from ? ` (${short(from, 60)})` : ''}`, failed = new Set<string>();
    const bad = (says: string, fix: string, field?: string) => {
      if (field !== undefined) failed.add(field);
      const at = where[i];
      order.set(problems[problems.push({ file, line: at && lineAt(at.keys.get(field ?? 'from') ?? at.start), says: `${named}: ${says}`, fix }) - 1]!, i);
    };
    if (!plain(e) || !plain(e.fields)) return bad('This isn’t an entry.', 'write { "from": "post/142", "fields": { "title": … } }.');
    for (const k of Object.keys(e)) if (!['from', 'collection', 'fields'].includes(k)) bad(`An entry can’t have “${short(k, 60)}”.`, 'remove it. It takes from, collection and fields.', k);
    if (!isWords(from) || from !== from.trim()) return bad('It needs a "from", one line that is only this entry’s.', 'use what it was called where it comes from, such as "post/142". Running this again knows it by that.');
    if (seen.has(from)) return bad(`It has the same "from" as entry ${seen.get(from)}.`, 'give each its own.');
    seen.set(from, i + 1);
    const kind = kindIn(e), raw = e.fields as { [fieldId: string]: unknown };
    if (!kind) return bad(`There is no collection “${written(e.collection)}” here.`, `use one of ${now.collections.filter(c => !c.away).map(c => c.id).join(', ')}. Without "collection" it is ${main.id}.`, 'collection');
    const before = now.brought.get(from), sum = sha256(JSON.stringify([kind.id, Object.entries(raw).filter(([, v]) => v !== null && v !== '').sort(([a], [b]) => a < b ? -1 : 1)]));
    if (before) {
      if (before.collection !== kind.id) return bad(`It is here already, among the ${lower(kinds.get(before.collection)!.plural)}.`, 'put its collection back, or give it another "from".', 'collection');
      return void rows.push({ from, collection: kind.id, title: words(raw, kind.titleField) || from, body: {}, sum });
    }
    if (kind.away) return bad(`${kind.plural} were put away here.`, 'have an owner bring them back under Collections and fields first, or take these entries out of the file.', 'collection');
    if (!kind.mayAdd && !barred.has(kind.id)) { barred.add(kind.id); bad(`${now.author}, who owns this installation, may not make ${lower(kind.plural)} now.`, 'give that back first. Each entry is made in that person’s name.'); }
    const body: Body = {};
    for (const [id, v] of Object.entries(raw)) {
      const f = kind.fields.find(x => x.id === id), no = (says: string, fix: string) => bad(f ? `${f.label} (${id}) ${says}` : says, fix, `fields ${id}`);
      const gone = f ? undefined : kind.gone.find(x => x.id === id);
      if (gone) { no(`${gone.label} (${id}) was put away here.`, 'have an owner bring it back under Collections and fields first, or leave it out.'); continue; }
      if (!f) { no(`${kind.plural} have no field “${short(id, 60)}”.`, `use one of ${kind.fields.map(x => x.id).join(', ')}, or leave it out.`); continue; }
      if (v === null || v === '') continue;
      if (f.type === 'image') { const image = pictureOf(v, no); if (image) { body[id] = image; if (!image.alt) note('Pictures with no "alt", the words for people who can’t see them', named); } continue; }
      if (f.type === 'document') { no('is a document, and those don’t come from a file of content.', 'leave it out. Add the document in Media, and choose it in the entry afterwards.'); continue; }
      if (f.type === 'video') {
        const { address, title = '', ...more } = Object(v) as { address?: unknown; title?: unknown }, found = typeof address === 'string' ? filmAt(address) : 'It has no address.';
        if (typeof found === 'string' || typeof title !== 'string' || Object.keys(more).length || !isFilm({ ...found, title: title.trim() })) no('isn’t a film.', `write { "address": "https://www.youtube.com/watch?v=…", "title": <what it is> }, with one on YouTube or Vimeo.${typeof found === 'string' && typeof address === 'string' ? ` ${found}` : ''}`);
        else { body[id] = { ...found, title: title.trim() }; if (!title.trim()) note('Films with no "title", which visitors get in their place', named); }
        continue;
      }
      if (typeof v !== 'string') { no('isn’t text.', f.type === 'choice' ? 'write the "from" or the name of what it links to, in quotes.' : 'put it in quotes.'); continue; }
      if (unstorable(v)) { no('has a character that can’t be stored.', 'remove it. Exports with a broken character often have it at the end of a shortened text.'); continue; }
      if (f.type === 'date') {
        if (isDay(v)) body[id] = v;
        else no(`isn’t a date: ${short(v, 40)}.`, isDay(v.slice(0, 10)) ? `write only the day: "${v.slice(0, 10)}".` : 'write it as 2027-03-06.');
      } else if (f.type === 'choice') {
        const to = kind.links[id]!, other = kinds.get(to), list = now.targets.get(to) ?? (other ? undefined : new Map<string, { label: string; may: boolean }>()), said = short(v, 60);
        const can = [...list ?? []].filter(([, t]) => t.may).map(([id]) => id);
        if (list) { if (list.get(v)?.may) body[id] = v; else no(`names ${said}, which isn’t in ${to}.`, can.length ? `use one of ${few(can, 20)}.` : 'leave it out. That list has nothing in it.'); continue; }
        const same = called.get(`${to}\n${v.trim()}`), brought = now.brought.get(v);
        if (brought?.collection === to) body[id] = brought.id;
        else if (own.get(v) === to) body[id] = { from: v };
        else if (now.entries.some(x => x.collection === to && x.id === v && x.may)) body[id] = v;
        else if (same?.size === 1) { const [key] = same; body[id] = key!.startsWith('new ') ? { from: key!.slice(4) } : key!; }
        else no(same ? `names ${said}, and ${same.size} ${lower(other!.plural)} are called that.` : `names ${said}, which is no ${lower(other!.label)} here or in this file.`, `use the "from" of an entry in the collection ${to}${same ? '' : ', and add that entry to this file if it isn’t there'}.`);
        if (typeof body[id] === 'string' && !usable.has(body[id])) { delete body[id]; no(`names ${said}, which is here, and which ${now.author} may not use.`, 'give that back first, or leave it out.'); }
      } else {
        const said = v.replace(/\r\n?/g, '\n');
        if (f.type === 'text' && /[\p{Cc}\p{Zl}\p{Zp}]/u.test(said.trim())) { no(/[\n\p{Zl}\p{Zp}]/u.test(said.trim()) ? 'has more than one line.' : 'has a tab or another character that a single line can’t hold.', 'put it on one line, with ordinary spaces.'); continue; }
        if (/<\/?[a-z][a-z0-9]*(\s[^<>]*)?\/?>|&(#\d+|#x[0-9a-f]+|[a-z]{2,8});|\[[a-z_-]+\s+\w+=|\[\/[a-z_-]+\]/i.test(said)) note('HTML, which visitors would see as it is written. Fields hold plain words, with an empty line between paragraphs', `${named}, ${f.label}`);
        body[id] = f.type === 'text' ? said.trim() : said;
      }
    }
    const title = typeof body[kind.titleField] === 'string' ? String(body[kind.titleField]) : '';
    if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(title) || [...title].length > 200) { if (!failed.has(`fields ${kind.titleField}`)) bad(`It needs a ${kind.titleField}, of at most 200 characters.`, 'add or shorten it. Every entry goes by it.', `fields ${kind.titleField}`); return; }
    const long = Buffer.byteLength(JSON.stringify(body));
    if (long > MOST) bad(`It is ${Math.ceil(long / 1000)} kB, and an entry can be ${MOST / 1000} kB.`, 'split it, or shorten its longest text. Nobody could save a change to one this long.');
    for (const f of kind.fields) if (f.type === 'date' && f.notBefore && typeof body[f.id] === 'string' && typeof body[f.notBefore] === 'string' && body[f.id]! < body[f.notBefore]!) note(`${f.label} before ${kind.fields.find(x => x.id === f.notBefore)?.label ?? f.notBefore}, which has to be put right before it can go out`, named);
    if (now.entries.some(x => x.collection === kind.id && x.title === title)) note('The same name as one that is here already, under another "from" or none. It would be here twice', `${named}, ${short(title, 60)}`);
    rows.push({ from, collection: kind.id, title, body, sum });
  });
  problems.sort((a, b) => order.get(a)! - order.get(b)! || (a.line ?? 0) - (b.line ?? 0));
  stop();
  return { rows, pictures: [...pictures.values()], look: [...looks].map(([about, rows]) => ({ about, rows })) };

  /** A picture as a draft holds it, or nothing once it has said what is wrong. */
  function pictureOf(v: unknown, no: (says: string, fix: string) => void): { asset: string; alt?: string; crop?: Json } | undefined {
    const here = now.targets.get('asset')!, mine = (id: string) => here.get(id)?.may || void no(`names a picture that is here, and that ${now.author} may not use.`, 'give that back first, or leave the picture out.');
    if (!plain(v) || Object.keys(v).some(k => !['file', 'asset', 'alt', 'crop', 'label'].includes(k)) || (v.file === undefined) === (v.asset === undefined) || typeof (v.file ?? v.asset) !== 'string' || !(v.alt === undefined || typeof v.alt === 'string') || !(v.label === undefined || isWords(v.label)) || !isCrop(v.crop))
      return void no('isn’t a picture.', 'write { "file": "pictures/steps.jpg", "alt": <words> }. "alt", "label" and "crop" can be left out. For one that is here already, write "asset" and its ID in place of "file".');
    if (typeof v.alt === 'string' && unstorable(v.alt)) return void no('has a character in its "alt" that can’t be stored.', 'remove it.');
    const rest = { ...(typeof v.alt === 'string' && v.alt.trim() ? { alt: v.alt.trim() } : {}), ...(v.crop ? { crop: v.crop as Json } : {}) };
    if (v.asset !== undefined) return !here.has(v.asset as string) ? void no(`names the picture ${written(v.asset)}, which isn’t here.`, 'give the "file" to bring it in, or correct the ID.') : mine(v.asset as string) ? { asset: v.asset as string, ...rest } : undefined;
    const name = v.file as string;
    if (!files.has(name)) files.set(name, readPicture(name, typeof v.label === 'string' ? v.label : undefined, no));
    else if (!files.get(name)) return void no(`uses ${short(name, 100)} too, which can’t be brought in.`, 'see where this file is first named.');
    const picture = files.get(name);
    if (!picture) return undefined;
    if (!here.has(picture.id)) { if (!pictures.has(picture.id)) pictures.set(picture.id, picture); } else if (!mine(picture.id)) return undefined;
    return { asset: picture.id, ...rest };
  }
  function readPicture(name: string, label: string | undefined, no: (says: string, fix: string) => void): Picture | null {
    const type = PICTURES[extname(name).toLowerCase()], said = short(name, 100) || 'no file', refuse = (says: string, fix: string) => { no(says, fix); return null; };
    if (/^[a-z][a-z0-9+.-]*:/i.test(name)) return refuse(`names an address, ${said}.`, 'download the picture into this folder and give its path. Wiblet fetches nothing.');
    if (!name || isAbsolute(name) || /[\p{Cc}]/u.test(name)) return refuse(`names ${said}.`, `give a path from ${CONTENT}, such as "pictures/steps.jpg".`);
    const path = join(dir, name);
    try {
      const is = placed(dir, path);
      if (is === 'outside') return refuse(`names a file outside this folder, ${said}.`, 'copy it in.');
      if (is?.isSymbolicLink()) return refuse(`names ${said}, which is a link.`, NOT_LINKED);
      if (!is?.isFile()) return refuse(`names ${said}, which isn’t a file here.`, `add it, or correct the path.${closest(path)}`);
      if (!inside(dir, path)) return refuse(`names a file outside this folder, ${said}.`, 'copy it in.');
      if (!type) return refuse(`names ${said}, which is a kind that can’t be used.`, 'save it as JPEG, PNG or WebP, or as SVG for a drawing.');
      if (is.size > LARGEST) return refuse(`names ${said}, which is ${sized(is.size)}. A picture can be ${LARGEST / 1_000_000} MB.`, 'use a smaller copy. 1600 pixels wide is plenty for a page, and docs/import.md says how to make them all at once.');
      const bytes = readOwn(dir, path), really = kindOf(bytes);
      if (really !== type) return refuse(`names ${said}, which ${really ? `is really ${really === 'image/svg+xml' ? 'an SVG' : `a ${really.slice(6).toUpperCase()}`}` : 'isn’t a picture, or is damaged'}.`, really ? 'give it the ending of what it is.' : 'open it to see, and save it again.');
      const drawn = type === 'image/svg+xml' ? drawing(bytes) : null;
      if (typeof drawn === 'string') { const [says, fix = 'open it to see, and save it again.'] = SVG_REASONS[drawn].split(/(?<=\.) /); return refuse(`names ${said}, which can’t be used. ${says}`, fix[0]!.toLowerCase() + fix.slice(1)); }
      if (drawn && drawn.bytes.length > LARGEST) return refuse(`names ${said}, which is ${sized(drawn.bytes.length)} once it is written out. A picture can be ${LARGEST / 1_000_000} MB.`, 'make it simpler, or save it as a PNG.');
      if (inspect(bytes) === 'damaged') return refuse(`names ${said}, which is damaged or cut off, so nobody could see it.`, 'open it to see, and save it again.');
      const own = basename(name).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ');
      return { id: `p-${sha256(bytes).slice(0, 32)}`, label: short(label ?? (isWords(own) ? own : 'Picture'), 100), type, file: path, size: is.size };
    } catch (error) { return refuse(`names ${said}, which can’t be read (${(error as { code?: string }).code ?? 'no reason given'}).`, 'correct the path, or let Wiblet read the file.'); }
  }
  /** The likeliest file someone meant. An export can miss hundreds, so only the first few get one. */
  function closest(path: string): string {
    if (guesses++ >= 20) return '';
    const folder = dirname(path), entry = placed(dir, folder);
    if (entry === 'outside' || entry === null) return '';
    if (!entry) return ' That folder isn’t here.';
    if (!entry.isDirectory() || (folder !== dir && !inside(dir, folder))) return '';
    let names: string[];
    try { names = readdirSync(dirname(path)); } catch { return ''; }
    const wanted = basename(path), [best] = names.filter(n => Math.abs(n.length - wanted.length) <= 3).slice(0, 3000).map(n => ({ n, far: distance(n, wanted) })).sort((a, b) => a.far - b.far);
    return best && best.far <= 3 ? ` The closest file there is ${short(best.n, 100)}.` : '';
  }
}

const otherwise = (now: Now, { rows }: Read) => rows.filter(r => now.brought.has(r.from) && now.brought.get(r.from)!.sum !== r.sum).map(r => short(r.title, 60));
/** What the operator is told before anything is made. */
function planned(now: Now, read: Read): Plan {
  const { rows, pictures, look } = read, says: Plan['says'] = [], about = (heading: string, lines: string[]) => { if (lines.length) says.push({ about: heading, lines }); };
  const fresh = rows.filter(r => !now.brought.has(r.from)), here = rows.length - fresh.length, other = otherwise(now, read);
  about('New drafts', now.collections.flatMap(c => { const them = fresh.filter(r => r.collection === c.id); return them.length ? [`${count(them.length, c)}: ${few(them.map(r => short(r.title, 60)))}.`] : []; }));
  about('New pictures', pictures.length ? [`${pictures.length}, ${sized(pictures.reduce((sum, x) => sum + x.size, 0))} in all.`] : []);
  about('Worth a look first', look.map(({ about, rows }) => `${about}: ${few(rows, 8)}.`));
  about('Here from an earlier run', here ? [`${here}, left as ${here === 1 ? 'it is' : 'they are'} with whatever people changed since.${other.length ? ` ${differs(other)}` : ''}`] : []);
  about('Who and where', [`Each is a draft by ${now.author}, who owns this installation. Nothing is published.`]);
  return { refused: [], says };
}
export const differs = (other: string[]) => `The file says something else now for ${few(other)}. Change ${other.length === 1 ? 'it' : 'those'} in the admin.`;

/**
 * Puts many entries with their pictures into the site at once, as drafts by the installation’s owner. For the operator’s
 * terminal, like the import. Without `agreed` it only says what it would make. With the mark that gave, it makes exactly
 * that, all or nothing, in one transaction. An entry that came from the same place before is left alone.
 */
export async function addContent(s: DatabaseSettings, at: string, agreed?: string): Promise<Said> {
  const admin = adminPool(s);
  try {
    const client = await admin.connect();
    /** Everything it says, and what it says it about: a name can stand for someone else a minute later. */
    const markOf = (now: Now, read: Read) => sha256(JSON.stringify([now.id, now.owner, read.rows.map(r => [r.from, r.sum, now.brought.get(r.from)?.id ?? '', r.body]), read.pictures.map(x => [x.id, x.label]), planned(now, read).says])).slice(0, 8);
    const already = (now: Now, read: Read): Said | undefined => read.rows.every(r => now.brought.has(r.from)) ? { site: now.name, status: 'already', other: otherwise(now, read) } : undefined;
    try {
      const now = await look(client), read = readContent(at, now), mark = markOf(now, read);
      if (already(now, read)) return already(now, read)!;
      if (agreed !== mark) return { site: now.name, status: agreed === undefined ? 'shown' : 'moved', plan: planned(now, read), mark };

      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '5s'");
      await client.query('SELECT FROM installation.installation FOR UPDATE'); // Another run or an update waits here, then finds this one.
      await client.query('SELECT pg_advisory_xact_lock_shared(structure_turn($1))', [now.id]); // No field changes meanwhile. People go on working.
      const held = await look(client), last = readContent(at, held);
      if (already(held, last)) return already(held, last)!;
      if (markOf(held, last) !== mark) return { site: held.name, status: 'moved', plan: planned(held, last), mark: markOf(held, last) };
      const made = await store(client, held, last, resolve(at));
      if ((await client.query('COMMIT')).command !== 'COMMIT') throw new Error('the content did not commit');
      return { site: held.name, status: 'done', ...made };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (['55P03', '40P01'].includes((error as { code?: string }).code ?? '')) throw new Stop('Someone’s work held this up for too long. Nothing was changed. Try again.');
      throw error;
    } finally { client.release(true); } // Closing it also ends a transaction that returned early.
  } finally { await admin.end(); }
}

async function store(client: PoolClient, now: Now, { rows, pictures }: Read, dir: string): Promise<Added> {
  const fresh = rows.filter(r => !now.brought.has(r.from)), ids = new Map<string, string>();
  for (const x of pictures) {
    const bytes = readOwn(dir, x.file);
    if (`p-${sha256(bytes).slice(0, 32)}` !== x.id) throw new Stop(`${x.file} changed while this ran. Nothing was changed. Try again.`);
    // Of an SVG the drawing alone, as Media keeps it. The ID is of the file, so that the same one is known again.
    const drawn = x.type === 'image/svg+xml' ? drawing(bytes) : null;
    await addTargets(client, now.id, [{ kind: 'asset', id: x.id, label: x.label, src: `data:${x.type};base64,${(drawn && typeof drawn !== 'string' ? drawn.bytes : bytes).toString('base64')}` }]);
  }
  // All of them first, because one can link to another that comes later in the file, and that one back to it.
  for (const r of fresh) {
    const { rows: [{ id }] } = await client.query('SELECT create_entry($1, $2, $3) AS id', [now.id, now.owner, r.collection]);
    if (!id) throw new Stop(`${now.author} may not make entries here now. Nothing was changed.`);
    await client.query('INSERT INTO brought_entries (site, source, name, sum) VALUES ($1, $2, $3, $4)', [now.id, r.from, id, r.sum]);
    ids.set(r.from, id);
  }
  // Each is its author’s first edit, checked like any save.
  for (const r of fresh) {
    const body = Object.fromEntries(Object.entries(r.body).map(([f, v]) => [f, typeof v === 'object' && v !== null && 'from' in v && !('id' in v) ? ids.get(String(v.from))! : v]));
    const { rows: [{ said }] } = await client.query('SELECT save_draft($1, $2, $3, $4, 0, (SELECT d.body FROM load_draft($1, $2, $3) d) || $5::jsonb) AS said', [now.id, ids.get(r.from), now.owner, 'content', JSON.stringify(body)]);
    if (said !== '1') throw new Stop(`${short(r.title, 60)} (${short(r.from, 60)}) could not be stored: ${said}. Nothing was changed.`);
  }
  return { author: now.author, pictures: pictures.length, counts: now.collections.map(c => ({ label: c.label, plural: c.plural, n: fresh.filter(r => r.collection === c.id).length })).filter(c => c.n) };
}

/** What each entry can have here, for whoever writes the file. */
export async function describeContent(s: DatabaseSettings): Promise<string> {
  const admin = adminPool(s);
  try {
    const client = await admin.connect();
    try {
      const now = await look(client);
      return [`"site": "${now.id}"`, ...now.collections.filter(c => !c.away).map(c => `${c.plural}: ${c.main ? 'leave "collection" out' : `"collection": "${c.id}"`}\n${c.fields.map(f => {
        const to = c.links[f.id], of = now.collections.find(x => x.id === to), list = to === undefined || of ? undefined : now.targets.get(to) ?? new Map();
        return `  ${f.id}: ${f.label}, ${f.type === 'choice' ? list ? list.size ? `one of ${few([...list.keys()], 20)}` : 'nothing yet, because its list is empty' : `the "from" or the name of one of the ${lower(of?.plural ?? 'entries')}` : f.type === 'image' ? '{ "file", "alt" }' : f.type === 'video' ? 'a film on YouTube or Vimeo, as { "address", "title" }' : f.type === 'document' ? 'a document, which is added in Media and not here' : f.type === 'date' ? 'a date such as "2027-03-06"' : TYPES[f.type]}${f.id === c.titleField ? '. Every entry needs it' : ''}`;
      }).join('\n')}`)].map(x => x.split('\n').map(l => `${/^ */.exec(l)![0]}${short(l.trim(), 1000)}`).join('\n')).join('\n\n');
    } finally { client.release(true); }
  } finally { await admin.end(); }
}
