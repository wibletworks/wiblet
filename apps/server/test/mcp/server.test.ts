import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The real program, server, token and PostgreSQL, with invented people and content.
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const load = (name: string) => import(pathToFileURL(join(root, 'apps/server/src', name)).href) as Promise<any>;

let running: any, admin: any, local: any, state: any, jo: string, cookie: string, port: number;
const SITE = 'alder-street', DRAFT = 'tides', dir = mkdtempSync(join(tmpdir(), 'wiblet-mcp-'));
const programs: ChildProcessWithoutNullStreams[] = [];

before(async () => {
  local = await load('local.ts');
  const [{ adminPool, setUp }, { addFixture }, { serve }] = await Promise.all([load('database.ts'), load('fixture.ts'), load('serve.ts')]);
  const home = join(root, '.wiblet-local/test/'); state = await local.localState(home);
  const login = local.fixtureLogin(home), database = { ...state.database, database: `mcp_${Date.now()}` };
  local.startDatabase(state);
  const first = adminPool(state.database); await first.query(`CREATE DATABASE ${database.database}`); await first.end();
  await setUp(database, state.secret); await addFixture(database, state.secret, login);
  admin = adminPool(database); jo = (await admin.query('SELECT id FROM identity."user"')).rows[0].id;
  const entry = join(dir, 'main.ts'); writeFileSync(entry, '');
  running = await serve({ port: 0, secret: state.secret, database, site: SITE, draft: DRAFT, entry });
  port = Number(new URL(running.origin).port);
  const r = await asJo('POST', '/api/auth/sign-in/email', login); cookie = String(r.headers['set-cookie']![0]).split(';')[0]!;
}, { timeout: 100_000 });
after(async () => {
  for (const p of programs) p.kill();
  await running?.stop(); await admin?.end(); if (state) local.compose(state, 'stop', 'db');
}, { timeout: 60_000 });

function asJo(method: string, path: string, body?: object) {
  return new Promise<{ status: number; headers: NodeJS.Dict<string | string[]>; json: any }>((ok, no) => {
    request({ host: '127.0.0.1', port, method, path, agent: false, headers: { origin: running.origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } }, res => {
      let text = ''; res.setEncoding('utf8').on('data', c => { text += c; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, json: JSON.parse(text) }));
    }).on('error', no).end(body ? JSON.stringify(body) : undefined);
  });
}
const draft = async () => (await asJo('GET', '/api/draft')).json.draft;
const outcomes = async (id: string) => (await admin.query('SELECT outcome FROM delegated_saves WHERE actor = $1 ORDER BY id', [id])).rows.map((r: any) => r.outcome);

/** Jo issues a token and it is given to the real program in a private file. */
async function connect(more: object = {}) {
  const issued = await asJo('POST', '/api/agents', { client: 'Example agent', ...('reach' in more ? {} : { draftId: DRAFT, fields: ['title'] }), ...more });
  assert.equal(issued.status, 201);
  const { id, token } = issued.json, path = join(dir, id); writeFileSync(path, `${token}\n`, { mode: 0o600 });
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../src/mcp/stdio.ts', import.meta.url))], { stdio: 'pipe', env: { PATH: process.env.PATH, WIBLET_AGENT_PORT: String(port), WIBLET_AGENT_TOKEN_FILE: path } });
  programs.push(child);
  let seen = '', next = 0; child.stderr.setEncoding('utf8').on('data', c => { seen += c; });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function ask(method: string, params: object) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++next, method, params }) + '\n');
    const { value = '' } = await lines.next(); seen += value;
    assert.ok(!seen.includes(token), 'the token was shown');
    const reply = JSON.parse(value); assert.equal(reply.id, next); return reply.result;
  }
  assert.equal((await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } })).serverInfo.name, 'wiblet');
  const set = async (operationId: string, baseRevision: number, value: unknown, extra: object = {}) => {
    const { operationId: _, ...said } = (await ask('tools/call', { name: 'core_entry_set_field_v1', arguments: { draftId: DRAFT, operationId, baseRevision, field: 'title', value, ...extra } })).structuredContent;
    return said;
  };
  const read = async (args: object = { draftId: DRAFT }) => (await ask('tools/call', { name: 'core_schema_read_v1', arguments: args })).structuredContent;
  const use = async (name: string, args: object = {}) => (await ask('tools/call', { name, arguments: args })).structuredContent;
  const http = (path: string, body: object = {}) => new Promise<any>((ok, no) => { request({ host: '127.0.0.1', port, method: 'POST', path: `/api/agent/${path}`, agent: false, headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, res => { let text = ''; res.setEncoding('utf8').on('data', c => { text += c; }).on('end', () => ok(JSON.parse(text))); }).on('error', no).end(JSON.stringify(body)); });
  return { id: id as string, set, read, use, http };
}

