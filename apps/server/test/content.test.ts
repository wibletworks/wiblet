import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '../../admin/src/contracts.ts';
import { addColleague } from '../src/colleague.ts';
import { addContent, describeContent, type Said } from '../src/content.ts';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, Stop, type Installation } from '../src/installation.ts';
import { Broken } from '../src/project.ts';
import { installedPublishing } from '../src/releases/installed.ts';
import { planned, updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { ARTIST, LINK } from './linked-world.ts';

// Quarry Steps with artists its owner added, one exhibition made by hand and a colleague. Then content is brought in from files.
const work = mkdtempSync(join(tmpdir(), 'wiblet-content-')), entry = join(work, 'main.ts'), SITE = 'quarry-steps';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const quarry = fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), example = join(quarry, 'content');
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let state: Installation, on: Running, owner: string, artists: string;

type Fields = { [fieldId: string]: unknown };
let folders = 0;
/** A folder of content. `files` are by path. */
function folder(entries: unknown, files: { [path: string]: string | Buffer } = {}, more: object = {}): string {
  const at = join(work, `content-${++folders}`); mkdirSync(join(at, 'pictures'), { recursive: true });
  for (const [path, bytes] of Object.entries(files)) writeFileSync(join(at, path), bytes);
  writeFileSync(join(at, 'content.json'), JSON.stringify({ format: 1, site: SITE, entries, ...more }, null, 2));
  return at;
}
const ALREADY = { site: 'Quarry Steps', status: 'already', other: [] };
const add = (at: string, agreed?: string) => addContent(state.database, at, agreed);
const shown = (r: Said) => { assert.ok('plan' in r, r.status); return { text: planned(r.plan), mark: r.mark, status: r.status }; };
async function bring(at: string) { const { text, mark } = shown(await add(at)), done = await add(at, mark); assert.equal(done.status, 'done'); return { text, done }; }
const entries = async (collection: string) => (await on.http('GET', `/api/collections/${collection}/entries`, { cookie: owner })).json.entries as { id: string; title: string }[];
const read = async (id: string, cookie = owner) => (await on.http('GET', `/api/entries/${id}/draft`, { cookie })).json.draft;
const titled = async (title: string, collection = 'exhibition') => { const [one, two] = (await entries(collection)).filter(e => e.title === title); assert.ok(one && !two, title); return { id: one.id, ...await read(one.id) }; };
const save = async (id: string, change: { [fieldId: string]: Json }) => { const d = await read(id), r = await on.http('POST', `/api/entries/${id}/draft`, { cookie: owner, body: { draftId: id, operationId: randomUUID(), baseRevision: d.revision, body: { ...d.body, ...change } } }); assert.equal(r.json.status, 'saved', r.text); };
const structure = async (change: object) => { const r = (await on.http('POST', '/api/schema', { cookie: owner, body: { operationId: randomUUID(), change } })).json; assert.equal(r.status, 'saved', JSON.stringify(r)); return r; };
const TABLES = ['drafts.edits', 'drafts.site_drafts', 'drafts.entry_collections', 'drafts.draft_grants', 'drafts.link_targets', 'drafts.link_grants', 'drafts.brought_entries', 'releases.candidates'];
const rows = async () => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, (await on.admin.query(`SELECT coalesce(array_agg(md5(t::text) ORDER BY t::text), '{}') AS all FROM ${t} t`)).rows[0].all as string[]])));

before(async () => {
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing({ delivery: join(work, 'delivery'), builds: join(work, 'designs') }) });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada);
  await assert.rejects(add(example), /There is no site here yet/);
  await importSite(state.database, quarry);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('a missing folder inside the content folder gets a hint', async () => {
  const at = folder([{ from: 'absent', fields: { title: 'Sample', cover: { file: 'absent/picture.png' } } }]);
  await assert.rejects(add(at), /That folder isn’t here/);
  writeFileSync(join(at, 'absent'), 'a file');
  await assert.rejects(add(at), (error: Error) => error.message.includes('absent/picture.png') && !error.message.includes('That folder isn’t here'));
});

test('content pictures never suggest or classify a file outside the folder', async () => {
  const outside = join(work, 'outside-pictures'), target = join(outside, 'elsewher.png');
  mkdirSync(outside); writeFileSync(join(outside, 'elsewhere.png'), 'invented');
  for (const file of ['../outside-pictures/elsewher.png', 'linked/elsewher.png']) {
    const at = folder([{ from: 'external-picture', fields: { title: 'Sample', cover: { file } } }]);
    symlinkSync(outside, join(at, 'linked'), 'dir');
    const refusal = () => add(at).then(() => assert.fail('it was taken'), e => (e as Broken).message);
    const message = await refusal();
    assert.match(message, /a file outside this folder/); assert.doesNotMatch(message, /elsewhere.png|That folder isn’t here/);
    for (const make of [() => writeFileSync(target, 'invented'), () => mkdirSync(target), () => symlinkSync(join(outside, 'elsewhere.png'), target)]) {
      make(); assert.equal(await refusal(), message); rmSync(target, { recursive: true });
    }
  }
});

