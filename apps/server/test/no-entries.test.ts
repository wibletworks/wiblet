import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { newPeer, peerFile } from '../../bridge/src/folder.ts';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLEAGUE } from '../src/checkout.ts';
import { addContent, CONTENT, describeContent } from '../src/content.ts';
import { importSite } from '../src/import.ts';
import { keepInstallation, newClaimCode, type Installation } from '../src/installation.ts';
import { load, sound, worthALook } from '../src/project.ts';
import { updateSite } from '../src/update.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// A project that has neither "schema" nor "fixtures": docs/reference/project-files.md
const work = mkdtempSync(join(tmpdir(), 'wiblet-none-')), at = join(work), entry = join(work, 'main.ts'), builds = join(work, 'designs');
const manifest = { format: 1, id: 'lamp', name: 'The Lamp', template: 'site.tsx' }, put = (more: object = {}) => writeFileSync(join(at, 'wiblet.json'), JSON.stringify({ ...manifest, ...more }));
const page = (body: string, pages = '') => writeFileSync(join(at, 'site.tsx'), `import { collection, entryPages, page, site, text, useEntries } from 'wiblet';
const Home = () => <h1>${body}</h1>;
export const { parts, pages, render } = site({ layout: ({ children }: { children?: any }) => <html><head><title>Lamp</title></head><body>{children}</body></html>, pages: [page('home', '/', 'Home', Home)${pages}] });`);
let state: Installation, on: Running, owner: string;
before(async () => {
  writeFileSync(entry, ''); put(); page("{text('lead', 'Lit at six.')}");
  state = await bare(); on = await run(state, entry);
  const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
});
after(async () => { await on?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });
const main = async () => (await on.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: { main?: true }) => c.main);
const update = async () => { const said = await updateSite(state.database, at, { builds }); assert.ok('plan' in said, said.status); assert.deepEqual(said.plan.refused, []); assert.equal((await updateSite(state.database, at, { builds, agreed: said.mark })).status, 'done'); return said.plan; };

test('it is sound with one page and nothing else, and what is wrong is still found', async () => {
  const p = await sound(at);
  assert.deepEqual([p.pages, p.schema.none, p.schema.plural], [['/'], true, 'Site entries']);
  assert.deepEqual(await worthALook(p), []);
  page('{(null as any).x}'); await assert.rejects(sound(at), /site\.tsx:2/);
  page("{text('lead', 'Lit at six.')}");
});

test('a page or a list of entries that nobody could ever make is told', async () => {
  page("{text('lead', 'Lit at six.')}", ", entryPages('/news', ({ entry }) => <h1>{entry.title}</h1>)");
  await assert.rejects(sound(at), /There is a page for each entry, under \/news, and wiblet\.json says nothing[^]*\{ of: collection\('event'\) \}/);
  page("{text('lead', 'Lit at six.')}{useEntries().map(e => <i key={e.id}>{e.title}</i>)}");
  assert.deepEqual((await worthALook(await sound(at))).map(w => w.says), ['A list of entries is on a page, and wiblet.json says nothing of what an entry is, so it stays empty.']);
  // Names that anyone would use are free.
  page("{text('title', 'The lamp')}{useEntries(collection('entry')).map(e => <i key={e.id}>{e.title} {e.text('name')}</i>)}");
  assert.deepEqual(await worthALook(await sound(at)), []);
  page("{text('lead', 'Lit at six.')}");
});

test('without entries no other project is any different: its digest has nothing new in it', async () => {
  const schema = { label: 'Lamp', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }] };
  writeFileSync(join(at, 'fixtures.json'), '{ "one": { "title": "One" } }'); put({ schema, fixtures: 'fixtures.json' });
  assert.ok(!('none' in (await load(at)).schema)); put();
});