test('an agent saves the field it was lent, and nothing else changes', { timeout: 30_000 }, async () => {
  const { id, set } = await connect(), was = await draft();
  assert.deepEqual(await set('a', was.revision, 'Low water'), { status: 'saved', revision: was.revision + 1 });
  assert.deepEqual(await draft(), { ...was, revision: was.revision + 1, body: { ...was.body, title: 'Low water' } });
  assert.deepEqual((await admin.query('SELECT actor FROM edits WHERE revision = $1', [was.revision + 1])).rows, [{ actor: id }]);
});

test('the same call again gives the first answer, even after someone else’s edit, and an old revision is stale', { timeout: 30_000 }, async () => {
  const { id, set } = await connect(), base = (await draft()).revision;
  assert.deepEqual(await set('a', base, 'Once'), { status: 'saved', revision: base + 1 });
  const now = await draft();
  assert.equal((await asJo('POST', '/api/draft', { draftId: DRAFT, operationId: 'jo-1', baseRevision: now.revision, body: { ...now.body, summary: 'Later' } })).json.status, 'saved');
  assert.deepEqual(await set('a', base, 'Once'), { status: 'saved', revision: base + 1 });
  assert.deepEqual(await set('a', base, 'Twice'), { status: 'mismatch' });
  assert.deepEqual(await set('b', base, 'Old'), { status: 'stale' });
  const { revision, body } = await draft();
  assert.deepEqual([revision, body.title, body.summary], [base + 2, 'Once', 'Later']);
  assert.deepEqual(await outcomes(id), [`${base + 1}`, `${base + 1}`, 'mismatch', 'stale']);
});

test('another field, another draft, an artist it wasn’t lent and a made-up identity are refused', { timeout: 30_000 }, async () => {
  const { id, set } = await connect({ fields: ['title', 'artist'], links: { artist: ['sam-ray'] } });
  const other = await asJo('POST', '/api/exhibitions', { title: 'Not lent', operationId: 'not-lent' }); assert.equal(other.status, 201);
  const was = await draft();
  assert.deepEqual(await set('a', was.revision, 'x', { field: 'summary' }), { status: 'denied' });
  // Jo can edit this one. The agent can't, and it looks the same as one that isn't there.
  for (const draftId of [other.json.id, 'nowhere']) assert.deepEqual(await set(`b-${draftId}`, 1, 'x', { draftId }), { status: 'denied' });
  const hidden = await set('c', was.revision, 'alex-lee', { field: 'artist' });
  assert.equal(hidden.status, 'invalid'); assert.deepEqual(Object.keys(hidden.issues), ['artist']);
  for (const extra of [{ actor: jo }, { site: 'elsewhere' }]) assert.deepEqual(await set('d', was.revision, 'x', extra), { status: 'invalid-arguments' });
  assert.deepEqual(await draft(), was);
  assert.equal((await asJo('GET', `/api/exhibitions/${other.json.id}/draft`)).json.draft.body.title, 'Not lent');
  assert.deepEqual(await outcomes(id), ['denied', 'denied', 'denied', 'link artist'], 'what the adapter refused never arrived');
  assert.deepEqual(await set('e', was.revision, 'sam-ray', { field: 'artist' }), { status: 'saved', revision: was.revision + 1 });
});

test('a connected agent stops when it is ended, when its time is up, and when its sponsor loses the field', { timeout: 30_000 }, async () => {
  const [ended, expired, lost] = [await connect(), await connect(), await connect()];
  let base = (await draft()).revision;
  for (const { set } of [ended, expired, lost]) assert.equal((await set('a', base++, `At ${base}`)).status, 'saved');
  assert.equal((await asJo('POST', `/api/agents/${ended.id}/end`, {})).status, 200);
  await admin.query("UPDATE delegations SET expires_at = clock_timestamp() + interval '200 milliseconds' WHERE actor = $1", [expired.id]); await delay(250);
  for (const { set } of [ended, expired]) for (const op of ['a', 'b']) assert.deepEqual(await set(op, base, 'x'), { status: 'invalid-proof' });
  await admin.query("DELETE FROM draft_grants WHERE actor = $1 AND action = 'save' AND field = 'title' AND name = $2", [jo, DRAFT]);
  try { assert.deepEqual(await lost.set('b', base, 'x'), { status: 'denied' }); }
  finally { await admin.query("INSERT INTO draft_grants (site, name, actor, action, field) VALUES ($1, $2, $3, 'save', 'title')", [SITE, DRAFT, jo]); }
  assert.deepEqual(await lost.set('c', base, 'Given back'), { status: 'saved', revision: base + 1 });
});

test('a database outage is unknown, and the same call then saves once', { timeout: 100_000 }, async () => {
  const { id, set } = await connect(), base = (await draft()).revision, print = console.error;
  console.error = () => {}; // The server names each failure there.
  local.compose(state, 'stop', 'db');
  try { assert.deepEqual(await set('a', base, 'After the outage'), { status: 'unknown' }); }
  finally { local.startDatabase(state); console.error = print; }
  assert.deepEqual(await set('a', base, 'After the outage'), { status: 'saved', revision: base + 1 });
  assert.deepEqual(await set('a', base, 'After the outage'), { status: 'saved', revision: base + 1 });
  assert.equal((await draft()).revision, base + 1);
  assert.deepEqual(await outcomes(id), [`${base + 1}`, `${base + 1}`]);
});