test('the example comes in as drafts by the owner, once, and nothing is published', async () => {
  const before = await rows(), first = shown(await add(example));
  assert.equal(first.status, 'shown');
  for (const line of [/^New drafts\n  3 exhibitions: Drying racks, The pool at night and Workshop week\.$/m, /^New pictures\n  2, 1 kB in all\.$/m, /Each is a draft by Ada Example, who owns this installation\. Nothing is published\./]) assert.match(first.text, line);
  assert.deepEqual(await rows(), before, 'looking changes nothing');
  assert.equal(shown(await add(example, 'deadbeef')).status, 'moved'); assert.deepEqual(await rows(), before);
  assert.deepEqual(await add(example, first.mark), { site: 'Quarry Steps', status: 'done', author: 'Ada Example', pictures: 2, counts: [{ label: 'Exhibition', plural: 'Exhibitions', n: 3 }] });

  const racks = await titled('Drying racks');
  assert.equal(racks.revision, 1);
  assert.deepEqual({ ...racks.body, cover: racks.body.cover.alt }, { title: 'Drying racks', opens: '2026-09-05', closes: '2026-11-15', cover: 'Clay slabs on three wooden shelves.', summary: 'Bricks from the old kiln, laid out as they were left to dry.\n\nVisitors may move one a day.' });
  const { json: { choices } } = await on.http('GET', `/api/entries/${racks.id}/choices/cover`, { cookie: owner });
  assert.equal(choices.find((c: any) => c.value === racks.body.cover.asset).label, 'drying racks');
  assert.deepEqual((await titled('Workshop week')).body, { title: 'Workshop week', opens: null, closes: null, cover: null, summary: 'No dates yet.' });
  const { rows: made } = await on.admin.query('SELECT DISTINCT u.name FROM drafts.edits e JOIN identity."user" u ON u.id = e.actor');
  assert.deepEqual(made, [{ name: 'Ada Example' }]);
  assert.equal((await on.admin.query('SELECT FROM releases.activations')).rowCount, 0);

  // Again, also after someone changed one: nothing is made twice and nobody’s change is undone.
  await save(racks.id, { title: 'Drying racks, again' });
  const now = await rows();
  assert.deepEqual([await add(example), await add(example, first.mark)], [ALREADY, ALREADY]);
  assert.deepEqual(await rows(), now);
});

test('a file that grew brings only what is new, and says where it differs from before', async () => {
  const at = join(work, 'grown'); cpSync(example, at, { recursive: true });
  const m = JSON.parse(readFileSync(join(at, 'content.json'), 'utf8'));
  m.entries[1].fields.summary = 'Thirteen paintings.'; m.entries.push({ from: 'post/150', fields: { title: 'Loose stones' } }); writeFileSync(join(at, 'content.json'), JSON.stringify(m));
  const { text } = await bring(at);
  assert.match(text, /1 exhibition: Loose stones\./); assert.match(text, /3, left as they are with whatever people changed since\. The file says something else now for The pool at night\. Change it in the admin\./);
  assert.match((await titled('The pool at night')).body.summary, /^Twelve/); assert.equal((await titled('Drying racks, again')).revision, 2);
});

test('entries link to each other by where they came from, or by name, in any order and both ways', async () => {
  artists = (await structure(ARTIST)).collection;
  const main = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json.collections;
  await structure({ ...LINK, target: artists, base: (await main()).find((c: any) => c.main).revision });
  const { field } = await structure({ make: 'field', collection: artists, base: 1, label: 'Best known for', type: 'choice', target: 'exhibition', shared: true });
  const said = await describeContent(state.database);
  assert.match(said, /^"site": "quarry-steps"\n\nExhibitions: leave "collection" out\n  title: Title, one line of text\. Every entry needs it$/m); assert.match(said, /  artist: Artist, the "from" or the name of one of the artists/); assert.match(said, new RegExp(`Artists: "collection": "${artists}"`));
  await bring(folder([
    { from: 'post/1', fields: { title: 'Split stone', artist: 'author/wren' } }, { from: 'post/2', fields: { title: 'Second split', artist: 'Moss Example' } }, { from: 'post/3', fields: { title: 'Older', artist: null } },
    { from: 'author/wren', collection: artists, fields: { name: 'Wren Example', [field]: 'post/1' } }, { from: 'author/moss', collection: artists, fields: { name: 'Moss Example', [field]: 'Workshop week' } },
  ]));
  const wren = await titled('Wren Example', artists), moss = await titled('Moss Example', artists), split = await titled('Split stone');
  assert.deepEqual([split.body.artist, (await titled('Second split')).body.artist, wren.body[field], moss.body[field]], [wren.id, moss.id, split.id, (await titled('Workshop week')).id]);
  // From another file, to what an earlier one brought.
  await bring(folder([{ from: 'post/4', fields: { title: 'Third split', artist: 'author/wren' } }]));
  assert.equal((await titled('Third split')).body.artist, wren.id);
});

