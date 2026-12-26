import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { stopDatabase } from './installation-kit.ts';
import { COMMANDS, commandWorld } from './release-commands-kit.ts';

const folder = mkdtempSync(join(tmpdir(), 'wiblet-entry-')), entry = join(folder, 'main.ts'); writeFileSync(entry, 'document.title = "entry";');
let w: Awaited<ReturnType<typeof commandWorld>>, ada = '', kit = '';
before(async () => { w = await commandWorld(entry); ada = await w.enter(w.ada); kit = await w.enter(w.kit); w.use(ada); });
after(async () => { await w?.stop(); stopDatabase(); rmSync(folder, { recursive: true, force: true }); });

const names = (r: { json: any }) => (r.json.output ?? r.json).results.map((x: { name: string }) => x.name.slice('core_test_release_'.length, -'_v1'.length));
const said = (r: { status: number; json: any }) => (assert.equal(r.status, 200), (r.json.output ?? r.json).status);
const AGENT = '/api/agent/test/release/commands';

test('each person finds only what they may do on Test, and the server says so only to someone signed in', async () => {
  const mine = await w.find({ query: '' }, ada), theirs = await w.find({ query: '' }, kit);
  assert.deepEqual(names(mine), ['candidate', 'compare', 'destinations', 'freeze', 'history', 'page', 'restore', 'served_page', 'waiting']);
  assert.deepEqual(names(theirs), ['activate', 'approve', 'candidate', 'destinations', 'history', 'page', 'served_page', 'waiting']);
  assert.notEqual(mine.json.version, theirs.json.version);
  assert.deepEqual(names(await w.find({ query: 'APPROVE', kind: 'change' }, kit))[0], 'approve');
  assert.deepEqual(names(await w.find({ query: 'approve', kind: 'change' }, ada)), []);
  // What one of them found opens for nobody else, and a task they may not do answers like one that isn’t there.
  const open = (name: string, version: string) => ({ open: `core_test_release_${name}_v1`, version });
  assert.deepEqual(names(await w.find(open('approve', theirs.json.version), kit)), ['approve']);
  assert.equal(said(await w.find(open('approve', theirs.json.version), ada)), 'unavailable');
  assert.deepEqual((await w.find(open('approve', mine.json.version), ada)).json, (await w.find(open('nothing', mine.json.version), ada)).json);
  assert.equal((await w.find({ query: '' }, '')).status, 401);
  assert.equal((await w.find({ query: '' }, ada, { origin: 'http://example.test' })).status, 403);
  for (const bad of [{}, { query: 1 }, { query: '', stage: 'production' }, { query: '', actor: 'kit' }, { query: 'x'.repeat(101) }, []]) assert.equal(said(await w.find(bad, ada)), 'unavailable');
  assert.equal((await w.server().http('POST', '/api/agent/production/release/commands', { cookie: ada, body: { query: '' } })).status, 404);
  const places = (await w.server().http('POST', '/api/release/destinations', { cookie: ada, body: {} })).json;
  assert.deepEqual(places.filter((p: any) => p.commands).map((p: any) => p.id), ['test']);
});

test('an agent finds what its saved permission and its owner’s rights both have, through HTTP and the real MCP program', async () => {
  const bot = await w.agent(), all = await bot.post(AGENT, { query: '' });
  assert.deepEqual(names(all), names(await w.find({ query: '' }, ada))); // Ada may not approve here, so her agent isn’t told how.
  w.pins.delete('core_test_release_freeze_v1');
  const fewer = await bot.post(AGENT, { query: '' });
  assert.ok(!names(fewer).includes('freeze')); assert.notEqual(fewer.json.output.version, all.json.output.version);
  assert.equal(said(await bot.post(AGENT, { open: 'core_test_release_history_v1', version: all.json.output.version })), 'unavailable');
  w.pins.add('core_test_release_freeze_v1');

  const file = join(folder, 'token'); writeFileSync(file, `${bot.token}\n`, { mode: 0o600 });
  const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../src/mcp/stdio.ts', import.meta.url))], env: { WIBLET_AGENT_PORT: new URL(w.server().origin).port, WIBLET_AGENT_TOKEN_FILE: file } });
  const client = new Client({ name: 'invented', version: '1' }); await client.connect(transport);
  try {
    assert.ok((await client.listTools()).tools.some(t => t.name === COMMANDS && t.annotations?.readOnlyHint));
    const found = await client.callTool({ name: COMMANDS, arguments: { query: 'history' } }) as any;
    assert.ok(!found.isError); assert.equal(found.structuredContent.results[0].name, 'core_test_release_history_v1');
    const { version } = found.structuredContent, [{ name }] = found.structuredContent.results;
    assert.deepEqual((await client.callTool({ name: COMMANDS, arguments: { open: name, version } }) as any).structuredContent.results, found.structuredContent.results.slice(0, 1));
    w.pins.delete(COMMANDS);
    assert.ok(!(await client.listTools()).tools.some(t => t.name === COMMANDS));
    await assert.rejects(client.callTool({ name: COMMANDS, arguments: { query: '' } }), /Unknown tool/);
  } finally { w.pins.add(COMMANDS); await client.close(); }

  // One that is let in to entries only, and one that has ended, get nothing.
  const lent = await w.server().http('POST', '/api/agents', { cookie: ada, body: { client: 'Entries only', hours: 1, reach: { whole: true, collections: [], entries: [], saves: false, adds: false, private: false } } });
  assert.equal(lent.status, 201, lent.text);
  assert.equal((await w.server().http('POST', AGENT, { origin: null, authorization: `Bearer ${lent.json.token}`, body: { query: '' } })).json.status, 'denied');
  await w.admin().query('UPDATE drafts.delegations SET expires_at = clock_timestamp() WHERE actor = $1', [bot.id]);
  assert.notEqual((await bot.post(AGENT, { query: '' })).status, 200);
});

