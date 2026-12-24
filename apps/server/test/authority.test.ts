import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';
import { adminPool, forServing, identityPool, setUp } from '../src/database.ts';
import { addFixture, DRAFT, SITE } from '../src/fixture.ts';
import { addPerson } from '../src/identity.ts';
import { compose, fixtureLogin, localState, startDatabase } from '../src/local.ts';
import { serve } from '../src/serve.ts';
import { endSessions } from '../src/sessions.ts';

// The same edits with the same rights, three ways: a signed-in person as the Workbench sends them, an agent's token over
// HTTP, and the real MCP program with such a token. One real server and PostgreSQL. Everyone and everything is invented.
const dir = fileURLToPath(new URL('../../../.wiblet-local/test/', import.meta.url));
const state = await localState(dir), database = { ...state.database, database: `authority_${Date.now()}` };
const login = fixtureLogin(dir), pat = { name: 'Pat Example', email: 'pat@example.test', password: login.password };
const files = mkdtempSync(join(tmpdir(), 'wiblet-authority-'));
const FIELDS = ['title', 'opens', 'closes', 'artist', 'cover', 'summary'];
let running: Awaited<ReturnType<typeof serve>>, admin: Pool, jo: string, patId: string, owner: string, relay: Server, lose = false;
const programs: ChildProcessWithoutNullStreams[] = [];

before(async () => {
  startDatabase(state);
  const root = adminPool(state.database); await root.query(`CREATE DATABASE ${database.database}`); await root.end();
  await setUp(database, state.secret); await addFixture(database, state.secret, login);
  const accounts = identityPool(database); patId = await addPerson(accounts, state.secret, pat); await accounts.end();
  admin = adminPool(database); jo = (await admin.query('SELECT id FROM identity."user" WHERE email = $1', [login.email])).rows[0].id;
  // Sam Ray may be linked to. Alex Lee is here too, but nobody lends him. The third is on another site.
  await admin.query("INSERT INTO link_grants VALUES ($1, 'artist', 'sam-ray', $2)", [SITE, patId]);
  await admin.query("INSERT INTO link_targets VALUES ('elsewhere', 'artist', 'theirs', 'Private name')");
  const entry = join(files, 'main.ts'); writeFileSync(entry, '');
  running = await serve({ port: 0, secret: state.secret, database: forServing(database), site: SITE, draft: DRAFT, entry });
  owner = await signIn(login);
  // Passes everything on, but can lose an answer after the server has given it.
  relay = createServer((req, res) => {
    const { host, port } = new URL(running.origin);
    req.pipe(request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: { ...req.headers, host }, agent: false }, async from => {
      const all: Buffer[] = []; for await (const chunk of from) all.push(chunk);
      if (lose) { lose = false; return void res.destroy(); }
      res.writeHead(from.statusCode!, from.headers).end(Buffer.concat(all));
    }));
  });
  await new Promise<void>(ok => relay.listen(0, '127.0.0.1', ok));
});
after(async () => { for (const p of programs) p.kill(); relay?.close(); await running?.stop(); await admin?.end(); compose(state, 'stop', 'db'); });

type Said = { [name: string]: unknown };
let visitor = 1;
/** The body of a 200. Anything else is told apart by its status. */
function http(method: string, path: string, body?: unknown, headers: object = {}, port = new URL(running.origin).port, from = '127.0.0.1'): Promise<{ said: Said; cookie: string }> {
  return new Promise(ok => {
    request({ host: '127.0.0.1', port, localAddress: from, method, path, agent: false, headers: { host: new URL(running.origin).host, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.setEncoding('utf8').on('data', c => { text += c; }).on('end', () => ok({ said: { ...(res.statusCode === 200 ? {} : { http: res.statusCode }), ...JSON.parse(text) }, cookie: String(res.headers['set-cookie']?.[0]).split(';')[0]! }));
    }).on('error', () => ok({ said: { http: 'no answer' }, cookie: '' })).end(body ? JSON.stringify(body) : undefined);
  });
}
const asPerson = async (cookie: string, method: string, path: string, body?: unknown, port?: string) => (await http(method, path, body, { cookie, ...(method === 'POST' ? { origin: running.origin } : {}) }, port)).said as any;
const signIn = async ({ email, password }: { email: string; password: string }) => {
  const { said, cookie } = await http('POST', '/api/auth/sign-in/email', { email, password }, { origin: running.origin }, undefined, `127.0.0.${++visitor}`);
  assert.ok(said.user); return cookie;
};
const at = (draft: string) => `/api/exhibitions/${draft}/draft`;
const joChanges = async (draft: string, change: object) => {
  const now = (await asPerson(owner, 'GET', at(draft))).draft;
  assert.equal((await asPerson(owner, 'POST', at(draft), { draftId: draft, operationId: `jo-${now.revision}`, baseRevision: now.revision, body: { ...now.body, ...change } })).status, 'saved');
};
async function exhibition(name: string, title: string, site = SITE, who = [jo], fields = FIELDS) {
  await admin.query('SELECT create_draft($1, $2, $3::text[])', [site, name, FIELDS]);
  await admin.query("INSERT INTO draft_grants SELECT $1, $2, a, action, field FROM unnest($3::text[]) a, unnest('{read,save}'::text[]) action, unnest($4::text[]) field", [site, name, who, fields]);
  if (site === SITE) await joChanges(name, { title, summary: 'Private words' });
}
async function untilWaiting() {
  for (let i = 0; i < 200; i++) { if ((await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [database.database])).rows[0].n) return; await delay(20); }
  assert.fail('nothing waited for the lock');
}