test('an installation says so until the project has entries of its own, and then they take that place', async () => {
  await importSite(state.database, at);
  const [one] = [await main()]; assert.deepEqual([one.plural, one.unused], ['Site entries', true]);
  // Nobody can make the first, as no page would show it and it could never go again. An agent with a key to the whole site isn’t told of it.
  const place = one.id as string, post = (path: string, body: object, as: object = { cookie: owner }) => on.http('POST', path, { body, ...as });
  const { token } = (await post('/api/agents', { client: 'Example agent', reach: { whole: true, saves: true, adds: true, private: false }, hours: 1 })).json, bot = { origin: null, authorization: `Bearer ${token}` };
  const told = async () => (await post('/api/agent/site', {}, bot)).json.collections as { id: string; mayAdd: boolean }[], lists = async () => (await told()).filter(c => c.mayAdd).map(c => c.id);
  assert.equal(await post(`/api/collections/${place}/entries`, { title: 'Stray', operationId: 'stray-1', values: {} }).then(r => r.status), 403);
  assert.deepEqual((await told()).map(c => c.id), ['site_pages'], 'all that it is told of'); assert.deepEqual(await lists(), ['site_pages']); const refused = await post('/api/agent/entries/create', { collection: place, operationId: randomUUID(), title: 'Stray', fields: {} }, bot);
  assert.equal(refused.json.status, 'denied'); assert.equal((await main()).unused, true);
  const found = async (collection: string) => (await post('/api/agent/entries', { collection }, bot)).text; assert.equal(await found(place), await found('nowhere'), 'like one that isn’t there'); assert.match(await found(place), /"denied"/);
  assert.doesNotMatch(await describeContent(state.database), /Site entries/); assert.match(await describeContent(state.database), /There is no collection to put anything in: have an owner make a collection first, or bring one back that is put away, under Settings, Collections and fields\./);
  const folder = join(work, 'content'); mkdirSync(folder); writeFileSync(join(folder, CONTENT), JSON.stringify({ format: 1, site: 'lamp', entries: [{ from: 'a/1', fields: { entry_title: 'Stray' } }] }));
  await assert.rejects(addContent(state.database, folder), /says nothing of entries, so it has no collection of its own[^]*have an owner make a collection first/);
  put({ schema: { label: 'Lamp', titleField: 'entry_title', fields: [{ id: 'entry_title', label: 'Title', type: 'text' }, { id: 'lit', label: 'Lit', type: 'date' }] }, fixtures: 'fixtures.json' });
  writeFileSync(join(at, 'fixtures.json'), '{ "one": { "entry_title": "One", "lit": null } }');
  page("{text('lead', 'Lit at six.')}", ", entryPages('/lamps', ({ entry }) => <h1>{entry.title} {entry.date('lit')}</h1>)");
  assert.match(JSON.stringify((await update()).says), /Site entries are now called Lamps/);
  assert.deepEqual([(await main()).plural, (await main()).fields.length, 'unused' in await main()], ['Lamps', 2, false]);
  // It keeps the field that the empty one went by, and is spoken of by its own name all the same.
  page("{text('lead', 'Lit at seven.')}<i>Lamps</i>", ", entryPages('/lamps', ({ entry }) => <h1>{entry.title} {entry.date('lit')}</h1>)"); assert.match(JSON.stringify((await update()).says), /Every lamp, its history/);
  assert.deepEqual(await lists(), [place, 'site_pages']); assert.deepEqual(JSON.parse(await found(place)), { status: 'ok', entries: [], more: false }, 'it is there now, and empty'); assert.equal((await post(`/api/collections/${place}/entries`, { title: 'Two', operationId: 'two-1', values: {} })).status, 201);
  // Taking them out again loses nothing: the field leaves the form, as in any project.
  put(); page("{text('lead', 'Lit at six.')}"); await update(); assert.equal((await main()).unused, undefined, 'there is one, so it has to be seen'); assert.equal(JSON.parse(await found(place)).entries.length, 1); assert.deepEqual(await lists(), [place, 'site_pages']);
});

test('a site whose entries go by another field keeps its “schema”, and is told so', async () => {
  const other = await bare(), there = await run(other, entry), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  try {
    assert.equal((await there.http('POST', '/api/claim', { body: { code: await newClaimCode(other.database), ...ada } })).status, 201);
    writeFileSync(join(at, 'fixtures.json'), '{ "one": { "title": "One" } }'); put({ schema: { label: 'Lamp', titleField: 'title', fields: [{ id: 'title', label: 'Title', type: 'text' }] }, fixtures: 'fixtures.json' }); await importSite(other.database, at);
    put(); await assert.rejects(updateSite(other.database, at, { builds }), /This site has a collection of its own, Lamps, and wiblet\.json says nothing of entries now\.[^]*keep "schema" and "fixtures"/);
  } finally { await there.stop(); }
});

