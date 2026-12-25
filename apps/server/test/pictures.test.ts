import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { inspect, LARGEST } from '../src/pictures.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { dataUrl, jpeg, png, webp } from './picture-kit.ts';

// Pictures over HTTP, on an installation with an imported site. Ada owns it. Kit may create, and later only looks.
const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-pictures-')), 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { email: 'kit@example.test', password: 'synthetic password 2' }, SITE = 'ninefold-yard';
const gallery = fileURLToPath(new URL('../../../projects/gallery', import.meta.url));
let state: Installation, on: Running, owner: string, other: string, tides: string, kitId: string;
const get = (cookie: string | undefined, path: string) => on.http('GET', path, { cookie }), post = (cookie: string | undefined, path: string, body: unknown, more: object = {}) => on.http('POST', path, { cookie, body, ...more });
const add = (cookie: string | undefined, operationId: string, body: Buffer | string, name = 'Harbour', more: object = {}) =>
  post(cookie, `/api/pictures?${new URLSearchParams({ name, operationId })}`, body, { 'content-type': 'application/octet-stream', ...more });
const pictures = async (cookie: string) => (await get(cookie, '/api/pictures')).json.pictures as any[];
before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await post(undefined, '/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  await importSite(state.database, gallery);
  owner = await on.signIn(ada);
  tides = (await post(owner, '/api/exhibitions', { title: 'Tides', operationId: 'tides' })).json.id;
  await addColleague(state.database, state.secret, SITE, kit); other = await on.signIn(kit);
  kitId = (await on.admin.query('SELECT id FROM identity."user" WHERE email = $1', [kit.email])).rows[0].id;
});
after(async () => { await on?.stop(); stopDatabase(); });

