import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { AT_A_TIME, codePages, PAGES_TOOL, type PageProducer } from '../src/agent-pages.ts';
import { NotAnAgent } from '../src/agents.ts';
import { draftsHost, draftsPool, forServing, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { mcpHandler } from '../src/mcp/handler.ts';
import { httpAsk, httpReadSchema, httpSetField } from '../src/mcp/transport.ts';
import type { Pool } from 'pg';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

// What an agent hears of the pages that a site's own code makes: on Quarry Steps with a few more of them. Nothing offers the tool yet, so the tests do what the check of a key will do.
const jo = { name: 'Jo Example', email: 'jo@example.test', password: 'a long password for jo' };
const ana = { name: 'Ana Example', email: 'ana@example.test', password: 'a long password for ana' };
const work = mkdtempSync(join(tmpdir(), 'wiblet-pages-')), site = join(work, 'site'), entry = join(work, 'main.ts');
const SITE = 'quarry-steps';
let pool: Pool, installation: Installation, w: Running, owner: string, joId: string, n = 0, artists: string, fee: string;
const op = () => `op-${++n}`, post = (path: string, body: unknown) => w.http('POST', path, { cookie: owner, body });
const change = async (asked: object) => { const { json } = await post('/api/schema', { operationId: op(), change: asked }); assert.equal(json.status, 'saved', JSON.stringify(json)); return json; };
const make = async (collection: string, title: string, values = {}) => { const r = await post(`/api/collections/${collection}/entries`, { title, operationId: op(), values }); assert.equal(r.status, 201, r.text); return r.json.id as string; };
const edit = async (id: string, more: object) => { const { draft } = (await w.http('GET', `/api/entries/${id}/draft`, { cookie: owner })).json; const { json } = await post(`/api/entries/${id}/draft`, { draftId: id, operationId: op(), baseRevision: draft.revision, body: { ...draft.body, ...more } }); assert.equal(json.status, 'saved', JSON.stringify(json)); };
async function agent(reach: object, by = owner) {
  const r = await w.http('POST', '/api/agents', { cookie: by, body: { client: 'Example agent', hours: 24, ...('fields' in reach ? reach : { reach: { whole: false, collections: [], entries: [], saves: false, adds: false, private: false, ...reach } }) } }); assert.equal(r.status, 201, r.text);
  const id = r.json.id as string, token = r.json.token as string;
  /** As the server does for every other question of an agent. */
  const host = draftsHost(pool, async value => { if (await value('SELECT EXISTS (SELECT FROM delegations WHERE actor = $1 AND site = $2)', [id, SITE]) !== 't') throw new NotAnAgent(); });
  const asked: { ok: boolean; statement: string; values: string[] }[] = [];
  const ask: Parameters<PageProducer>[0] = async (ok, statement, values) => {
    asked.push({ ok, statement, values }); if (!ok) return { status: 'invalid', next: 'x' };
    const found = await host.transact(value => value(statement, values)); return found ? { status: 'ok', ...JSON.parse(found) } : { status: 'denied', next: 'x' };
  };
  const first = () => ask<object>(true, asked[0]!.statement, [SITE, id]);
  /** As the check of a key does it: nothing goes out unless the first question still has the same answer. */
  const pages = async (sent: unknown = {}) => {
    asked.length = 0; let read: unknown;
    const json = await codePages(async (...of) => { const said = await ask(...of as Parameters<typeof ask>); read ??= said; return said as never; }, SITE, id, sent) as any, questions = [...asked];
    const kept = json.status !== 'ok' || isDeepStrictEqual(await first(), read) ? json : { status: 'denied' };
    return { json: kept, text: JSON.stringify(kept), questions };
  };
  return { id, token, pages, end: () => post(`/api/agents/${id}/end`, {}) };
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
  if (titles.includes('Slow')) for (const until = Date.now() + 2000; Date.now() < until;);
  const odd = titles.find(t => t.startsWith('Odd '))?.slice(4);
  if (odd === 'none') return null as never;
  if (odd === 'flood') return Array.from({ length: 1_500_000 }, (_, i) => ({ path: '/f/' + i, label: '' }));
  return [...own(records, site), { path: '/archive', label: 'Archive', entry: 'visit' } as Page,
    ...[...new Set(values(records).flatMap(r => r.opens ? [String(r.opens).slice(0, 4)] : []))].map(year => ({ path: '/years/' + year, label: 'Shown in ' + year })),
    ...values(records).flatMap(r => r.fee ? [{ path: '/fees/' + String(r.fee), label: 'Private fee' }] : []),
    ...(titles.includes('Many') ? Array.from({ length: 150 }, (_, i) => ({ path: '/many/' + String(i).padStart(3, '0'), label: 'One of many' })) : []),
    ...Object.entries(records).flatMap(([id, r]) => (r as { [field: string]: unknown }).title === 'With a press page' ? [{ path: '/exhibitions/' + id + '/press', label: 'Press' }] : []),
    ...(odd ? [{ path: JSON.parse(odd), label: 'x' }] : [])];
};
const own = (records: Records, site: Site): Page[] => [`));
  installation = await bare(); w = await run(installation, entry); pool = draftsPool(forServing(installation.database));
  assert.equal((await w.http('POST', '/api/claim', { body: { code: await newClaimCode(installation.database), ...jo } })).status, 201);
  await importSite(installation.database, site);
  owner = await w.signIn(jo); joId = (await w.admin.query('SELECT id FROM identity."user" WHERE email = $1', [jo.email])).rows[0].id;
  artists = (await change({ make: 'collection', label: 'Artist', plural: 'Artists', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' })).collection;
  fee = (await change({ make: 'field', collection: 'exhibition', base: 1, label: 'Fee', type: 'text', shared: false })).field; assert.equal(fee, 'fee');
});
after(async () => { await pool?.end(); await w?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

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

test('one let in to less than the whole site is refused', async () => {
  const said: string[] = [];
  for (const reach of [{ collections: ['site_pages'], private: true }, { collections: ['exhibition', artists] }, { entries: ['visit'] }, { collections: ['site_menus', 'site_details'] }]) { const bot = await agent(reach), r = await bot.pages(); assert.equal(r.json.status, 'denied'); said.push(r.text); await bot.end(); }
  assert.equal(new Set(said).size, 1); assert.ok(!said[0]!.includes('archive'));
  const [rain] = (await w.admin.query("SELECT name FROM entry_collections WHERE collection = 'exhibition'")).rows, single = await agent({ draftId: rain.name, fields: ['title'] }), r = await single.pages();
  assert.equal(r.json.status, 'denied'); await single.end();
  const gone = await agent({ whole: true }); await gone.end(); assert.equal((await gone.pages()).json.status, 'denied');
});

test('it takes nothing but where to go on, and changes nothing', async () => {
  const bot = await agent({ whole: true, saves: true, adds: true }), count = async () => (await w.admin.query('SELECT (SELECT count(*) FROM edits) AS edits, (SELECT count(*) FROM delegated_saves) AS saves')).rows[0], was = await count();
  for (const sent of [undefined === null, 'text', null, 7, [], { after: 7 }, { after: 'x'.repeat(2001) }, { stage: 'production' }, { draftId: 'visit' }]) { const r = await bot.pages(sent); assert.equal(r.json.status, 'invalid', JSON.stringify(sent)); }
  assert.deepEqual(await count(), was); await bot.end();
});

test('a long list comes in parts, with a page that the code makes beside an entry’s own', async () => {
  const many = await make('exhibition', 'Many'), press = await make('exhibition', 'With a press page'), bot = await agent({ whole: true });
  const first = await bot.pages(), next = await bot.pages({ after: first.json.after });
  assert.deepEqual([paths(first).length, first.json.more, first.json.after], [AT_A_TIME, true, first.json.pages.at(-1).path]);
  assert.deepEqual([next.json.more, next.json.after], [false, undefined]);
  const all = [...paths(first), ...paths(next)]; assert.equal(new Set(all).size, 153); assert.deepEqual(all, [...all].sort());
  assert.ok(all.includes(`/exhibitions/${press}/press`)); for (const no of ['/visit', `/exhibitions/${many}`, `/exhibitions/${press}`]) assert.ok(!all.includes(no), no);
  await edit(many, { title: 'One' }); await edit(press, { title: 'Even' }); await bot.end();
});

test('code that stops, or gives what is no list of pages, says so without its words, and never passes for an empty list', { timeout: 60_000 }, async () => {
  const bad = await make('exhibition', 'Stop here'), bot = await agent({ whole: true });
  const stopped = await bot.pages(); assert.equal(stopped.json.status, 'stopped'); assert.match(stopped.json.next, /tell the person/); assert.doesNotMatch(stopped.text, /Private|secret|site\.ts|Error/);
  for (const odd of ['none', 'flood', '7', 'null', '"nowhere"', '"/a b"', '"//example.test/x"', '"/../x"', '"/a?b=c"', '"/-/x"', '""', JSON.stringify('/' + 'x'.repeat(1000))]) { await edit(bad, { title: `Odd ${odd}` }); assert.equal((await bot.pages()).text, stopped.text, odd); }
  // One that publishing takes is one here too, whatever `check` says of the examples.
  await edit(bad, { title: 'Odd "/by/a.b"' }); assert.ok(paths(await bot.pages()).includes('/by/a.b'));
  await edit(bad, { title: 'Fine again' }); assert.ok(paths(await bot.pages()).includes('/archive')); await bot.end();
});

test('code that never ends holds up neither a person nor another agent', { timeout: 60_000 }, async () => {
  const bad = await make('exhibition', 'Never end'), one = await agent({ whole: true }), two = await agent({ whole: true }), three = await agent({ whole: true });
  const long = one.pages(); await setTimeout(1000);
  const began = Date.now(), again = await two.pages(); assert.equal(again.json.status, 'busy'); assert.match(again.json.next, /Ask again/);
  const more = one.pages(); assert.equal((await w.http('POST', '/api/agent/site', { origin: null, authorization: `Bearer ${three.token}`, body: {} })).json.status, 'ok'); assert.equal((await w.http('GET', '/api/schema', { cookie: owner })).status, 200); assert.ok(Date.now() - began < 3000);
  assert.deepEqual([(await long).json.status, (await more).json.status], ['stopped', 'busy']);
  await edit(bad, { title: 'Fine again' }); assert.ok(paths(await two.pages()).includes('/archive'), 'it is free again');
  for (const bot of [one, two, three]) await bot.end();
});

test('one that is ended while the code runs gets nothing', { timeout: 60_000 }, async () => {
  const slow = await make('exhibition', 'Slow'), bot = await agent({ whole: true }), asked = bot.pages(); await setTimeout(1000);
  assert.equal((await bot.end()).status, 200); const r = await asked; assert.equal(r.json.status, 'denied', r.text); assert.ok(!r.text.includes('archive'));
  await edit(slow, { title: 'Fine again' });
});

test('no agent has the tool: it isn’t listed, can’t be called and has no address', async () => {
  const bot = await agent({ whole: true, saves: true, adds: true, private: true }), to = { port: Number(new URL(w.origin).port), token: bot.token };
  const handle = mcpHandler(httpSetField(to), httpReadSchema(to), httpAsk(to)), say = async (method: string, params?: object) => JSON.parse((await handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })))!);
  const { tools } = (await say('tools/list')).result; assert.ok(tools.length > 5); assert.ok(!JSON.stringify(tools).includes(PAGES_TOOL.name));
  const called = await say('tools/call', { name: PAGES_TOOL.name, arguments: {} }); assert.ok(called.error, JSON.stringify(called)); assert.ok(!JSON.stringify(called).includes('archive'));
  const there = await w.http('POST', '/api/agent/pages', { origin: null, authorization: `Bearer ${bot.token}`, body: {} }), nowhere = await w.http('POST', '/api/agent/nowhere', { origin: null, authorization: `Bearer ${bot.token}`, body: {} });
  assert.deepEqual([there.status, there.text], [nowhere.status, nowhere.text]); assert.notEqual(there.status, 200); await bot.end();
});

test('it asks the database twice, first for all it reads of the drafts and then for the design, and writes nothing', async () => {
  const bot = await agent({ whole: true, saves: true, adds: true }), { questions, json } = await bot.pages(); assert.equal(json.status, 'ok');
  assert.deepEqual(questions.map(q => q.values), [[SITE, bot.id], [SITE]]); for (const q of questions) assert.doesNotMatch(q.statement, /\b(INSERT|UPDATE|DELETE|save_|create_|releases|bridges)/i);
  assert.match(questions[0]!.statement, /load_draft\(\$1, e\.name, \$2\)/); assert.match(questions[1]!.statement, /installation\.template/); await bot.end();
});

test('when a sponsor loses their part while the code runs, the first question no longer has the same answer', { timeout: 60_000 }, async () => {
  const slow = await make('exhibition', 'Slow');
  // The owner who let it in is now an editor, who doesn’t see fees, and then nobody here.
  const accounts = identityPool(installation.database), anaId = await addPerson(accounts, installation.secret, ana); await accounts.end();
  const give = (...jobs: string[]) => w.admin.query("SELECT give_jobs($1, $2, $3::text[], $4)", [SITE, anaId, jobs, joId]);
  await give('owner'); const theirs = await agent({ whole: true, private: true }, await w.signIn(ana)); await edit(slow, { fee: 'secret-fee' }); assert.ok(paths(await theirs.pages()).includes('/fees/secret-fee'));
  for (const jobs of [['editor'], []] as const) {
    const going = theirs.pages(); await setTimeout(1000); await give(...jobs); const heard = await going; assert.equal(heard.json.status, 'denied'); assert.ok(!heard.text.includes('fee'));
    if (jobs.length) assert.ok(!paths(await theirs.pages()).some(p => p.startsWith('/fees')));
  }
  await edit(slow, { title: 'Fine again', fee: null });
});

test('what is put away makes no page', async () => {
  const id = await make('exhibition', 'With a fee', { fee: 'put-away' }), bot = await agent({ whole: true, private: true }); assert.ok(paths(await bot.pages()).includes('/fees/put-away'));
  const base = (await w.http('GET', '/api/schema', { cookie: owner })).json.collections.find((c: any) => c.id === 'exhibition').revision;
  await change({ make: 'away', collection: 'exhibition', base, field: 'fee' }); assert.ok(!paths(await bot.pages()).some(p => p.startsWith('/fees')), id); await bot.end();
});