test('where an owner’s collection leads to entries that the site hasn’t got, nobody is sent there', async () => {
  const other = await bare(), there = await run(other, entry), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  try {
    assert.equal((await there.http('POST', '/api/claim', { body: { code: await newClaimCode(other.database), ...ada } })).status, 201);
    put(); page("{text('lead', 'Lit at six.')}"); await importSite(other.database, at); const cookie = await there.signIn(ada);
    const post = async (path: string, body: object, as: object = { cookie }) => (await there.http('POST', path, { body, ...as })).json, change = async (change: object) => { const said = await post('/api/schema', { operationId: randomUUID(), change }); assert.equal(said.status, 'saved', JSON.stringify(said)); return said; };
    const place = (await there.http('GET', '/api/schema', { cookie })).json.collections.find((c: { main?: true }) => c.main).id, walks = (await change({ make: 'collection', label: 'Walk', plural: 'Walks', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' })).collection;
    await change({ make: 'field', collection: walks, base: 1, label: 'Lamp', type: 'choice', target: place, shared: true });
    const { token } = await post('/api/agents', { client: 'Example agent', reach: { whole: true, saves: true, adds: true, private: false }, hours: 1 }), site = await post('/api/agent/site', {}, { origin: null, authorization: `Bearer ${token}` });
    assert.ok(!JSON.stringify(site).includes(place), 'an agent reads nothing of it'); assert.deepEqual(site.collections.map((c: { id: string }) => c.id).sort(), [walks, 'site_pages'].sort());
    assert.match(await describeContent(other.database), /Lamp, nothing yet, because the site has no such entries/);
    const folder = join(work, 'walks'), [first, field] = site.collections.find((c: { id: string }) => c.id === walks).fields.map((f: { id: string }) => f.id); mkdirSync(folder);
    writeFileSync(join(folder, CONTENT), JSON.stringify({ format: 1, site: 'lamp', entries: ['l/1', 7].map((says, n) => ({ from: `w/${n}`, collection: walks, fields: { [first]: 'By the harbour', [field]: says } })) }));
    await assert.rejects(addContent(other.database, folder), (error: Error) => { assert.equal(error.message.match(/leads to entries that this site hasn’t got\.[^]*?leave it out/g)?.length, 2, error.message); return true; });
  } finally { await there.stop(); }
});

test('what Wiblet says of such a site is about its pages, and a stage that was never set up isn’t a fault', async () => {
  const other = await bare(), there = await run(other, entry), ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' };
  try { assert.equal((await there.http('POST', '/api/claim', { body: { code: await newClaimCode(other.database), ...ada } })).status, 201); } finally { await there.stop(); }
  put(); page("{text('lead', 'Lit at six.')}"); await importSite(other.database, at);
  const look = async () => { const said = await updateSite(other.database, at, { builds }); assert.ok('plan' in said, said.status); return new Map(said.plan.says.map(s => [s.about, s.lines.join('\n')])); };
  page("{text('lead', 'Lit at six.')}{text('hint', 'Mind the step.')}", ", page('visit', '/visit', 'Visit', () => <p>{text('hint', 'Ring twice.')}{text('late', '')}</p>)");
  const said = await look();
  assert.match(said.get('Pages people edit')!, /New: Hint, one line of text\. It starts with the project’s words in Home and Visit\./, 'a page that comes along counts too');
  assert.match(said.get('Pages people edit')!, /New: Late, one line of text\. It starts empty in Visit\./);
  assert.match(said.get('Not touched')!, /^What people wrote, its history, everyone’s access and what an owner made here stay as they are\./); assert.doesNotMatch([...said.values()].join('\n'), /site entr/i);
  mkdirSync(join(work, 'private')); keepInstallation(join(work, 'private'), other);
  const wiblet = (...args: string[]) => execFileSync(process.execPath, [fileURLToPath(new URL('../src/wiblet.ts', import.meta.url)), ...args], { env: { ...process.env, WIBLET_PRIVATE: join(work, 'private') }, encoding: 'utf8' });
  assert.match(wiblet('publishing'), /What people edit, such as pages, is only there once it is published/);
  assert.match(wiblet('bridge'), /^Development: isn’t set up here, so nothing of it has to run\.\nTest site: doesn’t run\.\nProduction: isn’t set up here, so nothing of it has to run\.\n$/);
  assert.match(wiblet('bridge', 'go-on', 'dev'), /^Development isn’t waiting for that\. It isn’t set up here\. Nothing was changed\./);
  mkdirSync(join(work, 'private/bridge/dev'), { recursive: true }); peerFile.keep(join(work, 'private/bridge/dev'), newPeer('dev')); assert.match(wiblet('bridge'), /^Development: doesn’t run\./, 'one that was there before is missed');
  assert.match(wiblet('add-colleague'), /^Kit Example, an invented second person, can change and add to whatever owners let others edit, such as its pages\./, 'it has no menus');
  const again = await run(other, entry);
  try {
    const login = JSON.parse(readFileSync(join(work, 'private', COLLEAGUE), 'utf8')), cookie = await again.signIn(login), { draft: now } = (await again.http('GET', '/api/entries/home/draft', { cookie })).json;
    assert.equal((await again.http('POST', '/api/entries/home/draft', { cookie, body: { draftId: 'home', operationId: randomUUID(), baseRevision: now.revision, body: { ...now.body, lead: 'Kit was here.' } } })).json.status, 'saved', 'as it says');
  } finally { await again.stop(); }
});
