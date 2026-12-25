import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AT_A_TIME } from '../src/agent-pages.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// What an agent hears of the pages that a site's own code makes: over real HTTP, on Quarry Steps with a few more of them.
const jo = { name: 'Jo Example', email: 'jo@example.test', password: 'a long password for jo' };
const work = mkdtempSync(join(tmpdir(), 'wiblet-pages-')), site = join(work, 'site'), entry = join(work, 'main.ts');
let installation: Installation, w: Running, owner: string, n = 0, artists: string, fee: string;
const op = () => `op-${++n}`, post = (path: string, body: unknown) => w.http('POST', path, { cookie: owner, body });
const change = async (asked: object) => { const { json } = await post('/api/schema', { operationId: op(), change: asked }); assert.equal(json.status, 'saved', JSON.stringify(json)); return json; };
const make = async (collection: string, title: string, values = {}) => { const r = await post(`/api/collections/${collection}/entries`, { title, operationId: op(), values }); assert.equal(r.status, 201, r.text); return r.json.id as string; };
const edit = async (id: string, more: object) => { const { draft } = (await w.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json; const { json } = await post(`/api/entries/${id}/draft`, { draftId: id, operationId: op(), baseRevision: draft.revision, body: { ...draft.body, ...more } }); assert.equal(json.status, 'saved', JSON.stringify(json)); };
async function agent(reach: object) {
  const r = await post('/api/agents', { client: 'Example agent', hours: 24, ...('fields' in reach ? reach : { reach: { whole: false, collections: [], entries: [], saves: false, adds: false, private: false, ...reach } }) }); assert.equal(r.status, 201, r.text);
  const ask = (path: string) => (body: unknown = {}) => w.http('POST', `/api/agent/${path}`, { origin: null, authorization: `Bearer ${r.json.token}`, body });
  return { id: r.json.id as string, pages: ask('pages'), site: ask('site'), end: () => post(`/api/agents/${r.json.id}/end`, {}) };
}
const paths = (r: { json: any }) => { assert.equal(r.json.status, 'ok', JSON.stringify(r.json)); return r.json.pages.map((p: any) => p.path) as string[]; };

before(async () => {
  writeFileSync(entry, '');
  cpSync(fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), site, { recursive: true });
  // One that is always there, one for each year, one for each fee, which only owners know, and ways for the code to go wrong.
  const at = join(site, 'template/site.ts'), was = readFileSync(at, 'utf8'), from = 'export const pages = (records: Records, site: Site): Page[] => [';
  assert.ok(was.includes(from));
  writeFileSync(at, was.replace(from, () => `const values = (records: Records) => Object.values(records) as { [field: string]: unknown }[];
export const pages = (records: Records, site: Site): Page[] => {
  const titles = values(records).map(r => String(r.title));
  if (titles.includes('Stop here')) throw new Error('Private words in /srv/secret/site.ts');
  if (titles.includes('Never end')) for (;;);
  return [...own(records, site), { path: '/archive', label: 'Archive' },
    ...[...new Set(values(records).flatMap(r => r.opens ? [String(r.opens).slice(0, 4)] : []))].map(year => ({ path: '/years/' + year, label: 'Shown in ' + year })),
    ...values(records).flatMap(r => r.fee ? [{ path: '/fees/' + String(r.fee), label: 'Private fee' }] : []),
    ...(titles.includes('Many') ? Array.from({ length: 150 }, (_, i) => ({ path: '/many/' + String(i).padStart(3, '0'), label: 'One of many' })) : []),
    ...(titles.includes('Odd') ? [{ path: 'nowhere', label: 'x' }, { path: '/a b', label: 'x' }, { path: '/visit', label: 'Hidden behind a page of the site' }] : [])];
};
const own = (records: Records, site: Site): Page[] => [`));
  installation = await bare(); w = await run(installation, entry);
  assert.equal((await w.http('POST', '/api/claim', { body: { code: await newClaimCode(installation.database), ...jo } })).status, 201);
  await importSite(installation.database, site);
  owner = await w.signIn(jo);
  artists = (await change({ make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' })).collection;
  fee = (await change({ make: 'field', collection: 'exhibition', base: 1, label: 'Fee', type: 'text', shared: false })).field; assert.equal(fee, 'fee');
});
after(async () => { await w?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('it lists the pages that the code makes, by address, and none that a draft stands for', async () => {
  const rain = await make('exhibition', 'Rain in steps', { opens: '2027-03-06', [fee]: 'nine-hundred' }), bot = await agent({ whole: true });
  const said = await bot.pages();
  assert.deepEqual(said.json, { status: 'ok', pages: [{ path: '/archive', name: 'Archive' }, { path: '/years/2027', name: 'Shown in 2027' }], more: false });
  for (const hidden of [rain, 'fee', 'nine-hundred', '/visit', 'template', '.ts', site]) assert.ok(!said.text.includes(hidden), hidden);
  // It follows the drafts, which nobody has published.
  await edit(rain, { opens: '2028-01-01' }); assert.deepEqual(paths(await bot.pages()), ['/archive', '/years/2028']);
  // One let in to what is kept to the owners gets what is made of that too, and still no page of an entry.
  const trusted = await agent({ whole: true, private: true }); assert.deepEqual(paths(await trusted.pages()), ['/archive', '/fees/nine-hundred', '/years/2028']);
  await bot.end(); await trusted.end();
});

test('only one let in to every page of the site gets the list, and only from what it may read', async () => {
  const pages = await agent({ collections: ['site_pages'] }); assert.deepEqual(paths(await pages.pages()), ['/archive'], 'no exhibition, so no year'); await pages.end();
  const said: string[] = [];
  for (const reach of [{ collections: ['exhibition', artists] }, { entries: ['visit'] }, { collections: ['site_menus', 'site_details'] }]) { const bot = await agent(reach), r = await bot.pages(); assert.equal(r.json.status, 'denied'); said.push(r.text); await bot.end(); }
  assert.equal(new Set(said).size, 1); assert.ok(!said[0]!.includes('archive'));
  const [rain] = (await w.admin.query("SELECT name FROM entry_collections WHERE collection = 'exhibition'")).rows, single = await agent({ draftId: rain.name, fields: ['title'] }), r = await single.pages();
  assert.equal(r.json.status, 'fields-only'); await single.end();
  const gone = await agent({ whole: true }); await gone.end(); assert.equal((await gone.pages()).status, 401);
});

test('it takes nothing but where to go on, and changes nothing', async () => {
  const bot = await agent({ whole: true, saves: true, adds: true }), count = async () => (await w.admin.query('SELECT (SELECT count(*) FROM edits) AS edits, (SELECT count(*) FROM delegated_saves) AS saves')).rows[0], was = await count();
  for (const sent of ['not json', null, 7, [], { after: 7 }, { after: 'x'.repeat(2001) }, { stage: 'production' }, { draftId: 'visit' }]) { const r = await bot.pages(sent); assert.deepEqual([r.status, r.json.status], [200, 'invalid'], JSON.stringify(sent)); }
  assert.deepEqual(await count(), was); await bot.end();
});

test('a long list comes in parts, and what is no address of a page here is left out', async () => {
  const many = await make('exhibition', 'Many'), odd = await make('exhibition', 'Odd'), bot = await agent({ whole: true });
  const first = await bot.pages(), next = await bot.pages({ after: first.json.after });
  assert.deepEqual([paths(first).length, first.json.more, first.json.after], [AT_A_TIME, true, first.json.pages.at(-1).path]);
  assert.deepEqual([next.json.more, next.json.after], [false, undefined]);
  const all = [...paths(first), ...paths(next)]; assert.equal(new Set(all).size, 152); assert.deepEqual(all, [...all].sort());
  for (const no of ['nowhere', '/a b', '/visit', `/exhibitions/${many}`, `/exhibitions/${odd}`]) assert.ok(!all.includes(no), no);
  await edit(many, { title: 'One' }); await edit(odd, { title: 'Even' }); await bot.end();
});

test('code that stops or never ends says so without its words, and holds up nobody', { timeout: 60_000 }, async () => {
  const bad = await make('exhibition', 'Stop here'), bot = await agent({ whole: true }), other = await agent({ whole: true });
  const stopped = await bot.pages(); assert.equal(stopped.json.status, 'stopped'); assert.match(stopped.json.next, /tell the person/); assert.doesNotMatch(stopped.text, /Private|secret|site\.ts|Error/);
  await edit(bad, { title: 'Never end' });
  const long = bot.pages(), again = other.pages(), began = Date.now();
  assert.equal((await w.http('GET', '/api/schema', { cookie: owner })).status, 200); assert.ok(Date.now() - began < 3000, 'a person isn’t kept waiting');
  assert.deepEqual([(await long).text, (await again).text], [stopped.text, stopped.text], 'why isn’t told apart');
  await edit(bad, { title: 'Fine again' }); assert.deepEqual(paths(await bot.pages()).slice(0, 1), ['/archive']);
  await bot.end(); await other.end();
});