test('everything that is wrong is listed at once with its entry and line, and nothing is made', async () => {
  const outside = join(work, 'outside.png'); writeFileSync(outside, PNG);
  const at = folder([
    { from: 'a', fields: { title: 'One', subtitle: 'x', opens: '2026-09-05T10:00:00', closes: 'soon', summary: 12 } },
    { from: 'a', fields: { title: 'Two' } }, { fields: { title: 'Three' } }, { from: 'd', fields: { summary: 'No title' } }, { from: 'e', collection: 'news', fields: { title: 'Five' } },
    { from: 'f', fields: { title: 'Two\nlines' } }, { from: 'g', fields: { title: 'Seven', artist: 'Nobody Known' } }, 'eight', { from: 'post/118', collection: artists, fields: { name: 'Moved' } },
    ...['big.jpg', 'moving.gif', 'really.jpg', 'broken.png', 'cut.png', 'gone.png', '../outside.png', 'https://example.test/a.png', 'linked.png'].map((file, i) => ({ from: `p${i}`, fields: { title: `Picture ${i}`, cover: { file: file.includes(':') || file.startsWith('..') ? file : `pictures/${file}` } } })),
    { from: 'q', fields: { title: 'Q', cover: { asset: 'nothing' } } }, { from: 'r', fields: { title: 'R', cover: 'pictures/big.jpg' } }, { from: 's', fields: { title: 'S', summary: 'word '.repeat(40_000) } }, { from: 't', fields: { title: 'T', cover: { file: 'pictures/big.jpg' } } },
  ], { 'pictures/big.jpg': Buffer.concat([Buffer.from('ffd8ff', 'hex'), Buffer.alloc(3_400_000)]), 'pictures/moving.gif': 'GIF89a', 'pictures/really.jpg': PNG, 'pictures/broken.png': 'not a picture', 'pictures/cut.png': PNG.subarray(0, -10) });
  symlinkSync(outside, join(at, 'pictures/linked.png'));
  const before = await rows(), error = await add(at).then(() => assert.fail('it was taken'), e => e as Broken);
  assert.ok(error instanceof Broken); assert.deepEqual(await rows(), before);
  const lines = readFileSync(join(at, 'content.json'), 'utf8').split('\n'), all = error.message;
  for (const says of [
    /entry 1 \(a\): Exhibitions have no field “subtitle”\.\n  To fix it: use one of title, opens, closes, cover, summary, artist/, /entry 1 \(a\): Opens \(opens\) isn’t a date: 2026-09-05T10:00:00\.\n  To fix it: write only the day: "2026-09-05"/, /Closes \(closes\) isn’t a date: soon/, /Description \(summary\) isn’t text/,
    /entry 2 \(a\): It has the same "from" as entry 1/, /entry 3: It needs a "from"/, /entry 4 \(d\): It needs a title/, /entry 5 \(e\): There is no collection “news” here/, /entry 6 \(f\): Title \(title\) has more than one line/, /entry 7 \(g\): Artist \(artist\) names Nobody Known, which is no artist here or in this file/, /entry 8: This isn’t an entry/,
    /entry 9 \(post\/118\): It is here already, among the exhibitions/, /big\.jpg, which is 3\.5 MB\. A picture can be 1 MB\.\n  To fix it: use a smaller copy/, /moving\.gif, which is a kind that can’t be used/, /really\.jpg, which is really a PNG/, /broken\.png, which isn’t a picture, or is damaged/, /cut\.png, which is damaged or cut off/, /gone\.png, which isn’t a file here/, /a file outside this folder/, /names an address.*Wiblet fetches nothing/s, /linked\.png, which is a link/,
    /names the picture nothing, which isn’t here/, /entry 20 \(r\): Cover image \(cover\) isn’t a picture/, /entry 21 \(s\): It is 201 kB, and an entry can be 150 kB/, /entry 22 \(t\).*uses pictures\/big\.jpg too/,
  ]) assert.match(all, says);
  assert.equal(all.match(/To fix it/g)!.length, 25, 'each once'); assert.match(all, /Nothing was changed\.$/);
  const own = all.split('\n').flatMap(l => /content\.json:(\d+): entry \d+ \(p0\): Cover/.exec(l)?.[1] ?? []);
  assert.match(lines[Number(own[0]) - 1]!, /"cover": \{/, 'at its own line, also below others with the same mistakes');
  const sure = folder([{ from: 'x', fields: { title: 'X' } }, { from: 'y', fields: { title: 'Y "from": "z"', opens: 'never' } }]), text = readFileSync(join(sure, 'content.json'), 'utf8').split('\n');
  const { problems } = await add(sure).then(() => assert.fail('it was taken'), e => e as Broken);
  assert.deepEqual(problems.map(p => text[p.line! - 1]!.trim()), ['"opens": "never"']);
  for (const [more, says] of [[{ site: 'elsewhere' }, /This content is for elsewhere, and the site here is Quarry Steps/], [{ format: 2 }, /reads format 1, not 2/], [{ entries: [] }, /There are no entries/], [{ author: 'x' }, /can’t have “author”/]] as const) await assert.rejects(add(folder([{ from: 'x', fields: { title: 'X' } }], {}, more)), says);
  await assert.rejects(add(join(work, 'nowhere')), (e: Error) => e instanceof Broken && /There is no such file/.test(e.message));
});

test('what is allowed but looks wrong is pointed out before anything is made', async () => {
  const at = folder([{ from: 'w1', fields: { title: 'Workshop week', summary: '<p>Hello&nbsp;there</p>' } }, { from: 'w2', fields: { title: 'Shortcode', summary: 'Before [gallery ids="1,2"] after' } }, { from: 'w3', fields: { title: 'Fine [sic]', summary: 'A < B, R&D; 5 > 3' } },
    { from: 'w4', fields: { title: 'Backwards', opens: '2027-05-01', closes: '2027-04-01', cover: { file: 'pictures/dot.png' } } }], { 'pictures/dot.png': PNG });
  const { text } = shown(await add(at));
  assert.match(text, /HTML, which visitors would see as it is written.*: entry 1 \(w1\), Description and entry 2 \(w2\), Description\./); assert.match(text, /Pictures with no "alt".*: entry 4 \(w4\)\./);
  assert.match(text, /Closes before Opens, which has to be put right before it can go out: entry 4 \(w4\)\./); assert.match(text, /The same name as one that is here already.*: entry 1 \(w1\), Workshop week\./);
});

test('an entry that is here is left alone, whatever its file, its field or its picture have become', async () => {
  const at = folder([{ from: 'gone/1', fields: { title: 'Its picture went', cover: { file: 'pictures/a.png', alt: 'A dot' } } }], { 'pictures/a.png': Buffer.concat([PNG, Buffer.from([7])]) });
  await bring(at); rmSync(join(at, 'pictures/a.png'));
  assert.deepEqual(await add(at), ALREADY);
  // Its text changed, a field that isn’t here was added, and a new entry names it by its title in the file.
  const wren = await titled('Wren Example', artists), again = folder([
    { from: 'gone/1', fields: { title: 'Its picture went', cover: { file: 'pictures/a.png' }, subtitle: 'x' } }, { from: 'author/wren', collection: artists, fields: { name: 'Wren Of The Steps' } }, { from: 'gone/2', fields: { title: 'By a changed name', artist: 'Wren Of The Steps' } },
  ]);
  const { text } = await bring(again);
  assert.match(text, /^New drafts\n  1 exhibition: By a changed name\.$/m); assert.doesNotMatch(text, /New pictures/); assert.match(text, /says something else now for Its picture went and Wren Of The Steps\. Change those in the admin/);
  assert.equal((await titled('By a changed name')).body.artist, wren.id);
  const said = await add(again); assert.ok(said.status === 'already'); assert.deepEqual(said.other, ['Its picture went', 'Wren Of The Steps']);
});

test('names that a program could trip over are only names', async () => {
  const odd = ['constructor', '__proto__', 'toString'];
  await bring(folder(odd.map(from => ({ from, fields: { title: `Odd ${from}` } }))));
  for (const from of odd) assert.equal((await titled(`Odd ${from}`)).revision, 1);
  const at = folder([
    { from: 'o1', fields: { title: 'O1', constructor: 'x' } }, { from: 'o2', collection: 'constructor', fields: { title: 'O2' } }, { from: 'o3', fields: { title: 'O3', cover: { asset: 'constructor' } } }, { from: 'o4', fields: { title: 'O4', artist: 'hasOwnProperty' } },
    { from: 'o5', fields: { title: 'O5', cover: { file: 'pictures/a\0b.png' } } }, { from: 'o6', fields: { title: 'O6', cover: { file: `pictures/${'long'.repeat(100)}.png` } } }, { from: 'o7', fields: { title: 'O7', cover: { file: 'content.json/a.png' } } },
    { from: 'o8', fields: { title: 'O8', cover: { file: 'pictures/dot.png', alt: 'A\0B' } } }, { from: 'o9', fields: { title: 'O9 \ud800', '\u001b[31mred': 'x' } }, { from: 'o10', fields: { title: 'O10', cover: { file: 'pictures/dots.png' } } },
  ], { 'pictures/dot.png': PNG });
  writeFileSync(join(at, 'content.json'), `\ufeff${readFileSync(join(at, 'content.json'), 'utf8')}`); // As some programs save it.
  const error = await add(at).then(() => assert.fail('it was taken'), e => e as Broken); assert.ok(error instanceof Broken, String(error));
  for (const says of [/\(o1\): Exhibitions have no field “constructor”/, /\(o2\): There is no collection “constructor”/, /\(o3\).*names the picture constructor, which isn’t here/, /\(o4\).*names hasOwnProperty, which is no artist/, /\(o5\).*give a path from/s, /\(o6\).*names .*can’t be read|\(o6\).*isn’t a file here/,
    /\(o7\).*(isn’t a file here|can’t be read)/, /\(o8\).*"alt" that can’t be stored/, /\(o9\).*character that can’t be stored/, /\(o10\)[^]*The closest file there is dot\.png\./]) assert.match(error.message, says);
  assert.doesNotMatch(error.message, /[\0\x1b]/);
});

test('an owner who may not make or use something hears it before anything is made', async () => {
  const one = [{ from: 'r1', fields: { title: 'R1' } }, { from: 'r2', fields: { title: 'R2' } }], id = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner;
  const { rows: [was] } = await on.admin.query('DELETE FROM drafts.draft_creators WHERE actor = $1 RETURNING *', [id]);
  try {
    const { problems } = await add(folder(one)).then(() => assert.fail('it was taken'), e => e as Broken);
    assert.equal(problems.length, 1, 'said once'); assert.match(problems[0]!.says, /Ada Example, who owns this installation, may not make exhibitions now/);
  } finally { await on.admin.query('INSERT INTO drafts.draft_creators SELECT * FROM json_populate_record(NULL::drafts.draft_creators, $1)', [was]); }
  const picture = { 'pictures/dot.png': Buffer.concat([PNG, Buffer.from([9])]) }, use = (from: string) => folder([{ from, fields: { title: from, cover: { file: 'pictures/dot.png', alt: 'A dot', label: 'Dot nine' } } }], picture);
  await bring(use('r3')); await on.admin.query("DELETE FROM drafts.link_grants g USING drafts.link_targets t WHERE t.label = 'Dot nine' AND g.id = t.id AND g.actor = $1", [id]);
  await assert.rejects(add(use('r4')), /names a picture that is here, and that Ada Example may not use/);
});

test('the code stands for what a name and a file were when it was given', async () => {
  const moss = await titled('Moss Example', artists), wren = await titled('Wren Example', artists), named = folder([{ from: 'c1', fields: { title: 'By name', artist: 'Moss Example' } }]), first = shown(await add(named));
  await save(moss.id, { name: 'Moss Before' }); await save(wren.id, { name: 'Moss Example' });
  const again = await add(named, first.mark); assert.equal(again.status, 'moved', 'the name is someone else’s now');
  await save(wren.id, { name: 'Wren Example' }); await save(moss.id, { name: 'Moss Example' });
  assert.equal((await add(named, first.mark)).status, 'done'); assert.equal((await titled('By name')).body.artist, moss.id);
  // Both pictures are here already, so what it says is the same for either.
  const [a, b] = [Buffer.concat([PNG, Buffer.from([21])]), Buffer.concat([PNG, Buffer.from([22])])];
  await bring(folder([['c2', 'a'], ['c3', 'b']].map(([from, x]) => ({ from, fields: { title: from, cover: { file: `pictures/${x}.png`, alt: 'A dot' } } })), { 'pictures/a.png': a!, 'pictures/b.png': b! }));
  const at = folder([{ from: 'c4', fields: { title: 'Which', cover: { file: 'pictures/x.png', alt: 'A dot' } } }], { 'pictures/x.png': a! }), { mark } = shown(await add(at));
  writeFileSync(join(at, 'pictures/x.png'), b!); assert.equal((await add(at, mark)).status, 'moved');
});

test('an entry that the owner may not use any more, and odd values, are said before', async () => {
  const id = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner, moss = await titled('Moss Example', artists);
  const { rows } = await on.admin.query('DELETE FROM drafts.draft_grants WHERE name = $1 AND actor = $2 RETURNING *', [moss.id, id]);
  try {
    for (const artist of ['author/moss', moss.id]) await assert.rejects(add(folder([{ from: 'u1', fields: { title: 'U1', artist } }])), /Artist \(artist\) names .*(, which is here, and which Ada Example may not use|is no artist here)/);
  } finally { await on.admin.query('INSERT INTO drafts.draft_grants SELECT * FROM json_populate_recordset(NULL::drafts.draft_grants, $1)', [JSON.stringify(rows)]); }
  const odd = { toString: 1 }, { problems } = await add(folder([
    { from: 'u2', collection: odd, fields: { title: 'U2' } }, { from: 'u3', fields: { title: 'U3', cover: { asset: odd } } }, { from: 'u4', fields: { title: 'U4', cover: { file: odd } } }, { from: 'u5', fields: { title: 'U5', opens: '0000-01-01' } }, { from: 'u6', fields: { title: 'U\t6' } },
  ])).then(() => assert.fail('it was taken'), e => e as Broken);
  for (const [i, says] of [/no collection “\{"toString":1\}”/, /isn’t a picture/, /isn’t a picture/, /isn’t a date/, /has a tab/].entries()) assert.match(problems[i]!.says, says);
});

test('a drawing is known by what it is, and nothing makes that slow', async () => {
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>', files = {
    'pictures/a.svg': `<?xml version="1.0"?>\n<!-- Made by a program > -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x" [ <!ENTITY ns "http://www.w3.org/2000/svg"> ]>\n${drawing}`, 'pictures/b.svg': `\ufeff${drawing}`, 'pictures/c.svg': `<!DOCTYPE svg>${drawing}<!-- c -->`, 'pictures/deep.svg': `${'\n'.repeat(3000)}${drawing}`,
  };
  await bring(folder(Object.keys(files).map(file => ({ from: file, fields: { title: file, cover: { file, alt: 'x' } } })), files));
  // It is kept as Media keeps one that is added there, and the ID still says which file it came from.
  const [kept] = (await on.admin.query("SELECT id, src FROM drafts.link_targets WHERE label = 'a' AND src LIKE 'data:image/svg%'")).rows;
  assert.deepEqual([kept.id, Buffer.from(kept.src.split(',')[1], 'base64').toString()], [`p-${createHash('sha256').update(files['pictures/a.svg']).digest('hex').slice(0, 32)}`, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" width="1" height="1"/>']);
  const { problems: [hidden] } = await add(folder([{ from: 'hidden', fields: { title: 'Hidden', cover: { file: 'pictures/h.svg' } } }], { 'pictures/h.svg': drawing.replace('/>', '><script>alert(1)</script></svg>') })).then(() => assert.fail('it was taken'), e => e as Broken);
  assert.match(hidden!.says, /names pictures\/h\.svg, which can’t be used\. This SVG has code in it/);
  const slow = { 'pictures/unclosed.svg': drawing.replace('/>', '><path/>'), 'pictures/d.svg': '<!--'.repeat(200_000), 'pictures/e.svg': `${'<?a?>'.repeat(150_000)}<p>`, 'pictures/f.svg': ' '.repeat(900_000), 'pictures/g.svg': '<!DOCTYPE svg ['.repeat(50_000) }, at = folder([...Object.keys(slow).map(file => ({ from: file, fields: { title: file, cover: { file } } })), ...Array.from({ length: 400 }, (_, i) => ({ from: `m${i}`, fields: { title: `M${i}`, cover: { file: `pictures/missing-${i}.jpg` } } }))], { ...slow, ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`pictures/messing-${i}.jpg`, 'x'])) });
  const from = performance.now(), { problems } = await add(at).then(() => assert.fail('it was taken'), e => e as Broken);
  assert.equal(problems.length, 405); assert.ok(performance.now() - from < 5000, 'no slow way through');
});

