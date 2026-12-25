import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addColleague } from '../src/colleague.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// Collections over HTTP, on an installation with an imported site, for its owner and an invented second person.
const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, owner: string, other: string, tides: string, field: string, iris: string;
const get = (cookie: string | undefined, path: string) => on.http('GET', path, { cookie }), post = (cookie: string | undefined, path: string, body: unknown) => on.http('POST', path, { cookie, body });
const change = async (cookie: string, operationId: unknown, asked: unknown) => (await post(cookie, '/api/schema', { operationId, change: asked })).json;
const ARTIST = { make: 'collection', label: 'Sculptor', plural: 'Sculptors', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' };
before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await post(undefined, '/api/claim', { code: await newClaimCode(state.database), ...ada })).status, 201);
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  owner = await on.signIn(ada);
  tides = (await post(owner, '/api/exhibitions', { title: 'Tides', operationId: 'tides' })).json.id;
  await addColleague(state.database, state.secret, 'ninefold-yard', kit); other = await on.signIn(kit);
});
after(async () => { await on?.stop(); stopDatabase(); });

test('the owner makes a collection, adds an entry and links to it, with nothing restarted', async () => {
  assert.deepEqual(await change(owner, 'make', ARTIST), { status: 'saved', collection: 'sculptor', revision: 1 });
  const made = await change(owner, 'link', { make: 'field', collection: 'exhibition', base: 1, label: 'Carved by', type: 'choice', target: 'sculptor', shared: true });
  assert.equal(made.status, 'saved'); field = made.field;
  const first = await post(owner, '/api/collections/sculptor/entries', { title: ' Iris Calloway ', operationId: 'iris' });
  assert.deepEqual([first.status, first.json.title], [201, 'Iris Calloway']); iris = first.json.id;
  assert.deepEqual((await post(owner, '/api/collections/sculptor/entries', { title: 'Iris Calloway', operationId: 'iris' })).json, first.json);
  assert.equal((await post(owner, '/api/exhibitions', { title: 'Iris Calloway', operationId: 'iris' })).status, 409, 'not as an exhibition');
  assert.deepEqual((await get(other, '/api/collections/sculptor/entries')).json, { entries: [{ id: iris, title: 'Iris Calloway' }] });
  assert.deepEqual((await get(owner, '/api/exhibitions')).json, { entries: [{ id: tides, title: 'Tides' }] }, 'it is no exhibition');
  assert.deepEqual((await get(owner, '/api/exhibitions')).json, (await get(owner, '/api/collections/exhibition/entries')).json);

  // The same entry at both addresses.
  const { draft } = (await get(other, `/api/entries/${tides}/draft`)).json;
  assert.deepEqual((await get(other, `/api/exhibitions/${tides}/draft`)).json.draft, draft);
  assert.equal(draft.body[field], null);
  assert.deepEqual((await get(other, `/api/entries/${tides}/choices/${field}`)).json, { status: 'ok', choices: [{ value: iris, label: 'Iris Calloway' }] });
  assert.deepEqual((await post(other, `/api/entries/${tides}/draft`, { draftId: tides, operationId: 'pick', baseRevision: draft.revision, body: { ...draft.body, [field]: iris } })).json, { status: 'saved', revision: draft.revision + 1 });
  assert.deepEqual((await get(other, `/api/entries/${iris}/uses`)).json, { status: 'ok', uses: [{ id: tides, collection: 'exhibition', field, title: 'Tides' }] });
  assert.deepEqual((await get(owner, '/api/installation')).json.collections.map((c: any) => [c.plural, c.entries]), [['Exhibitions', 1], ['Sculptors', 1]]);
  const [byOwner, byOther] = await Promise.all([owner, other].map(async c => (await get(c, '/api/collections/exhibition/changes')).json.changes[tides]));
  assert.match(byOwner.at, /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/); assert.deepEqual([byOwner.mine, byOther.mine, byOther.at], [undefined, true, byOwner.at]);
  assert.ok(byOwner.by && byOwner.by === byOther.by);
  assert.deepEqual((await get(owner, `/api/entries/${iris}/activity`)).json.activity.map((a: any) => a.what), ['saved']);
});