test('a found task stops opening after a new release, a changed right or a restore, and nothing is changed by looking', async () => {
  const count = async () => (await w.admin().query('SELECT (SELECT count(*) FROM releases.activations) a, (SELECT count(*) FROM releases.candidates) c, (SELECT count(*) FROM releases.operations) o, (SELECT count(*) FROM drafts.edits) e')).rows[0];
  const before = await count(), found = async () => (await w.find({ query: 'history' }, ada)).json.version as string;
  const open = async (version: string) => said(await w.find({ open: 'core_test_release_history_v1', version }, ada));
  let version = await found(); assert.equal(await open(version), 'ready'); assert.equal(await found(), version); assert.deepEqual(await count(), before);

  await w.release({ title: 'Paper weather, later' }, kit);
  assert.equal(await open(version), 'unavailable'); version = await found(); assert.equal(await open(version), 'ready');

  const mine = `site = installation.site() AND destination = 'test' AND actor = (SELECT id FROM identity."user" WHERE email = '${w.ada.email}')`;
  await w.admin().query(`UPDATE releases.grants SET expires_at = clock_timestamp() WHERE ${mine}`);
  assert.equal(await open(version), 'unavailable'); assert.equal(said(await w.find({ query: '' }, ada)), 'unavailable');
  await w.admin().query(`UPDATE releases.grants SET expires_at = NULL WHERE ${mine}`);
  assert.equal(await open(version), 'unavailable'); version = await found(); // The right came back, and what was found before it left did not.

  await w.server().stop(); await w.start(2);
  assert.equal(await open(version), 'unavailable'); assert.equal(await open(await found()), 'ready');
  await w.server().stop(); await w.start(2, false);
  assert.equal((await w.find({ query: '' }, ada)).status, 404);
  assert.ok((await w.server().http('POST', '/api/release/destinations', { cookie: ada, body: {} })).json.every((p: any) => p.commands === undefined));
  await w.server().stop(); await w.start(2);
});

test('while someone else has Test’s turn it waits no longer than any release screen, then finds everything again', async () => {
  const c = await w.admin().connect();
  try {
    await c.query("BEGIN; SELECT id FROM releases.destinations WHERE id = 'test' FOR UPDATE");
    const at = performance.now(), r = await w.find({ query: '' }, ada), took = performance.now() - at;
    assert.equal(said(r), 'unavailable'); assert.ok(took < 5000, `${Math.round(took)} ms`);
  } finally { await c.query('ROLLBACK'); c.release(); }
  assert.equal(said(await w.find({ query: '' }, ada)), 'ready');
});

test('many ask at once, beside the menu that holds Forms, and nobody waits for a connection of their own', async () => {
  // The server has five connections. A search that borrowed a second one while it held its first would stop them all.
  const bot = await w.agent(), menu = () => w.server().http('GET', '/api/installation', { cookie: ada });
  const said = await Promise.all(Array.from({ length: 10 }, () => [menu(), w.find({ query: '' }, ada), w.find({ query: '' }, kit)]).flat().concat(bot.post(AGENT, { query: '' })));
  assert.deepEqual(said.map(r => r.status), said.map(() => 200));
  const [holds, mine, theirs] = said, agents = said.at(-1)!;
  assert.deepEqual([holds!.json.testTools.v, holds!.json.testTools.forms], [1, { revision: 'c'.repeat(64) }]);
  said.slice(0, -1).forEach((r, i) => assert.deepEqual(r.json, [holds, mine, theirs][i % 3]!.json));
  assert.deepEqual(names(agents), names(mine!)); assert.ok(names(theirs!).includes('approve'));
});