type Route = 'person' | 'http' | 'mcp';
interface Way {
  route: Route;
  /** Its own exhibition, at revision 1. Title and artist are lent; nothing else in it is shown. */
  draft: string;
  /** Whom the grants and the record name, and whose loss of access counts: the person, or the agent's sponsor. */
  id: string; behind: string;
  save(operationId: string, baseRevision: number, field: string, value: unknown, more?: { to?: string; extra?: object }): Promise<Said>;
}
/** Equal rights by each way in: reading and saving title and artist of one exhibition, and linking to one artist. Or two other fields, one of them a link. */
async function arrive(route: Route, draft: string, lossy: boolean, fields = ['title', 'artist'], links: { [field: string]: string[] } = { artist: ['sam-ray'] }): Promise<Way> {
  await exhibition(draft, 'Tides', SITE, [jo], [...new Set([...FIELDS, ...fields])]);
  const port = lossy ? String((relay.address() as { port: number }).port) : undefined;
  if (route === 'person') {
    await admin.query("INSERT INTO draft_grants SELECT $1, $2, $3, action, field FROM unnest('{read,save}'::text[]) action, unnest($4::text[]) field", [SITE, draft, patId, fields]);
    const cookie = await signIn(pat), { body } = (await asPerson(cookie, 'GET', at(draft))).draft;
    assert.deepEqual(body, Object.fromEntries(fields.map(f => [f, f === 'title' ? 'Tides' : null])));
    // The Workbench sends the whole body it was shown, with the change. A repeat sends the same body again.
    return { route, draft, id: patId, behind: patId, save: (operationId, baseRevision, field, value, { to = draft, extra } = {}) =>
      asPerson(cookie, 'POST', at(to), { draftId: to, operationId, baseRevision, body: { ...(to === draft ? body : {}), [field]: value }, ...extra }, port) };
  }
  const issued = await asPerson(owner, 'POST', '/api/agents', { client: 'Example agent', draftId: draft, fields, links }), { id, token } = issued;
  assert.equal(issued.http, 201);
  const given = (operationId: string, baseRevision: number, field: string, value: unknown, { to = draft, extra = {} }: { to?: string; extra?: object } = {}) => ({ draftId: to, operationId, baseRevision, field, value, ...extra });
  if (route === 'http') return { route, draft, id, behind: jo, save: async (...edit) => (await http('POST', '/api/agent/draft/set-field', given(...edit), { authorization: `Bearer ${token}` }, port)).said };

  const path = join(files, id); writeFileSync(path, `${token}\n`, { mode: 0o600 });
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/mcp/stdio.ts', import.meta.url))], { stdio: 'pipe', env: { PATH: process.env.PATH, WIBLET_AGENT_PORT: port ?? new URL(running.origin).port, WIBLET_AGENT_TOKEN_FILE: path } });
  programs.push(child);
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator](); let next = 0;
  const ask = async (method: string, params: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++next, method, params })}\n`); return JSON.parse((await lines.next()).value!).result; };
  await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } });
  return { route, draft, id, behind: jo, save: async (...edit) => { const { operationId: _, ...said } = (await ask('tools/call', { name: 'core_entry_set_field_v1', arguments: given(...edit) })).structuredContent; return said; } };
}

/** One value for all three, or one each where they properly differ. The server guide says why each of those does. */
type Each<T> = { all: T } | { [route in Route]: T };
const its = <T>(each: Each<T>, route: Route): T => 'all' in each ? each.all : each[route];
interface Case {
  name: string;
  does(way: Way): Promise<Said[]>;
  answers: Each<Said[]>;
  /** What differs from the start, and how many edits this actor has there. */
  stored: Each<[change: object, edits: number]>;
  /** This actor's entries on that exhibition, oldest first, as its owner reads them. */
  record: Each<string[]>;
  /** What its owner reads of how this actor came and went. Left out, only that it came. */
  access?: Each<string[]>;
  lossy?: true;
}
const saved = (revision: number) => ({ status: 'saved', revision }), denied = { status: 'denied' }, none: [object, number] = [{}, 0];
const notThis = { status: 'invalid', issues: { artist: 'This isn’t available to you. Choose another.' } };
/** The person's cookie or the agent's token no longer proves anyone. */
const over = { person: { http: 401, error: 'signed-out' }, http: { http: 401, error: 'invalid-proof' }, mcp: { status: 'invalid-proof' } };
const change = (sql: string, ...values: unknown[]) => admin.query(sql, values);

const cases: Case[] = [
  { name: 'an allowed word', does: async w => [await w.save('a', 1, 'title', 'Low water')],
    answers: { all: [saved(2)] }, stored: { all: [{ title: 'Low water' }, 1] }, record: { all: ['saved 2'] } },
  { name: 'an allowed relationship', does: async w => [await w.save('a', 1, 'artist', 'sam-ray')],
    answers: { all: [saved(2)] }, stored: { all: [{ artist: 'sam-ray' }, 1] }, record: { all: ['saved 2'] } },
  { name: 'an old revision', does: async w => { await joChanges(w.draft, { summary: 'Private and newer' }); return [await w.save('a', 1, 'title', 'Too old')]; },
    answers: { all: [{ status: 'stale' }] }, stored: { all: [{ summary: 'Private and newer' }, 0] }, record: { all: ['refused stale'] } },
  // One that is here, one on another site and one that is nowhere.
  { name: 'a relationship that wasn’t given, and one that doesn’t exist', does: async w => [await w.save('a', 1, 'artist', 'alex-lee'), await w.save('b', 1, 'artist', 'theirs'), await w.save('c', 1, 'artist', 'nobody')],
    answers: { all: [notThis, notThis, notThis] }, stored: { all: none }, record: { all: Array(3).fill('refused invalid') } },
  { name: 'a field that wasn’t given, and one that doesn’t exist', does: async w => [await w.save('a', 1, 'summary', 'x'), await w.save('b', 1, 'nothing', 'x')],
    answers: { all: [denied, denied] }, stored: { all: none }, record: { all: ['refused denied', 'refused denied'] } },
  { name: 'a grant that has run out', does: async w => {
    await change("UPDATE draft_grants SET expires_at = now() - interval '1 second' WHERE actor = $1 AND name = $2 AND field = 'title' AND action = 'save'", w.id, w.draft);
    await change("UPDATE link_grants SET expires_at = now() - interval '1 second' WHERE actor = $1", w.id);
    try { return [await w.save('a', 1, 'title', 'Too late'), await w.save('b', 1, 'artist', 'sam-ray')]; }
    finally { await change('UPDATE link_grants SET expires_at = NULL WHERE actor = $1', w.id); } },
    answers: { all: [denied, notThis] }, stored: { all: none }, record: { all: ['refused denied', 'refused invalid'] } },
  { name: 'a session or delegation that has run out', does: async w => {
    if (w.route === 'person') await change('UPDATE identity.session SET "expiresAt" = now() - interval \'1 second\' WHERE "userId" = $1', w.id);
    else await change('UPDATE delegations SET expires_at = clock_timestamp() WHERE actor = $1', w.id);
    return [await w.save('a', 1, 'title', 'Too late')]; },
    answers: { person: [over.person], http: [over.http], mcp: [over.mcp] }, stored: { all: none }, record: { person: [], http: ['refused denied'], mcp: ['refused denied'] },
    access: { person: ['signed-in', 'removed'], http: ['issued'], mcp: ['issued'] } }, // Both were done by hand, in the database.
  { name: 'an exhibition that wasn’t given, one on another site, and one that never existed', does: async w => {
    const other = `${w.draft}-other`, far = `${w.draft}-far`;
    await exhibition(other, 'Private title'); await exhibition(far, '', 'elsewhere', [w.id]); // This actor may do anything to the far one, there.
    const said = [await w.save('a', 1, 'title', 'x', { to: other }), await w.save('b', 0, 'title', 'x', { to: far }), await w.save('c', 0, 'title', 'x', { to: 'never' })];
    assert.deepEqual(await record(other, w), ['refused denied'], 'its owner can see that');
    assert.equal((await change('SELECT count(*)::int AS n FROM edits e JOIN site_drafts m USING (draft) WHERE m.name = ANY ($1)', [other, far])).rows[0].n, 1, 'only the title it began with');
    return said; },
    answers: { all: [denied, denied, denied] }, stored: { all: none }, record: { all: [] } },
  { name: 'a request that says who and where', does: async w => [await w.save('a', 1, 'title', 'As told', { extra: { site: 'elsewhere', actor: jo } })],
    answers: { person: [saved(2)], http: [{ status: 'invalid' }], mcp: [{ status: 'invalid-arguments' }] },
    stored: { person: [{ title: 'As told' }, 1], http: none, mcp: none }, record: { person: ['saved 2'], http: ['refused invalid'], mcp: [] } },
  { name: 'the same request again after its answer was lost', lossy: true, does: async w => {
    lose = true; const first = await w.save('a', 1, 'title', 'Once');
    await joChanges(w.draft, { summary: 'Private and later' });
    return [first, await w.save('a', 1, 'title', 'Once')]; },
    answers: { person: [{ http: 'no answer' }, saved(2)], http: [{ http: 'no answer' }, saved(2)], mcp: [{ status: 'unknown' }, saved(2)] },
    stored: { all: [{ title: 'Once', summary: 'Private and later' }, 1] }, record: { person: ['saved 2'], http: ['saved 2', 'repeated 2'], mcp: ['saved 2', 'repeated 2'] } },
  { name: 'an operation ID used again for something else', does: async w => [await w.save('a', 1, 'title', 'First'), await w.save('a', 1, 'title', 'Second')],
    answers: { all: [saved(2), { status: 'mismatch' }] }, stored: { all: [{ title: 'First' }, 1] }, record: { all: ['saved 2', 'refused mismatch'] } },
  // What Undo does: the old value again, as an edit of its own. The server stays up while PostgreSQL restarts.
  { name: 'the same request again after its value was put back and PostgreSQL restarted', does: async w => {
    const said = [await w.save('a', 1, 'title', 'Low water'), await w.save('undo', 2, 'title', 'Tides')];
    // A pool of its own, because the others still hold connections that the restart ended.
    const started = async () => { const fresh = adminPool(database); try { return (await fresh.query('SELECT pg_postmaster_start_time() AS at')).rows[0].at.getTime(); } finally { await fresh.end(); } };
    const before = await started();
    compose(state, 'stop', 'db'); startDatabase(state);
    assert.notEqual(await started(), before);
    return [...said, await w.save('a', 1, 'title', 'Low water')]; },
    answers: { all: [saved(2), saved(3), saved(2)] }, stored: { all: [{}, 2] },
    record: { person: ['saved 2', 'saved 3'], http: ['saved 2', 'saved 3', 'repeated 2'], mcp: ['saved 2', 'saved 3', 'repeated 2'] } },
  { name: 'values that can’t be stored', does: async w => [await w.save('a', 1, 'title', 'a\0b'), await w.save('b', 1, 'artist', 7), await w.save('c', 1, 'artist', { name: 'Sam Ray' })],
    answers: { person: Array(3).fill({ status: 'invalid' }), http: Array(3).fill({ status: 'invalid' }), mcp: [{ status: 'invalid' }, { status: 'invalid' }, { status: 'invalid-arguments' }] },
    stored: { all: none }, record: { person: Array(3).fill('refused invalid'), http: Array(3).fill('refused invalid'), mcp: Array(2).fill('refused invalid') } },
  { name: 'a value of the wrong kind', does: async w => [await w.save('a', 1, 'title', 42), await w.save('b', 1, 'title', true)],
    answers: { all: Array(2).fill({ status: 'invalid', issues: { title: 'This has to be text.' } }) }, stored: { all: none }, record: { all: Array(2).fill('refused invalid') } },
  { name: 'access that ends while connected, and is given back', does: async w => {
    const said = [await w.save('a', 1, 'title', 'While allowed')];
    await change("DELETE FROM draft_grants WHERE name = $1 AND actor = $2 AND field = 'title' AND action = 'save'", w.draft, w.behind);
    said.push(await w.save('b', 2, 'title', 'Not allowed'), await w.save('a', 1, 'title', 'While allowed'));
    await change("INSERT INTO draft_grants VALUES ($1, $2, $3, 'save', 'title')", SITE, w.draft, w.behind);
    return [...said, await w.save('c', 2, 'title', 'Allowed again')]; },
    answers: { all: [saved(2), denied, denied, saved(3)] }, stored: { all: [{ title: 'Allowed again' }, 2] }, record: { all: ['saved 2', 'refused denied', 'refused denied', 'saved 3'] } },
  { name: 'a session or delegation ended while a save waits', does: async w => {
    const holder = await admin.connect();
    try {
      await holder.query('BEGIN');
      // A save holds its session before anything else, so it is one arriving as that ends that waits. An agent's waits for the draft.
      if (w.route === 'person') await holder.query('DELETE FROM identity.session WHERE "userId" = $1', [w.id]); else await holder.query('SELECT FROM drafts FOR UPDATE');
      const saving = w.save('a', 1, 'title', 'Too late'); await untilWaiting();
      if (w.route !== 'person') assert.deepEqual(await asPerson(owner, 'POST', `/api/agents/${w.id}/end`, {}), { status: 'ended' });
      await holder.query('COMMIT');
      return [await saving, await w.save('b', 1, 'title', 'Later still')];
    } finally { await holder.query('ROLLBACK'); holder.release(); } },
    answers: { person: [over.person, over.person], http: [denied, over.http], mcp: [denied, over.mcp] }, stored: { all: none }, record: { person: [], http: ['refused denied', 'refused denied'], mcp: ['refused denied', 'refused denied'] },
    access: { person: ['signed-in', 'removed'], http: ['issued', 'ended'], mcp: ['issued', 'ended'] } }, // The session by hand, in the database.
  { name: 'a live session ended by the operator, or an agent by the owner', does: async w => {
    const said = [await w.save('a', 1, 'title', 'While live')];
    if (w.route === 'person') assert.ok((await endSessions(database, pat.email)).ended); else assert.deepEqual(await asPerson(owner, 'POST', `/api/agents/${w.id}/end`, {}), { status: 'ended' });
    return [...said, await w.save('b', 2, 'title', 'Too late'), await w.save('a', 1, 'title', 'While live')]; },
    answers: { person: [saved(2), over.person, over.person], http: [saved(2), over.http, over.http], mcp: [saved(2), over.mcp, over.mcp] }, stored: { all: [{ title: 'While live' }, 1] },
    record: { person: ['saved 2'], http: ['saved 2', 'refused denied', 'refused denied'], mcp: ['saved 2', 'refused denied', 'refused denied'] },
    access: { person: ['signed-in', 'ended'], http: ['issued', 'ended'], mcp: ['issued', 'ended'] } },
];

async function record(draft: string, way: Way): Promise<string[]> {
  const said = await asPerson(owner, 'GET', `/api/exhibitions/${draft}/activity`);
  assert.equal(said.status, 'ok');
  assert.doesNotMatch(JSON.stringify(said), /Private|water|Too |artist|title/i, 'no value and no field');
  return said.activity.filter((a: any) => (a.agent?.id ?? a.person.id) === way.id && !['issued', 'ended'].includes(a.what)).map((a: any) => {
    assert.deepEqual(a.person, way.route === 'person' ? { id: patId, name: 'Pat Example' } : { id: jo, name: 'Jo Example' }); // An agent's sponsor.
    return `${a.what} ${a.revision ?? a.reason}`;
  }).reverse();
}

const signIns = async (): Promise<any[]> => { const said = await asPerson(owner, 'GET', '/api/sign-ins'); assert.equal(said.status, 'ok'); return said.signIns; };
/** Since then, oldest first. A person's sessions from earlier cases can end with this one, so each word counts once. */
async function comings(way: Way, since: number): Promise<string[]> {
  const agents = way.route === 'person' ? [] : (await asPerson(owner, 'GET', `/api/exhibitions/${way.draft}/activity`)).activity.filter((a: any) => a.agent?.id === way.id && ['issued', 'ended'].includes(a.what));
  const all = way.route === 'person' ? (await signIns()).filter(s => s.id > since && s.person.id === way.id) : agents;
  for (const { person } of all) assert.deepEqual(person, way.route === 'person' ? { id: patId, name: 'Pat Example' } : { id: jo, name: 'Jo Example' });
  return [...new Set<string>(all.map((a: any) => a.what).reverse())];
}

for (const [n, { name, does, answers, stored, record: kept, access, lossy }] of cases.entries()) test(name, { timeout: 60_000 }, async () => {
  for (const route of ['person', 'http', 'mcp'] as const) {
    const since = (await signIns())[0].id;
    const way = await arrive(route, `case-${n}-${route}`, !!lossy), said = await does(way);
    assert.deepEqual(said, its(answers, route), route);
    assert.doesNotMatch(JSON.stringify(said), /Private/, route);
    const [changed, edits] = its(stored, route), now = (await asPerson(owner, 'GET', at(way.draft))).draft;
    assert.deepEqual(now.body, { title: 'Tides', opens: null, closes: null, artist: null, cover: null, summary: 'Private words', ...changed }, route);
    assert.equal((await change('SELECT count(*)::int AS n FROM edits e JOIN site_drafts m USING (draft) WHERE m.name = $1 AND e.actor = $2', way.draft, way.id)).rows[0].n, edits, route);
    assert.deepEqual(await record(way.draft, way), its(kept, route), route);
    assert.deepEqual(await comings(way, since), access ? its(access, route) : route === 'person' ? ['signed-in'] : ['issued'], route);
  }
});

test('fields and artists that the owner made in the admin are decided the same three ways', { timeout: 60_000 }, async () => {
  const change = async (operationId: string, asked: object) => { const said = await asPerson(owner, 'POST', '/api/schema', { operationId, change: asked }); assert.equal(said.status, 'saved', JSON.stringify(said)); return said; };
  const { collection } = await change('makers', { make: 'collection', label: 'Maker', plural: 'Makers', nameLabel: 'Name', seenBy: 'owners', keptBy: 'owners' });
  await change('credit', { make: 'field', collection: 'exhibition', base: 1, label: 'Credit', type: 'text', shared: false });
  const { field: by } = await change('by', { make: 'field', collection: 'exhibition', base: 2, label: 'Made by', type: 'choice', target: collection, shared: false });
  const make = async (title: string) => (await asPerson(owner, 'POST', `/api/collections/${collection}/entries`, { title, operationId: title })).id as string;
  const iris = await make('Iris Calloway'), oona = await make('Oona Hidden');
  // Pat may read one of them, and so may choose it. Nobody lends the other.
  await admin.query("INSERT INTO draft_grants VALUES ($1, $2, $3, 'read', 'name')", [SITE, iris, patId]);

  const ends = [];
  for (const route of ['person', 'http', 'mcp'] as const) {
    const w = await arrive(route, `made-${route}`, false, ['credit', by], { [by]: [iris] });
    const answers = [await w.save('a', 1, 'credit', 42), await w.save('b', 1, by, oona), await w.save('c', 1, by, 'nobody'), await w.save('d', 1, 'credit', 'Photo: Ash'),
      await w.save('d', 1, 'credit', 'Photo: Ash'), await w.save('d', 1, 'credit', 'Other')];
    const { rows: [now] } = await admin.query('SELECT d.revision, d.body FROM site_drafts m, read_draft(m.draft) d WHERE m.name = $1', [w.draft]);
    // The one they may only read can be chosen, and not renamed.
    const picked = await (await arrive(route, `picks-${route}`, false, ['title', by], { [by]: [iris] })).save('f', 1, by, iris);
    ends.push({ answers, picked, body: now.body, renaming: (await w.save('e', 1, 'name', 'Mine', { to: iris })).status });
    assert.ok(!/Oona|Iris/.test(JSON.stringify(answers)) && !JSON.stringify(answers).includes(oona), 'no answer names one');
    const { rows } = await admin.query('SELECT actor, operation FROM edits e JOIN site_drafts m USING (draft) WHERE m.name = $1 AND operation = $2', [w.draft, 'd']);
    assert.deepEqual(rows, [{ actor: w.id, operation: 'd' }], 'one edit, by whoever it was');
  }
  const refused = { status: 'invalid', issues: { [by]: 'This isn’t available to you. Choose another.' } }, saved = { status: 'saved', revision: 2 };
  assert.deepEqual(ends[0], { answers: [{ status: 'invalid', issues: { credit: 'This has to be text.' } }, refused, refused, saved, saved, { status: 'mismatch' }], picked: saved,
    body: { title: 'Tides', opens: null, closes: null, artist: null, cover: null, summary: 'Private words', credit: 'Photo: Ash', [by]: null }, renaming: 'denied' });
  assert.deepEqual([ends[1], ends[2]], [ends[0], ends[0]]);
});