test('someone who isn’t the owner gets their own view, and changes nothing', async () => {
  const mine = (await get(owner, '/api/schema')).json, theirs = (await get(other, '/api/schema')).json;
  assert.deepEqual([mine.mayChange, theirs.mayChange], [true, false]);
  assert.deepEqual(theirs.collections.map((c: any) => [c.id, c.mayAdd, c.fields.length]), [['exhibition', true, 8], ['sculptor', true, 1]]);
  for (const word of ['revision', 'shared', 'owner', 'keptBy']) assert.ok(!JSON.stringify(theirs).includes(`"${word}"`), word);
  assert.deepEqual(await change(other, 'mine', ARTIST), { status: 'denied' });
  assert.deepEqual((await get(other, '/api/schema')).json, theirs);
  await change(owner, 'secret', { make: 'collection', label: 'Donor', plural: 'Donors', nameLabel: 'Name', seenBy: 'owners', keptBy: 'owners' });
  const donor = (await post(owner, '/api/collections/donor/entries', { title: 'Private', operationId: 'd' })).json.id;
  assert.deepEqual((await get(other, '/api/schema')).json, theirs, 'not even the mark changes');
  // One answer for hidden and for absent, wherever they ask.
  for (const [hidden, absent] of [['collections/donor/entries', 'collections/nothing/entries'], [`entries/${donor}/draft`, 'entries/nothing/draft'], [`entries/${donor}/uses`, 'entries/nothing/uses'], ['collections/donor/changes', 'collections/nothing/changes'], [`entries/${donor}/choices/name`, 'entries/nothing/choices/name']]) {
    const [a, b] = await Promise.all([get(other, `/api/${hidden}`), get(other, `/api/${absent}`)]);
    assert.deepEqual([a.status, a.text], [b.status, b.text], hidden);
  }
  assert.deepEqual([(await post(other, '/api/collections/donor/entries', { title: 'x', operationId: 'x' })).status, (await post(other, '/api/collections/nothing/entries', { title: 'x', operationId: 'x' })).status], [403, 403]);
});

test('what can never be done gets a final answer, and nobody signed out gets any', async () => {
  for (const [path, body] of [['/api/schema', undefined], ['/api/schema', {}], ['/api/collections/sculptor/entries', undefined], ['/api/collections/sculptor/changes', undefined], ['/api/collections/sculptor/entries', {}], [`/api/entries/${iris}/uses`, undefined]] as const)
    assert.equal((body ? await post(undefined, path, body) : await get(undefined, path)).status, 401, path);
  assert.equal((await on.http('POST', '/api/schema', { cookie: owner, body: {}, origin: 'http://elsewhere.test' })).status, 403);
  for (const asked of [null, 7, [], { ...ARTIST, label: 'a\0b' }, { ...ARTIST, label: 'a\ud800' }]) assert.deepEqual(await change(owner, 'odd', asked), { status: 'invalid' }, JSON.stringify(asked));
  assert.deepEqual(await change(owner, '', ARTIST), { status: 'invalid' }); assert.deepEqual(await change(owner, 7, ARTIST), { status: 'invalid' });
  assert.deepEqual((await change(owner, 'odd', { ...ARTIST, label: '\u200b' })).issues, { label: 'Give this a name.' }, 'nobody could see that one');
  assert.deepEqual((await on.http('POST', '/api/schema', { cookie: owner, body: '{' })).json, { status: 'invalid' });
  assert.deepEqual((await on.http('POST', '/api/schema', { cookie: owner, body: `{"operationId":"deep","change":{"make":${'['.repeat(5000)}${']'.repeat(5000)}}}` })).json, { status: 'invalid' });
  assert.deepEqual([(await post(owner, '/api/collections/sculptor/entries', { title: ' ', operationId: 'x' })).json, (await post(owner, '/api/collections/sculptor/entries', { title: 'x' })).json], [{ error: 'title' }, { error: 'operation' }]);
});