test('what a file is and how large comes from its own bytes', () => {
  assert.deepEqual(inspect(png(1200, 800)), { type: 'image/png', width: 1200, height: 800 });
  assert.deepEqual(inspect(jpeg(4032, 3024)), { type: 'image/jpeg', width: 4032, height: 3024 }, 'not the small picture inside its details');
  assert.deepEqual(inspect(jpeg(640, 480, 0xc2)), { type: 'image/jpeg', width: 640, height: 480 }, 'a progressive one');
  for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) assert.deepEqual(inspect(webp(kind, 2400, 1601)), { type: 'image/webp', width: 2400, height: 1601 }, kind);
  assert.deepEqual([inspect(png(10_000, 5000)), inspect(png(10_000, 5001)), inspect(webp('VP8X', 16_000, 16_000))], [{ type: 'image/png', width: 10_000, height: 5000 }, 'pixels', 'pixels']);
  for (const whole of [png(4, 3), jpeg(4, 3), webp('VP8 ', 4, 3), webp('VP8X', 4, 3)]) for (const cut of [13, 20, whole.length - 1]) assert.equal(inspect(whole.subarray(0, cut)), 'damaged', `${cut}`);
  assert.equal(inspect(png(0, 3)), 'damaged');
  assert.deepEqual([Buffer.from('MZ\x90\0 a program'), Buffer.from('<html><script>'), Buffer.from('GIF89a'), Buffer.alloc(0)].map(inspect), ['kind', 'kind', 'kind', 'kind']);
  assert.equal(inspect(Buffer.from('\ufeff<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), 'svg');
});

test('a picture is added once, read back as it came, and listed for everyone who uses the site’s pictures', async () => {
  const file = png(40, 30), made = await add(other, 'one', file, ' Harbour ');
  assert.deepEqual([made.status, made.json.label], [201, 'Harbour']); const { id } = made.json;
  assert.deepEqual([(await add(other, 'one', file)).json, (await Promise.all([add(other, 'one', file), add(other, 'one', file)])).map(r => r.json)], [made.json, [made.json, made.json]]);
  assert.deepEqual([(await add(other, 'one', png(40, 31))).status, (await add(other, 'one', file, 'Port')).json], [409, { error: 'mismatch' }]);
  const two = await Promise.all([add(owner, 'two', file, 'Twice'), add(owner, 'two', file, 'Twice')]);
  assert.deepEqual([two.map(r => r.status), two[0]!.json], [[201, 201], two[1]!.json]);
  const said = await get(owner, `/api/pictures/${id}`);
  assert.deepEqual([said.json, said.headers['content-type']], [{ id, label: 'Harbour', src: dataUrl(file) }, 'application/json'], 'never the file itself, which a browser could open');
  const one = (await pictures(owner)).find(p => p.id === id);
  assert.deepEqual({ ...one, at: '' }, { id, label: 'Harbour', revision: 0, credit: '', alt: '', type: 'image/png', width: 40, height: 30, bytes: file.length, at: '', by: 'Kit Example', uses: [] });
  assert.equal((await pictures(owner)).length, (await pictures(other)).length);
  assert.ok(!(await get(owner, '/api/pictures')).text.includes('base64'));
  // In a draft, and then in the list of where it is used.
  const { draft } = (await get(other, `/api/entries/${tides}/draft`)).json;
  assert.equal((await post(other, `/api/entries/${tides}/draft`, { draftId: tides, operationId: 'pick', baseRevision: draft.revision, body: { ...draft.body, cover: { asset: id, alt: 'Boats.' } } })).json.status, 'saved');
  assert.deepEqual((await pictures(owner)).find(p => p.id === id).uses, [{ id: tides, collection: 'exhibition', field: 'cover', title: 'Tides' }]);
});

test('what isn’t a picture, or is too large, is refused in words, and nothing is kept', async () => {
  const count = async () => (await on.admin.query('SELECT count(*)::int AS n FROM link_targets')).rows[0].n, before = await count();
  const refused = async (body: Buffer | string, name?: string) => { const r = await add(owner, 'no', body, name); assert.equal(typeof r.json.message, 'string', r.text); return [r.status, r.json.error]; };
  assert.deepEqual(await refused(Buffer.from('MZ\x90\0'), 'holiday.png'), [422, 'kind'], 'its name says nothing');
  assert.deepEqual(await refused(png(4, 3).subarray(0, 40)), [422, 'damaged']);
  assert.deepEqual(await refused(png(10_000, 10_000)), [422, 'pixels']);
  const most = LARGEST - png(4, 3, { padding: 1 }).length + 1;
  assert.deepEqual(await refused(png(4, 3, { padding: most + 1 })), [413, 'too-large']);
  assert.deepEqual(await refused(Buffer.alloc(5_000_000, 7)), [413, 'too-large'], 'with an answer, and not a broken connection');
  for (const name of ['', '  ', '\u200b', 'a\nb', 'x'.repeat(201)]) assert.deepEqual(await refused(png(4, 3), name), [422, 'name']);
  assert.deepEqual((await add(owner, '', png(4, 3))).json, { error: 'operation' }); assert.equal((await post(owner, '/api/pictures', png(4, 3))).status, 422);
  assert.equal(await count(), before);
  assert.equal((await add(owner, 'largest', png(4, 3, { padding: most }))).status, 201);
});

test('an SVG is added as the drawing alone, and one with code in it is refused', async () => {
  const file = (inside: string) => `<?xml version="1.0"?><!-- made by a program --><svg xmlns="http://www.w3.org/2000/svg" xmlns:i="i" viewBox="0 0 30 20">${inside}</svg>`, mark = file('<metadata>Ada’s computer</metadata><path i:name="Hill" d="M0 20L15 0L30 20Z"/>');
  const { status, json: { id, ...said } } = await add(owner, 'mark', mark, 'Mark'), again = await add(owner, 'mark', mark, 'Mark');
  assert.deepEqual([status, said, again.json], [201, { label: 'Mark' }, { id, ...said }], 'the same request again gets the same one');
  const src = (await get(owner, `/api/pictures/${id}`)).json.src as string, kept = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" width="30" height="20"><path d="M0 20L15 0L30 20Z"/></svg>';
  assert.equal(src, `data:image/svg+xml;base64,${Buffer.from(kept).toString('base64')}`);
  const one = (await pictures(owner)).find(p => p.id === id);
  assert.deepEqual([one.type, one.width, one.height, one.bytes], ['image/svg+xml', 30, 20, kept.length]);
  assert.equal((await add(owner, 'words', file('<text x="1">Hill</text>'), 'Words')).json.words, true);
  assert.equal((await add(owner, 'wide', Buffer.from(`\ufeff${file('')}`, 'utf16le'))).json.error, 'svg-encoding');
  // More than a picture may have, and nearly all of it is what the program left behind.
  assert.equal((await add(owner, 'left', file(`<metadata>${'x'.repeat(2_000_000)}</metadata><path d="M0 0"/>`), 'Left')).status, 201);
  const refused = async (body: string) => { const r = await add(owner, 'no', body, 'x'); assert.match(r.json.message, /^[A-Z].*\.$/); return [r.status, r.json.error]; };
  assert.deepEqual([await refused(file('<script>alert(1)</script>')), await refused(file('<image href="https://elsewhere.example/x.png"/>')), await refused(file('<g>')), await refused(`<html>${file('')}</html>`), await refused(file(`<text>${'x'.repeat(1_100_000)}</text>`)), await refused(file(`<metadata>${'x'.repeat(4_100_000)}</metadata>`))],
    [[422, 'svg-code'], [422, 'svg-outside'], [422, 'svg-damaged'], [422, 'kind'], [413, 'too-large'], [413, 'too-large']]);
});

test('words are corrected for everyone, and an old answer never undoes a newer one', async () => {
  const id = (await pictures(owner)).find(p => p.label === 'Kite over a field').id, words = { label: 'Kite at dusk', credit: 'Iris Calloway', alt: 'A red kite.' }, to = (cookie: string, body: unknown, at = id) => post(cookie, `/api/pictures/${at}`, body);
  assert.deepEqual((await to(other, { base: 0, ...words })).json, { status: 'saved', revision: 1 });
  assert.deepEqual((await to(owner, { base: 0, ...words, label: 'Kite' })).json, { status: 'stale' });
  const now = (await pictures(owner)).find(p => p.id === id);
  assert.deepEqual([now.label, now.credit, now.alt, now.revision, now.type, 'width' in now], ['Kite at dusk', 'Iris Calloway', 'A red kite.', 1, 'image/svg+xml', false]);
  assert.ok((await get(owner, `/api/entries/${tides}/choices/cover`)).json.choices.some((c: any) => c.value === id && c.label === 'Kite at dusk'));
  assert.deepEqual((await to(owner, { base: 1, ...words, label: ' ' })).json, { status: 'invalid', issues: { label: 'Give this a name.' } });
  for (const odd of [null, {}, { base: 1, label: 'x' }, { base: 1, ...words, src: 'data:image/png;base64,' }, { base: '1', ...words }, { base: 1, ...words, alt: 'a\0b' }]) assert.deepEqual((await to(owner, odd)).json, { status: 'invalid' }, JSON.stringify(odd));
  assert.deepEqual((await to(owner, { base: 0, ...words }, 'nothing')).json, { status: 'denied' });
});

test('someone who only looks, an agent and nobody signed in can add nothing and learn nothing', async () => {
  const [first] = (await pictures(owner)).filter(p => p.by === 'Kit Example');
  // An agent has a token, and no address here takes one.
  const agent = await post(owner, '/api/agents', { client: 'Example agent', draftId: tides, fields: ['title'] }), bearer = { authorization: `Bearer ${agent.json.token}` };
  for (const more of [{}, bearer]) assert.deepEqual([(await on.http('GET', '/api/pictures', more)).status, (await on.http('GET', `/api/pictures/${first.id}`, more)).status, (await add(undefined, 'x', png(4, 3), 'x', more)).status, (await on.http('POST', `/api/pictures/${first.id}`, { body: {}, ...more })).status], [401, 401, 401, 401]);
  assert.equal((await add(owner, 'x', png(4, 3), 'x', { origin: 'http://elsewhere.test' })).status, 403);
  await on.admin.query('DELETE FROM draft_creators WHERE actor = $1', [kitId]);
  assert.deepEqual([(await add(other, 'late', png(4, 3))).status, (await get(other, '/api/pictures')).json.mayAdd, (await get(owner, '/api/pictures')).json.mayAdd], [403, false, true]);
  assert.deepEqual((await post(other, `/api/pictures/${first.id}`, { base: 0, label: 'x', credit: '', alt: '' })).json, { status: 'denied' });
  assert.equal((await get(other, `/api/pictures/${first.id}`)).status, 200, 'and still sees it');
  // One answer for hidden and for absent.
  await on.admin.query('DELETE FROM link_grants WHERE actor = $1 AND id = $2', [kitId, first.id]);
  const [hidden, absent] = [await get(other, `/api/pictures/${first.id}`), await get(other, '/api/pictures/nothing')];
  assert.deepEqual([hidden.status, hidden.text], [404, absent.text]);
  assert.ok(!(await get(other, '/api/pictures')).text.includes(first.id));
  for (const path of ['/api/pictures/', '/api/pictures/a/b', '/api/pictures/..%2f']) assert.equal((await get(owner, path)).status, 404, path);
});