test('one that stops half-way leaves nothing behind, and two at once make everything once', async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ from: `many/${i}`, fields: { title: `Many ${i}`, cover: { file: 'pictures/dot.png', alt: 'A dot' } } } as { from: string; fields: Fields })), at = folder(many, { 'pictures/dot.png': Buffer.concat([PNG, Buffer.from([1])]) });
  const { mark } = shown(await add(at)), before = await rows();
  await on.admin.query(`ALTER TABLE drafts.edits ADD CONSTRAINT stop_here CHECK (body ->> 'title' <> 'Many 30') NOT VALID`);
  await assert.rejects(add(at, mark), /stop_here/);
  assert.deepEqual(await rows(), before);
  await on.admin.query('ALTER TABLE drafts.edits DROP CONSTRAINT stop_here');
  const both = await Promise.all([add(at, mark), add(at, mark)]);
  assert.deepEqual(both.map(r => r.status).sort(), ['already', 'done']);
  assert.equal((await entries('exhibition')).filter(e => /^Many \d+$/.test(e.title)).length, 40);
  assert.equal((await on.admin.query("SELECT FROM drafts.link_targets WHERE label = 'dot'")).rowCount, 1, 'one picture, used forty times');
});

test('people go on working, a field that changes meanwhile stops it, and nobody else may do it', async () => {
  const at = folder([{ from: 'late/1', fields: { title: 'Late one' } }]), { mark } = shown(await add(at)), holder = await on.admin.connect(), racks = await titled('Drying racks, again');
  try {
    await holder.query('BEGIN'); await holder.query('SELECT pg_advisory_xact_lock(drafts.structure_turn($1))', [SITE]);
    const doing = add(at, mark);
    assert.equal(await Promise.race([doing, new Promise(ok => setTimeout(ok, 500, 'waits'))]), 'waits');
    await save(racks.id, { summary: 'Still writing.' });
    await holder.query('COMMIT'); assert.equal((await doing).status, 'done');
  } finally { holder.release(); }
  const pool = draftsPool(state.database);
  try { await assert.rejects(pool.query('SELECT FROM brought_entries'), /permission denied/); } finally { await pool.end(); }
  assert.equal((await on.http('POST', '/api/content', { cookie: owner, body: {} })).status, 404);
  await assert.rejects(on.admin.query('DELETE FROM drafts.brought_entries'), /only added to/);

  // A colleague who could use every picture gets the new ones, and an update of the project leaves all of it alone.
  await addColleague(state.database, state.secret, SITE, kit);
  await bring(folder([{ from: 'late/2', fields: { title: 'Late two', cover: { file: 'pictures/dot.png', label: 'A very small dot' } } }], { 'pictures/dot.png': Buffer.concat([PNG, Buffer.from([2])]) }));
  const { rows: [{ n }] } = await on.admin.query("SELECT count(*)::int AS n FROM drafts.link_grants g JOIN drafts.link_targets t USING (site, kind, id) WHERE t.label = 'A very small dot'");
  assert.equal(n, 2);
  const next = join(work, 'next'); cpSync(quarry, next, { recursive: true }); const m = JSON.parse(readFileSync(join(next, 'wiblet.json'), 'utf8').replace('"Opens"', '"Opening day"'));
  m.schema.fields.push({ id: 'room', label: 'Room', type: 'choice', records: 'rooms' }); m.records = { rooms: [] }; writeFileSync(join(next, 'wiblet.json'), JSON.stringify(m)); // A list with nothing in it yet.
  const f = JSON.parse(readFileSync(join(next, 'fixtures.json'), 'utf8')); for (const x of Object.values<any>(f)) x.room = null; writeFileSync(join(next, 'fixtures.json'), JSON.stringify(f));
  const plan = await updateSite(state.database, next); assert.ok('mark' in plan);
  assert.doesNotMatch(JSON.stringify(plan), /Not in the project any more/, 'pictures that came with content never were');
  assert.equal((await updateSite(state.database, next, { agreed: plan.mark })).status, 'done');
  await assert.rejects(add(folder([{ from: 'late/3', fields: { title: 'Late three', room: 'attic' } }])), /names attic, which isn’t in rooms\.\n  To fix it: leave it out\. That list has nothing in it/);
  assert.match(await describeContent(state.database), /^  room: Room, nothing yet, because its list is empty$/m);
  assert.equal((await titled('Late two')).revision, 1); assert.deepEqual(await add(example), ALREADY);
  await assert.rejects(add(folder([{ from: 'x', fields: { title: 'X', cover: { file: 'pictures/none.png' } } }])), (e: Error) => e instanceof Stop);
});

