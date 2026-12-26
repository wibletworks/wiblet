import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Host } from '../../../../internal/persistence/gateway.ts';
import { agentDraftHost } from '../../src/agent-draft-host.ts';
import { proveAgent } from '../../src/agents.ts';
import { draftsHost, draftsPool } from '../../src/database.ts';
import { importSite } from '../../src/import.ts';
import { newClaimCode, type Installation } from '../../src/installation.ts';
import { COMPONENTS_TOOL, componentCatalogues, componentReader } from '../../src/mcp/component-tools.ts';
import { CONTENT, described, use } from '../../src/mcp/site-tools.ts';
import { ask } from '../../src/room/ask.ts';
import { bare, run, stopDatabase, type Running } from '../installation-kit.ts';
import { reactSite } from '../react-project.ts';

// The read as an installation could connect it: real agents, the real database, and the code of an invented site in the room. No address leads to it yet.
const jo = { name: 'Jo Example', email: 'jo@example.test', password: 'a long password for jo' };
const work = mkdtempSync(join(tmpdir(), 'wiblet-components-')), folders = [work], entry = join(work, 'main.ts'); writeFileSync(entry, '');
const LINES = `import { componentDesign } from 'wiblet';
  const card = componentDesign([{ id: 'frame', type: 'px', start: 2, choices: [0, 2, 6], css: '--frame' }, { id: 'edge', type: 'alias', target: 'frame', css: '--edge' }],
    [{ id: 'art', variants: { large: ['edge'], small: [] } }], [{ id: 'feature', component: 'art', variant: 'large', region: 'body', edit: { edge: 'card-width' } }, { id: 'aside', component: 'art', variant: 'small', region: 'body' }]);`;
const declaring = () => { const at = reactSite([['{lead.filled && <p className="lead">{lead}</p>}', '{lead.filled && <p className="lead">{lead}</p>}<div style={card(\'feature\')}>One</div>'], ['return <><h1>{entry.title}</h1>', 'return <><h1>{entry.title}</h1><div style={card(\'aside\')}>Two</div>']], LINES); folders.push(at); return at; };
let state: Installation, w: Running, owner: string, site: string, pool: ReturnType<typeof draftsPool>, ran = 0;
const catalogues = componentCatalogues(async code => { ran++; return (await ask<unknown>('components', [code], null, 10)).value; });

before(async () => {
  state = await bare(); w = await run(state, entry);
  assert.equal((await w.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...jo } })).status, 201);
  await importSite(state.database, declaring()); owner = await w.signIn(jo); pool = draftsPool(state.database);
  site = (await w.admin.query('SELECT id FROM installation.sites')).rows[0].id;
});
after(async () => { await pool?.end(); await w?.stop(); stopDatabase(); for (const at of folders) rmSync(at, { recursive: true, force: true }); });

async function agent(reach: object) {
  const r = await w.http('POST', '/api/agents', { cookie: owner, body: { client: 'Example agent', reach, hours: 24 } }); assert.equal(r.status, 201, r.text);
  const { id, token } = r.json as { id: string; token: string };
  const host = async () => (await proveAgent(pool, `Bearer ${token}`, site))!;
  return { id, reader: async (all = catalogues, wrap = (h: Host) => h) => componentReader(wrap(agentDraftHost((await host()).database, id, site)), id, site, all), end: () => w.http('POST', `/api/agents/${id}/end`, { cookie: owner, body: {} }) };
}
const WHOLE = { whole: true, saves: false, adds: false, private: false };
const collections = async () => (await w.http('GET', '/api/schema', { cookie: owner })).json.collections as { id: string; part?: string; label: string; fields: { id: string; label: string }[] }[];

test('an agent with the whole site reads each variant, what it follows and where it was seen, and the code runs once', async () => {
  const all = await agent(WHOLE), read = await all.reader(), said = await read({}); assert.equal(said.status, 'ok', JSON.stringify(said));
  const frame = (await collections()).find(c => c.part === 'design')!.fields.find(f => f.id === 'frame')!;
  assert.ok('components' in said); assert.equal(said.partial, false);
  const [art] = said.components; assert.deepEqual([said.components.length, art!.id, art!.variants.map(v => v.id)], [1, 'art', ['large', 'small']]);
  assert.deepEqual(art!.variants[0]!.settings, [{ id: 'frame', label: frame.label, through: ['edge'] }]);
  assert.deepEqual(art!.variants[0]!.placements[0]!.seen, [{ template: 'front', label: 'Front page', path: '/' }]);
  const before = ran; await read({}); await (await agent(WHOLE)).reader().then(r => r({})); assert.equal(ran, before, 'what a version declares is kept');
  // Two that ask at once for a version nobody has read share one run.
  let runs = 0; const fresh = componentCatalogues(async code => { runs++; return (await ask<unknown>('components', [code], null, 10)).value; }), both = await Promise.all([(await all.reader(fresh))({}), (await all.reader(fresh))({})]);
  assert.deepEqual([runs, both.map(b => b.status)], [1, ['ok', 'ok']]);
});