test('an agent reads the same structure as the owner’s admin has, for the fields it was lent', { timeout: 30_000 }, async () => {
  const change = async (operationId: string, asked: object) => { const { json } = await asJo('POST', '/api/schema', { operationId, change: asked }); assert.equal(json.status, 'saved', JSON.stringify(json)); return json; };
  const { collection: target } = await change('makers', { make: 'collection', label: 'Maker', plural: 'Makers', nameLabel: 'Name', seenBy: 'everyone', keptBy: 'creators' });
  const { field } = await change('made by', { make: 'field', collection: 'exhibition', base: 1, label: 'Made by', help: 'Who made the work.', type: 'choice', target, shared: true });
  const [iris, oona] = await Promise.all(['Iris', 'Oona'].map(async title => (await asJo('POST', `/api/collections/${target}/entries`, { title, operationId: title })).json.id));
  const { read, set } = await connect({ fields: ['title', field], links: { [field]: [iris] } });
  const { status, ...said } = await read(), all = (await asJo('GET', '/api/schema')).json.collections[0];
  assert.equal(status, 'ok');
  assert.deepEqual(said, { collection: { id: all.id, label: all.label }, fields: all.fields.filter((f: any) => ['title', field].includes(f.id)).map((f: any) =>
    ({ id: f.id, label: f.label, type: f.type, ...(f.help ? { help: f.help } : {}), ...(f.id === field ? { choices: [{ value: iris, label: 'Iris' }] } : {}) })) });
  assert.deepEqual([await read({ draftId: iris }), await read({ draftId: 'nowhere' })], [{ status: 'denied' }, { status: 'denied' }], 'one answer for a name it may only choose and for nothing');
  const { revision } = await draft();
  assert.equal((await set('hidden', revision, oona, { field })).status, 'invalid');
  assert.deepEqual(await set('pick', revision, iris, { field }), { status: 'saved', revision: revision + 1 });
});

test('one let in to the whole site works through the same program, and hears what an agent over HTTP hears', { timeout: 30_000 }, async () => {
  const { id, use, http } = await connect({ reach: { whole: true, saves: true, adds: true, private: false } });
  const site = await use('core_site_read_v1'); assert.deepEqual(site, await http('site')); assert.ok(site.collections[0].main);
  const { entries } = await use('core_entries_find_v1', { collection: 'exhibition' }); assert.deepEqual({ status: 'ok', entries, more: false }, await http('entries', { collection: 'exhibition' })); assert.ok(entries.some((e: any) => e.draftId === DRAFT));
  const pages = await use('core_pages_list_v1'); assert.equal(pages.status, 'stopped', 'this installation has no imported site'); assert.deepEqual(pages, await http('pages'));
  const seen = await use('core_entry_read_v1', { draftId: DRAFT }); assert.deepEqual(seen, await http('entry', { draftId: DRAFT })); assert.equal(seen.revision, (await draft()).revision);
  const saving = { draftId: DRAFT, operationId: 'whole-1', baseRevision: seen.revision, fields: { title: 'Slack water', summary: 'Between tides.' } };
  assert.deepEqual(await use('core_entry_save_v1', saving), { status: 'saved', revision: seen.revision + 1, operationId: 'whole-1' }); assert.deepEqual(await http('draft/save', saving), { status: 'saved', revision: seen.revision + 1 }, 'one receipt, whichever way it is asked for');
  assert.deepEqual([(await draft()).body.title, (await draft()).body.summary], ['Slack water', 'Between tides.']);
  const adding = { collection: 'exhibition', operationId: 'whole-2', title: 'Neap tide' }, made = await use('core_entry_create_v1', adding); assert.equal(made.status, 'created');
  assert.deepEqual(await http('entries/create', adding), { status: 'created', draftId: made.draftId, revision: 1 }); assert.equal((await asJo('GET', `/api/entries/${made.draftId}/draft`)).json.draft.body.title, 'Neap tide');
  for (const args of [{ ...saving, operationId: 'whole-3' }, { ...saving, operationId: 'whole-4', baseRevision: seen.revision + 1, fields: { title: 7 } }, { ...saving, operationId: 'whole-5', draftId: 'nowhere' }]) { const { operationId, ...said } = await use('core_entry_save_v1', args); assert.deepEqual(said, await http('draft/save', args), JSON.stringify(args)); }
  assert.equal((await asJo('POST', `/api/agents/${id}/end`, {})).status, 200);
  for (const [name, args] of [['core_site_read_v1', {}], ['core_entry_save_v1', saving], ['core_entry_create_v1', adding]] as const) assert.equal((await use(name, args)).status, 'invalid-proof', name);
});