test('what comes in reaches everyone an owner gave a job, and nobody whose access was taken away', async () => {
  const accounts = identityPool(state.database), ids: string[] = [];
  try { for (const n of ['Di', 'Eli', 'Finn']) ids.push(await addPerson(accounts, state.secret, { name: `${n} Example`, email: `${n.toLowerCase()}@example.test`, password: 'synthetic password 5' })); } finally { await accounts.end(); }
  const [di, eli, finn] = ids as [string, string, string], { rows: [{ boss }] } = await on.admin.query('SELECT owner AS boss FROM installation.installation');
  const give = (who: string, ...jobs: string[]) => on.admin.query('SELECT drafts.give_jobs($1, $2, $3::text[], $4)', [SITE, who, jobs, boss]);
  await give(di, 'editor'); await give(eli, 'reviewer'); await give(finn, 'editor'); await give(finn);
  await bring(folder([{ from: 'jobs/1', fields: { title: 'For everyone here', cover: { file: 'pictures/dot.png', alt: 'A dot', label: 'Dot for everyone' }, artist: 'jobs/2' } }, { from: 'jobs/2', collection: artists, fields: { name: 'Isla Of The Steps' } }], { 'pictures/dot.png': Buffer.concat([PNG, Buffer.from([4])]) }));
  const show = await titled('For everyone here'), artist = await titled('Isla Of The Steps', artists);
  /** What someone may do with each entry, how many of its fields they may read, and whether they may use the picture. */
  const has = async (who: string) => (await on.admin.query(`SELECT array_agg(x ORDER BY x) AS all FROM (SELECT g.action || ' ' || CASE g.name WHEN $2 THEN 'show' ELSE 'artist' END || ' ' || count(*) AS x FROM drafts.draft_grants g WHERE g.actor = $1 AND g.name IN ($2, $3) GROUP BY g.action, g.name
    UNION ALL SELECT 'picture' FROM drafts.link_grants g JOIN drafts.link_targets t USING (site, kind, id) WHERE g.actor = $1 AND t.label = 'Dot for everyone') all_of_it`, [who, show.id, artist.id])).rows[0].all;
  const fields = Object.keys(show.body).length, its = Object.keys(artist.body).length;
  assert.deepEqual(await has(di), ['picture', `read artist ${its}`, `read show ${fields}`, `save artist ${its}`, `save show ${fields}`]);
  assert.deepEqual([await has(eli), await has(finn)], [['picture', `read artist ${its}`, `read show ${fields}`], null]);
});