test('one with part of the site hears only of templates and settings that are its own', async () => {
  const its = await collections(), pages = its.find(c => c.part === 'pages')!, design = its.find(c => c.part === 'design')!, walks = its.find(c => !c.part)!;
  const only = async (id: string) => (await (await agent({ whole: false, collections: [id], entries: [], saves: false, adds: false, private: false })).reader())({});
  const none = await only(walks.id); assert.deepEqual(none, { status: 'ok', components: [], partial: true });
  const paged = await only(pages.id); assert.ok('components' in paged); assert.equal(paged.partial, true);
  assert.deepEqual(paged.components.map(c => c.variants.map(v => [v.id, v.settings, v.more])), [[['large', [], true]]]); const [own] = paged.components[0]!.variants[0]!.placements[0]!.edits; assert.deepEqual([own!.field, 'setting' in own!], ['card-width', false]); assert.doesNotMatch(JSON.stringify(paged), /frame|edge|"path"|aside/i);
  const styled = await only(design.id); assert.ok('components' in styled); assert.match(JSON.stringify(styled), /"frame"/); assert.doesNotMatch(JSON.stringify(styled), /"path"|Front page|"front"/);
});

test('one that was lent fields, one that ended and anything but no arguments are refused, and the code isn’t run for them', async () => {
  const before = ran, all = await agent(WHOLE), read = await all.reader();
  for (const sent of [undefined, null, [], 'x', { site }, { whole: true }]) assert.equal((await read(sent)).status, 'invalid');
  // An agent from before there were reaches, which holds some fields of one draft and nothing else.
  const lent = (await w.admin.query("INSERT INTO delegations (site, sponsor, client, expires_at) SELECT site, sponsor, client, expires_at FROM delegations WHERE actor = $1 RETURNING actor", [all.id])).rows[0].actor as string;
  const said = await componentReader(agentDraftHost(draftsHost(pool, async () => {}), lent, site), lent, site, catalogues)({}); assert.equal(said.status, 'fields-only');
  assert.equal((await all.end()).status, 200); assert.equal((await read({})).status, 'denied');
  assert.equal(ran, before);
});

test('what it may reach is read again after the code ran, and so is which version is here', async () => {
  const gone = await agent(WHOLE); let ends = true;
  const slow = componentCatalogues(async code => { if (ends) await gone.end(); return (await ask<unknown>('components', [code], null, 10)).value; });
  assert.equal((await (await gone.reader(slow))({})).status, 'denied'); ends = false;
  const all = await agent(WHOLE); let turns = 0;
  const swapped = componentCatalogues(async code => { turns++; if (turns === 1) await w.admin.query("UPDATE installation.sites SET digest = reverse(digest)"); return (await ask<unknown>('components', [code], null, 10)).value; });
  try { assert.deepEqual([(await (await all.reader(swapped))({})).status, turns], ['ok', 2], 'the version that is here now was read'); } finally { await w.admin.query("UPDATE installation.sites SET digest = reverse(digest)"); }
  assert.equal((await (await all.reader())({})).status, 'ok');
});

test('code that stops is left alone for a minute and says nothing', async () => {
  let time = 0, runs = 0; const all = await agent(WHOLE), broken = componentCatalogues(async () => { runs++; throw new Error('private words'); }, () => time), read = await all.reader(broken);
  const said = await read({}); assert.equal(said.status, 'unavailable'); assert.doesNotMatch(JSON.stringify(said), /private words/);
  time = 59_999; await read({}); assert.equal(runs, 1); time = 60_000; await read({}); assert.equal(runs, 2);
});

test('the tool changes nothing, takes nothing, and what the site’s code said comes as content', async () => {
  const tool = described(COMPONENTS_TOOL); assert.deepEqual([tool.annotations.readOnlyHint, tool.inputSchema.properties, tool.inputSchema.required], [true, {}, []]);
  const read = await (await agent(WHOLE)).reader(), answer = await use(COMPONENTS_TOOL, {}, async (path, body) => { assert.equal(path, '/api/agent/components'); return { status: 200, said: await read(body) }; });
  assert.equal(answer.isError, false); assert.equal(answer.structuredContent.note, CONTENT); assert.ok(answer.content[0]!.text.startsWith(`ok: ${CONTENT}`));
  assert.equal((await use(COMPONENTS_TOOL, { site: 'x' }, async () => assert.fail('sent'))).structuredContent.status, 'invalid-arguments');
});