test('a file brings none of the site’s own pages, menus and settings, and isn’t told of them', async () => {
  const { rows: [{ id }] } = await on.admin.query('SELECT owner AS id FROM installation.installation');
  await on.admin.query('SELECT drafts.put_parts($1, $2, $3::jsonb)', [SITE, id, JSON.stringify({ pages: { fields: [], templates: [{ id: 'plain', label: 'Plain', fields: [] }], start: [{ id: 'about', path: '/about', title: 'About', template: 'plain', values: {} }] } })]);
  assert.doesNotMatch(await describeContent(state.database), /site_pages|page_path/);
  await assert.rejects(add(folder([{ from: 'a page', collection: 'site_pages', fields: { page_title: 'Contact' } }])), (e: Error) => e instanceof Broken && /There is no collection “site_pages” here/.test(JSON.stringify(e.problems)) && !/use one of[^"]*site_/.test(JSON.stringify(e.problems)));
});

test('a file can’t fill in what an owner put away, and is told to have it brought back', async () => {
  const revision = async (what: string) => Number((await on.admin.query('SELECT revision FROM drafts.newest($1, $2)', [SITE, what])).rows[0].revision);
  const refused = (one: object, says: RegExp) => assert.rejects(add(folder([one])), (e: Error) => e instanceof Broken && says.test(JSON.stringify(e.problems)));
  const { field } = await structure({ make: 'field', collection: 'exhibition', base: await revision('exhibition'), label: 'Season', type: 'text', shared: true });
  await structure({ make: 'away', collection: 'exhibition', base: await revision('exhibition'), field });
  await refused({ from: 'away/1', fields: { title: 'In spring', [field]: 'Spring' } }, /Season \(season\) was put away here.*bring it back under Collections and fields first, or leave it out/);
  const known = { from: 'away/3', collection: artists, fields: { name: 'Known Before' } }; await bring(folder([known]));
  await structure({ make: 'away', collection: artists, base: await revision(artists), links: ['artist'] });
  await add(folder([known])); // The same file again changes nothing, so it isn’t in the way.
  await refused({ from: 'away/2', collection: artists, fields: { name: 'Someone' } }, /Artists were put away here/);
  assert.doesNotMatch(await describeContent(state.database), /season|Artists/i);
  await structure({ make: 'back', collection: artists, base: await revision(artists) });
  await structure({ make: 'back', collection: 'exhibition', base: await revision('exhibition'), field });
  await bring(folder([{ from: 'away/1', fields: { title: 'In spring', [field]: 'Spring' } }]));
  assert.equal((await titled('In spring')).body[field], 'Spring');
});

test('a film comes in by its ordinary address, and a document says how it gets here instead', async () => {
  const base = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: any) => c.id === 'exhibition').revision;
  const add = async (label: string, type: string) => (await structure({ make: 'field', collection: 'exhibition', base: await base(), label, type, shared: true })).field, clip = await add('Clip', 'video'), sheet = await add('Sheet', 'document');
  const of = (from: string, fields: Fields) => ({ from, fields: { title: from, ...fields } });
  const { text } = await bring(folder([of('With a film', { [clip]: { address: 'https://youtu.be/abc_DEF-123?si=x', title: ' Round the yard ' } }), of('Without words', { [clip]: { address: 'vimeo.com/76979871' } })]));
  assert.match(text, /Films with no "title", which visitors get in their place/); assert.deepEqual((await titled('With a film')).body[clip], { from: 'youtube', id: 'abc_DEF-123', title: 'Round the yard' });
  assert.deepEqual((await titled('Without words')).body[clip], { from: 'vimeo', id: '76979871', title: '' });
  const wrong = await addContent(state.database, folder([of('Elsewhere', { [clip]: { address: 'https://example.test/film', title: 'x' } }), of('A list', { [clip]: { address: 'https://www.youtube.com/playlist?list=x', title: 'x' } }), of('Plain', { [clip]: 'https://vimeo.com/1' }), of('Paper', { [sheet]: 'prices.pdf' })])).then(() => '', (e: Error) => e.message);
  for (const says of [/isn’t a film/, /That is a list of films/, /is a document, and those don’t come from a file of content/, /Add the document in Media/]) assert.match(wrong, says);
  assert.match(await describeContent(state.database), /Clip, \{ "address", "title" \}|Clip.*address/);
});
