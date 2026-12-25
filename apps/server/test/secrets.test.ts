// Secrets from the admin on: over HTTP on the real server, to three real live sides and a made-up service. This test does what the browser does,
// with the same code to seal. apps/server/browser/secrets.check.ts has the screen. Everyone and every value is invented.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { introduce, peerFile, sealingFile, selfFile, STAGES, type Stage } from '../../bridge/src/folder.ts';
import { keepStage } from '../../bridge/src/keeper.ts';
import { service } from '../../bridge/test/service.ts';
import { digestOf, type Need, type Seen, type Uses } from '../../../internal/bridge/need.ts';
import { fingerprintOf, grouped, seal } from '../../../internal/bridge/seal.ts';
import { draftsPool } from '../src/database.ts';
import { importSite } from '../src/import.ts';
import { keepInstallation, newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openStages } from '../src/releases/installed.ts';
import { connectionsOf, handOver, reconcileKept } from '../src/secrets.ts';
import { goOnFrom } from '../src/bridge.ts';
import { bridgeWorld, here, until, wait } from './bridge-kit.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { keyed, nowhere, type Keyed } from './secrets-kit.ts';

const w = await bridgeWorld(), s = await service(), work = mkdtempSync(join(tmpdir(), 'wiblet-secrets-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, SITE = 'ninefold-yard';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const KEY = 'made-up-key-0123456789abcdef', NEWER = 'made-up-key-that-is-newer-42', SIGNING = 'made-up/signing+words==', me = `${s.origin}/v1/me`;
const mail: Need = { plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', test: 'made-up', call: { as: 'bearer', to: [`${s.origin}/v1/`], try: me } };
const hook: Need = { plugin: 'mail', of: 'Mail', name: 'hook', title: 'Signing secret', for: 'knowing that a message is from the service', optional: true, checks: { hash: 'sha256', as: 'hex' } };
let devFailed = false, devReads = 0;
let holdDevRead: (() => Promise<void>) | undefined;
let needs: { [stage in Stage]?: Need[] } = {}, state: Installation, on: Running, owner: string;
const live = {} as Record<Stage, Keyed>, every: Keyed[] = [], said: string[] = [], printed: string[] = [];
const start = async (stage: Stage, env: Record<string, string> = {}) => { const one = live[stage] = await keyed(w, stage, { CA: s.ca, ...env }); every.push(one); return one; };
const who = (name: string) => ({ name: `${name} Example`, email: `${name.toLowerCase()}@example.test`, password: `synthetic words for ${name}` }), ada = who('Ada'), bo = who('Bo');
const http = async (cookie: string | undefined, method: string, path: string, body?: unknown, more = {}) => { if (body !== undefined) said.push(JSON.stringify(body)); const r = await on.http(method, path, { cookie, ...(body === undefined ? {} : { body }), ...more }); said.push(r.text); return r; };
const see = async (cookie = owner): Promise<Seen> => { const r = await http(cookie, 'GET', '/api/secrets'); assert.equal(r.status, 200, r.text); return r.json; };
const change = async (asked: object, operationId: unknown = randomUUID(), cookie = owner) => { const r = await http(cookie, 'POST', '/api/secrets', { operationId, change: asked }); assert.equal(r.status, 200, r.text); return r.json; };
/** As the screen does it: with what it was shown, sealed for one stage and for what it is for there. */
async function copyFor(value: string, id: Stage, name = 'key', seen?: Seen) {
  const now = seen ?? await see(), { key, epoch } = now.stages.find(x => x.id === id)!, { digest } = now.needs.find(n => n.name === name)!.at[id]!;
  return { sealed: await seal(key!, value, { installation: now.installation, stage: id, plugin: 'mail', name, use: digest }), to: await fingerprintOf(key!), epoch, digest };
}
async function put(value: string, stages: Stage[], name = 'key', more: object = {}) {
  const seen = await see(); return { do: 'put', plugin: 'mail', name, reuse: false, stages: Object.fromEntries(await Promise.all(stages.map(async id => [id, await copyFor(value, id, name, seen)]))), ...more };
}
const reuse = (value: string) => put(value, ['dev'], 'key', { reuse: true });
const uses = (stage: Stage, to: Uses) => change({ do: 'use', plugin: 'mail', stage, uses: to });
const at = async (stage: Stage, name = 'key') => (await see()).needs.find(n => n.name === name)!.at[stage]!;
const waiting = async () => (await on.admin.query('SELECT stage, name, what, given FROM bridges.waiting ORDER BY stage, name')).rows;
const reached = (...stages: Stage[]) => until(`${stages.join()} can be asked`, async () => (await see()).stages.filter(x => stages.includes(x.id as Stage) && x.reached).length === stages.length);

before(async () => {
  for (const to of ['log', 'error'] as const) { const was = console[to]; console[to] = (...all: unknown[]) => { printed.push(all.join(' ')); was(...all); }; }
  for (const stage of STAGES) { await keepStage(w.server, stage, w.lives(stage)); introduce(w.admins(stage), w.lives(stage)); await start(stage); }
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders), bridges: { ...w.bridges, fresh: 30, installation: state.id, needs: async (stage: Stage) => {
    if (stage === 'dev') devReads++;
    if (devFailed && stage === 'dev') throw new Error('unavailable development manifest');
    const snapshot = needs[stage] ?? [];
    if (stage === 'dev' && holdDevRead) { const hold = holdDevRead; holdDevRead = undefined; await hold(); }
    return snapshot;
  } } });
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201); owner = await on.signIn(ada);
  await importSite(state.database, fileURLToPath(new URL('../../../projects/gallery', import.meta.url)));
  await openStages(state.database, folders, { dev: 'http://127.0.0.1:4323', test: 'http://127.0.0.1:4322', production: 'http://127.0.0.1:4324' }, 'solo', async () => { throw new Error('nobody else'); });
});
beforeEach(() => { s.on.right = KEY; s.on.status = 0; s.came.length = 0; });
after(async () => { s.stop(); await on?.stop(); await w.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

test('while nothing needs a secret, there is no sign of any of this', async () => {
  const { link } = (await http(owner, 'POST', '/api/people', { operationId: 'cy', change: { do: 'invite', name: 'Cy Example', email: 'cy@example.test', jobs: ['editor'] } })).json; await http(undefined, 'POST', '/api/join', { code: link.code, password: ada.password }); const editor = await on.signIn({ email: 'cy@example.test', password: ada.password });
  for (const who of [owner, editor]) for (const [method, body] of [['GET'], ['POST', { operationId: 'a', change: { do: 'use', plugin: 'mail', stage: 'dev', uses: 'off' } }]] as const) { const r = await http(who, method, '/api/secrets', body); assert.equal(r.status, 404, r.text); assert.ok(!r.text.includes(state.id)); } assert.ok(!('secrets' in (await http(owner, 'GET', '/api/installation')).json));
  devFailed = true;
  try {
    assert.equal((await http(owner, 'GET', '/api/installation')).json.secrets, true);
    const unknown = await see();
    assert.deepEqual(unknown.kept, []);
    assert.equal(unknown.stages.find(s => s.id === 'dev')?.trouble, 'needs');
  } finally { devFailed = false; }
  needs = { dev: [mail, hook], test: [mail, hook], production: [mail, hook] };
  assert.equal((await http(owner, 'GET', '/api/installation')).json.secrets, true); await reached(...STAGES);
});

test('a plugin called constructor gets its own policy and appears for an owner', async () => {
  const odd = { ...mail, plugin: 'constructor', name: 'constructor' }, old = needs;
  try {
    needs = { dev: [odd] };
    const policy = await connectionsOf(on.admin, 'dev', [odd]);
    assert.equal(Object.values(policy)[0]!.needs[odd.name], digestOf(odd));
    const seen = await see();
    assert.equal(seen.uses['constructor']!.dev, 'separate');
    assert.equal(seen.needs[0]!.plugin, 'constructor');
    assert.equal(Object.hasOwn(Object, 'dev'), false);
  } finally { needs = old; }
});

test('only an owner sees names or changes anything, and never an agent, an editor or a page elsewhere', async () => {
  const asked = await put(KEY, ['dev']); assert.deepEqual([(await http(undefined, 'GET', '/api/secrets')).status, (await http(undefined, 'POST', '/api/secrets', { operationId: 'a', change: asked })).status], [401, 401]);
  const { link } = (await http(owner, 'POST', '/api/people', { operationId: 'bo', change: { do: 'invite', name: bo.name, email: bo.email, jobs: ['editor', 'reviewer'] } })).json;
  assert.equal((await http(undefined, 'POST', '/api/join', { code: link.code, password: bo.password })).status, 201); const theirs = await on.signIn(bo);
  assert.deepEqual([(await http(theirs, 'GET', '/api/secrets')).json, await change(asked, 'a', theirs), await change({ do: 'use', plugin: 'mail', stage: 'production', uses: 'separate' }, 'b', theirs)], [{ status: 'denied' }, { status: 'denied' }, { status: 'denied' }]);
  assert.ok(!('secrets' in (await http(theirs, 'GET', '/api/installation')).json), 'not even that there are any');
  for (const more of [{ origin: 'http://elsewhere.example.test' }, { origin: null }, { 'sec-fetch-site': 'cross-site' }]) assert.equal((await http(owner, 'POST', '/api/secrets', { operationId: 'c', change: asked }, more)).status, 403);
  assert.equal((await http(owner, 'POST', '/api/secrets', { operationId: 'c', change: asked }, { 'content-type': 'text/plain' })).status, 415);
  // An agent with everything an owner can give one, by its token, and then in its own name with a row that says it owns the site.
  const issued = (await http(owner, 'POST', '/api/agents', { client: 'Agent', operationId: randomUUID(), hours: 1, reach: { whole: true, collections: [], entries: [], saves: true, adds: true, private: true } })).json; assert.ok(issued.token, JSON.stringify(issued));
  const bearer = { authorization: `Bearer ${issued.token}` }; assert.deepEqual([(await http(undefined, 'GET', '/api/secrets', undefined, bearer)).status, (await http(undefined, 'POST', '/api/secrets', { operationId: 'd', change: asked }, bearer)).status], [401, 401]);
  assert.doesNotMatch((await http(undefined, 'POST', '/api/agent/site', {}, { ...bearer, origin: null })).text, /API key|Signing secret/);
  const drafts = draftsPool(state.database);
  try {
    await on.admin.query('INSERT INTO site_owners VALUES ($1, $2)', [SITE, issued.id]);
    assert.equal((await drafts.query('SELECT bridges.read_secrets($1, $2) AS said', [SITE, issued.id])).rows[0].said, null);
    assert.deepEqual(JSON.parse((await drafts.query("SELECT bridges.change_secrets($1, $2, 'e', 'x', $3::jsonb) AS said", [SITE, issued.id, JSON.stringify({ do: 'use', plugin: 'mail', uses: 'off', stages: { dev: {} } })])).rows[0].said), { status: 'denied' });
    for (const sql of ['SELECT * FROM bridges.secret_acts', "INSERT INTO bridges.connections VALUES ('dev', 'mail', 'off')", "UPDATE bridges.waiting SET by = 'x'", "SELECT bridges.may_secrets('x', 'x')"]) await assert.rejects(drafts.query(sql), /permission denied/, sql);
  } finally { await on.admin.query('DELETE FROM site_owners WHERE actor = $1', [issued.id]); await drafts.end(); }
  assert.deepEqual([await waiting(), (await on.admin.query('SELECT * FROM bridges.secret_acts')).rows], [[], []]);
});

test('an owner sees what each is for and where it goes, types it, and turns it on', async () => {
  const seen = await see(); assert.deepEqual(seen.stages.map(({ key: _, ...x }) => x), [{ id: 'dev', label: 'Development', reached: true, trouble: null, epoch: 1 }, { id: 'test', label: 'Test site', reached: true, trouble: null, epoch: 1 }, { id: 'production', label: 'Production', reached: true, trouble: null, epoch: 1 }]);
  assert.deepEqual(seen.uses, { mail: { dev: 'separate', test: 'separate', production: 'off' } }, 'nothing is real on Production until someone says so');
  const { at: stages, ...need } = seen.needs[0]!; assert.deepEqual(need, { plugin: 'mail', of: 'Mail', name: 'key', title: 'API key', for: 'sending mail', test: 'made-up' }); assert.deepEqual({ ...stages.dev, held: null }, { digest: digestOf(mail), to: [`${s.origin}/v1/`], tries: true, checks: false, plain: true, held: null, waiting: null });
  assert.deepEqual(await change(await put(KEY, ['production'])), { status: 'saved' }); assert.equal((await at('production')).held!.now!.state, 'untried', 'it is off, so nobody was asked'); assert.equal(s.came.length, 0); assert.equal((await live.production.get(me)).refused, 'off');
  assert.deepEqual(await uses('production', 'separate'), { status: 'saved' }); assert.equal((await live.production.get(me)).got.status, 200, 'from the moment that it is saved');
  assert.deepEqual(await change({ do: 'try', plugin: 'mail', name: 'key', stage: { id: 'production', digest: digestOf(mail) } }), { status: 'saved', state: 'works' });
  assert.deepEqual(await change(await put(SIGNING, ['production'], 'hook')), { status: 'saved' }); assert.equal((await at('production', 'hook')).held!.now!.by, 'Ada Example');
  assert.deepEqual((await see()).record.map(l => `${l.by} ${l.what} ${l.stage} ${l.name ?? l.uses}`).reverse(), ['Ada Example allowed production key', 'Ada Example typed production key', 'Ada Example untried production key', 'Ada Example use production separate', 'Ada Example works production key', 'Ada Example allowed production hook', 'Ada Example typed production hook']);
  assert.deepEqual(await waiting(), []); await uses('production', 'off'); assert.equal((await live.production.get(me)).refused, 'off'); await uses('production', 'separate');
});

test('a Production write reads no Development requirements', async () => {
  const value = await put(KEY, ['production']);
  await live.dev.stop();
  try {
    const before = devReads;
    assert.deepEqual(await change(value), { status: 'saved' });
    assert.equal(devReads, before);
  } finally { await start('dev'); await reached('dev'); }
});

test('a broken Development manifest neither hides Production nor blocks its own rotation', async () => {
  const dev = await put(KEY, ['dev']);
  devFailed = true;
  try {
    assert.equal((await http(owner, 'GET', '/api/installation')).json.secrets, true);
    assert.equal((await see()).stages.find(s => s.id === 'dev')?.trouble, 'needs');
    assert.deepEqual(await change(dev), { status: 'away' });
    for (const value of [NEWER, KEY]) {
      s.on.right = value;
      assert.deepEqual(await change(await put(value, ['production'])), { status: 'saved' });
      assert.equal((await live.production.get(me)).got.status, 200);
    }
  } finally { devFailed = false; }
});

test('a value that comes in the clear, or anything else that isn’t exactly a change, is refused and kept nowhere', async () => {
  const good = await put(KEY, ['dev']) as any, one = good.stages.dev, acts = async () => (await on.admin.query('SELECT count(*)::int AS n FROM bridges.secret_acts')).rows[0].n, was = await acts();
  for (const bad of [null, [], 'x', { ...good, value: NEWER }, { ...good, stages: { dev: NEWER } }, { ...good, stages: { dev: { ...one, sealed: NEWER } } }, { ...good, stages: { dev: { ...one, value: NEWER } } }, { ...good, stages: {} }, { ...good, stages: { elsewhere: one } }, { ...good, overlap: 60 }, { ...good, keys: {} }, { ...good, plugin: 'Mail' }, { ...good, name: NEWER.toUpperCase() }, { ...good, do: 'read' }, { do: 'use', plugin: 'mail', stage: 'production', uses: 'same' },
    { do: 'use', plugin: 'mail', stage: 'dev', uses: 'on' }, { do: 'use', plugin: 'mail', stage: 'dev', uses: 'same' }, { do: 'use', plugin: 'mail', stage: 'dev', uses: 'off', keys: {} }, { do: 'use', plugin: 'mail', stage: 'dev', uses: 'same', keys: { key: { production: NEWER, dev: one } } }, { do: 'use', plugin: 'mail', stage: 'dev', uses: 'same', keys: { key: { dev: one } } }, { do: 'remove', plugin: 'mail', name: 'key', stages: [] }, { do: 'try', plugin: 'mail', name: 'key', stage: 'dev' }]) assert.deepEqual(await change(bad as object), { status: 'invalid' }, JSON.stringify(bad)?.slice(0, 80));
  for (const operationId of [undefined, '', 7]) assert.deepEqual((await http(owner, 'POST', '/api/secrets', { operationId, change: good })).json, { status: 'invalid' });
  for (const old of [{ ...good, name: 'other' }, { ...good, plugin: 'shop' }, { ...good, stages: { dev: { ...one, digest: 'ab'.repeat(32) } } }, { do: 'use', plugin: 'shop', stage: 'dev', uses: 'off' }, { do: 'try', plugin: 'mail', name: 'key', stage: { id: 'dev', digest: 'x' } }]) assert.deepEqual(await change(old), { status: 'stale' }, JSON.stringify(old).slice(0, 60));
  assert.equal(await acts(), was);
  // What was refused above did have one in the clear, because this test sent it. It is looked for in what is kept, not in what was sent.
  await nowhere(w, [NEWER], { 'what it printed': printed.join('\n') }, on.admin); for (let n = said.length - 1; n >= 0; n--) if (said[n]!.toLowerCase().includes(NEWER)) { assert.match(said[n]!, /operationId/, 'no answer has it'); said.splice(n, 1); }
  // Once for each operation, whatever becomes of the answer.
  assert.deepEqual([await change(good, 'once'), await change(good, 'once'), await change({ do: 'use', plugin: 'mail', stage: 'dev', uses: 'off' }, 'once')], [{ status: 'saved' }, { status: 'saved' }, { status: 'mismatch' }]);
  assert.equal((await see()).record.filter(l => l.stage === 'dev' && l.what === 'typed').length, 1); assert.equal((await live.dev.get(me)).got.status, 200);
});

test('explicit reuse is entered separately, with no comparison, fallback or propagation', async () => {
  const values = async (stage: Stage) => (await w.top.query("SELECT name, typing, sealed FROM live.secrets ORDER BY name, slot", 'wiblet_' + stage)).rows;
  const production = await values('production');
  for (const bad of [await put(KEY, ['dev', 'production']), { do: 'remove', plugin: 'mail', name: 'key', stages: ['dev', 'production'] },
    await put(KEY, ['dev'], 'key', { reuse: undefined }), await put(KEY, ['production'], 'key', { reuse: true }),
    await put(SIGNING, ['dev'], 'hook', { reuse: true }), { do: 'use', plugin: 'mail', stage: 'dev', uses: 'same', keys: {} }])
    assert.deepEqual(await change(bad), { status: 'invalid' });
  await live.production.stop();
  assert.deepEqual(await change(await reuse(KEY)), { status: 'saved' });
  assert.deepEqual(await values('production'), production);
  const dev = await values('dev');
  assert.notEqual(dev[0].typing, production.find(row => row.name === 'key').typing);
  assert.notEqual(dev[0].sealed, production.find(row => row.name === 'key').sealed);
  assert.equal((await on.admin.query('SELECT reuse FROM bridges.secret_acts ORDER BY id DESC LIMIT 1')).rows[0].reuse, true);
  const acknowledgements = (await see()).record.filter(l => l.what === 'reuse');
  assert.deepEqual(acknowledgements.map(({ id, at, ...line }) => {
    assert.match(id, /^admin-[0-9]+$/); assert.ok(Number.isFinite(Date.parse(at))); return line;
  }), [{ by: null, stage: 'dev', plugin: '', name: null, what: 'reuse' }]);
  await start('production'); await reached('production');
  await live.dev.stop(); s.on.right = NEWER;
  assert.deepEqual(await change(await put(NEWER, ['production'])), { status: 'saved' });
  assert.deepEqual(await waiting(), []); await start('dev'); await reached('dev');
  assert.deepEqual(await values('dev'), dev);
  assert.equal((await live.production.get(me)).got.status, 200);
  assert.equal((await live.dev.get(me)).got.status, 401);
});

test('upgrading twice cancels unscoped changes, disables group mode and preserves only scoped writes', async () => {
  const setup = readFileSync(new URL('../src/secrets.sql', import.meta.url), 'utf8');
  await live.dev.stop();
  await change(await reuse(NEWER)); await change(await put(SIGNING, ['dev'], 'hook'));
  await on.admin.query("UPDATE bridges.waiting SET given = given - 'scope' WHERE stage = 'dev' AND name = 'key'");
  await on.admin.query("INSERT INTO bridges.connections VALUES ('dev','mail','same') ON CONFLICT (stage, plugin) DO UPDATE SET uses = 'same'");
  await on.admin.query(setup); await on.admin.query(setup);
  assert.deepEqual((await waiting()).map(w => [w.name, w.what, w.given.scope ?? w.given.why]), [['hook', 'put', 'stage'], ['key', 'undone', 'legacy']]);
  assert.equal((await see()).uses.mail!.dev, 'off');
  await start('dev'); await reached('dev'); await uses('dev', 'separate');
  await until('the scoped write alone arrives', async () => (await waiting()).length === 1);
  assert.equal((await live.dev.get(me)).got.status, 200);
});

test('an old queued group copy is discarded, even after restoring an older queue', async () => {
  await live.dev.stop();
  await change(await reuse(NEWER));
  await on.admin.query("UPDATE bridges.waiting SET given = (given - 'scope') || '{\"shared\":true}'::jsonb WHERE stage = 'dev'");
  await start('dev'); await until('legacy turn retired', async () => (await waiting())[0]?.given.why === 'legacy');
  assert.deepEqual((await waiting())[0].given, { why: 'legacy' });
  assert.equal((await live.dev.get(me)).got.status, 200);
  await change(await put(KEY, ['dev']));
});

test('a stage that is away gets its copy when it is back, and until then it is said which has the new one', async () => {
  await live.dev.stop(); s.on.right = NEWER; const asked = await put(NEWER, ['dev']); assert.deepEqual(await change(asked, 'away'), { status: 'saved' });
  let seen = await see(); assert.equal(seen.stages[0]!.reached, false); assert.match(seen.stages[0]!.key!, /^[\w-]+$/, 'what to seal with is known all the same');
  const waits = (await at('dev')).waiting!; assert.deepEqual([waits.what, waits.by, (await at('dev')).held], ['put', 'Ada Example', null]);
  await nowhere(w, [KEY, NEWER], {}, on.admin); assert.equal((await waiting()).length, 1);
  await start('dev'); await until('it has it', async () => (await waiting()).length === 0); await reached('dev'); assert.notEqual((await at('dev')).held!.now!.typing, (await at('production')).held!.now!.typing); assert.equal((await live.dev.get(me)).got.status, 200);
  // It took it and was killed before it could say so. It is asked again, and has it once.
  const lines = async () => (await w.top.query("SELECT count(*)::int AS n FROM live.secret_record WHERE name = 'key' AND what = 'typed'", 'wiblet_dev')).rows[0].n, was = await lines();
  s.on.right = KEY; await live.dev.stop(); await start('dev', { DIE: 'changed' }); await reached('dev'); void change(await put(KEY, ['dev'])); await until('it is dead', () => live.dev.child.signalCode === 'SIGKILL'); assert.equal((await waiting()).length, 1);
  await start('dev'); await until('it has it', async () => (await waiting()).length === 0); await reached('dev'); assert.equal((await live.dev.get(me)).got.status, 200); assert.equal(await lines(), was + 1);
  // Two while it was away: the later one is the one that counts.
  await live.dev.stop(); await change(await put(KEY, ['dev'])); s.on.right = NEWER; await change(await put(NEWER, ['dev'])); await start('dev'); await until('it has it', async () => (await waiting()).length === 0); await reached('dev'); assert.equal((await live.dev.get(me)).got.status, 200);
});

test('a copy that a stage can’t open any more is let go, and it is said that it has to be entered again', async () => {
  // It lost its folder while the copy waited.
  await live.dev.stop(); await change(await put(NEWER, ['dev'])); rmSync(join(w.lives('dev'), 'secrets.json')); await start('dev'); await until('it is let go', async () => (await waiting())[0]?.what === 'undone'); await reached('dev');
  let one = await at('dev'); assert.deepEqual([one.waiting!.why, one.held!.now!.again], ['again', true]); assert.ok(!('sealed' in JSON.parse(JSON.stringify((await waiting())[0].given))));
  s.on.right = NEWER; assert.deepEqual(await change(await put(NEWER, ['dev'])), { status: 'saved' }); one = await at('dev'); assert.deepEqual([one.waiting, one.held!.now!.state, one.held!.now!.again], [null, 'works', undefined]);
  // Or the two were paired again in between.
  await live.dev.stop(); await change(await put(NEWER, ['dev'])); selfFile.keep(w.lives('dev'), { ...selfFile.read(w.lives('dev'))!, epoch: 2 }, true); peerFile.keep(w.admins('dev'), { ...peerFile.read(w.admins('dev'))!, epoch: 2 }, true);
  await start('dev'); await until('it is let go', async () => (await waiting())[0]?.what === 'undone'); await reached('dev'); one = await at('dev'); assert.deepEqual([one.waiting!.why, one.held!.now!.state], ['earlier', 'works']); assert.equal((await live.dev.get(me)).got.status, 200, 'what it had, it has');
  assert.deepEqual(await change(await put(NEWER, ['dev'])), { status: 'saved' }); assert.deepEqual(await waiting(), []);
});

test('a plugin that wants to go somewhere else needs the key again, on each stage', async () => {
  s.on.right = NEWER; const wider: Need = { ...mail, call: { ...mail.call!, to: [`${s.origin}/v1/`, `${s.origin}/v2/`] } }, was = needs, before = await copyFor(NEWER, 'dev'); needs = { ...needs, dev: [wider, hook] };
  await until('the stage knows', async () => (await live.dev.get(me)).refused === 'asks'); let one = await at('dev'); assert.deepEqual([one.to.length, one.held!.now!.use === one.digest, one.held!.now!.to.length], [2, false, 1]); assert.equal((await live.production.get(me)).got.status, 200);
  assert.deepEqual(await change({ do: 'allow', plugin: 'mail', name: 'key', stage: { id: 'dev', digest: digestOf(wider) } }), { status: 'stale' }, 'a yes isn’t enough'); assert.equal((await live.dev.get(me)).refused, 'asks');
  const typed = await reuse(NEWER) as any; assert.deepEqual(await change({ ...typed, stages: { dev: before } }), { status: 'stale' }, 'one for what it wanted before'); assert.deepEqual(await change({ ...typed, stages: { dev: { ...before, digest: digestOf(wider) } } }), { status: 'saved' });
  one = await at('dev'); assert.deepEqual([one.waiting!.what, one.waiting!.why], ['undone', 'sealed'], 'and one that only says that it is for the new address'); assert.deepEqual(await change(typed), { status: 'saved' }); assert.equal((await live.dev.get(`${s.origin}/v2/x`)).got.status, 200);
  needs = was; await until('back', async () => (await live.dev.get(me)).refused === 'asks'); assert.deepEqual(await change(await reuse(NEWER)), { status: 'saved' }); assert.equal((await live.dev.get(me)).got.status, 200);
  await live.dev.stop(); assert.deepEqual(await change({ do: 'try', plugin: 'mail', name: 'key', stage: { id: 'dev', digest: digestOf(mail) } }), { status: 'away' }); await start('dev'); await reached('dev');
});

test('a policy read before a destination change is refreshed before delivering its first waiting key', async () => {
  s.on.right = NEWER;
  const was = needs, wider = { ...mail, call: { ...mail.call!, to: [`${s.origin}/v1/`, `${s.origin}/v2/`] } };
  const sql = (q: string) => w.top.query(q, 'wiblet_dev');
  await sql(`CREATE TABLE live.seen_use (digest text);
    CREATE FUNCTION live.capture_use() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN INSERT INTO live.seen_use SELECT connections #>> '{mail,needs,key}' FROM live.connections; RETURN NEW; END $$;
    CREATE TRIGGER capture_use BEFORE INSERT ON live.secrets FOR EACH ROW EXECUTE FUNCTION live.capture_use()`);
  let unblock!: () => void, mark!: () => void;
  const released = new Promise<void>(ok => { unblock = ok; }), entered = new Promise<void>(ok => { mark = ok; });
  try {
    holdDevRead = async () => { mark(); await released; };
    await entered;
    needs = { ...was, dev: [wider, hook] };
    const saved = change(await reuse(NEWER));
    await until('a new key waits behind the earlier policy', async () => (await waiting()).some(row => row.stage === 'dev'));
    unblock();
    assert.deepEqual(await saved, { status: 'saved' });
    assert.deepEqual((await sql('SELECT digest FROM live.seen_use')).rows, [{ digest: digestOf(wider) }]);
    assert.equal((await live.dev.get(`${s.origin}/v2/x`)).got.status, 200);
  } finally {
    unblock(); holdDevRead = undefined; needs = was;
    await sql('DROP FUNCTION live.capture_use CASCADE; DROP TABLE live.seen_use');
  }
  assert.deepEqual(await change(await reuse(NEWER)), { status: 'saved' });
});

test('one change that goes wrong keeps no other, removals go first, and what is open is said in between', async () => {
  const sql = (text: string) => w.top.query(text, 'wiblet_test'), policies = async () => Number((await on.admin.query("SELECT number FROM bridges.policies WHERE stage = 'test'")).rows[0].number); const extra: Need = { ...mail, name: 'extra', title: 'Other key' }, was = needs;
  needs = { ...needs, test: [mail, hook, extra] }; s.on.right = KEY; await change(await put(KEY, ['test'])); await live.test.stop();
  for (const [value, name] of [[NEWER, 'hook'], [KEY, 'extra']] as const) await change(await put(value, ['test'], name)); await change({ do: 'remove', plugin: 'mail', name: 'key', stages: ['test'] });
  await sql("CREATE FUNCTION live.no() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$; CREATE TRIGGER no BEFORE INSERT ON live.secrets FOR EACH ROW WHEN (new.name = 'hook') EXECUTE FUNCTION live.no()");
  await start('test'); await until('the others are through', async () => (await waiting()).length === 1); await reached('test'); assert.deepEqual([(await at('test', 'extra')).held!.now!.state, (await at('test')).held!.now], ['works', null]); await until('it says what is wrong', async () => (await at('test', 'hook')).waiting?.why === 'failed'); assert.equal((await at('test', 'hook')).waiting!.what, 'put');
  assert.match((await sql('SELECT string_agg(what || name, \' \' ORDER BY id) AS all FROM (SELECT * FROM live.secret_record ORDER BY id DESC LIMIT 4) r')).rows[0].all, /removedkey .*typedextra/);
  await sql('DROP FUNCTION live.no CASCADE'); await until('it goes through by itself', async () => !(await waiting()).length); assert.equal((await at('test', 'hook')).held!.now!.by, 'Ada Example');
  // Three that wait for a service which never answers. Before each it is said again what is open, so nothing runs out meanwhile.
  await live.test.stop(); const slow = (name: string): Need => ({ ...mail, name, call: { ...mail.call!, try: `${s.origin}/v1/never` } }); needs = { ...needs, test: [slow('key'), slow('extra'), hook] }; for (const [value, name] of [[KEY, 'key'], [KEY, 'extra'], [SIGNING, 'hook']] as const) await change(await put(value, ['test'], name));
  const from = await policies(); await start('test', { WAIT: '300' }); await until('they are through', async () => !(await waiting()).length); assert.ok(await policies() - from >= 3); await change({ do: 'remove', plugin: 'mail', name: 'extra', stages: ['test'] }); needs = was;
});

// Keep the real stage offline so only this round can deliver. Hold its policy refresh
// until the competing database change has committed, then record any attempted delivery.
async function whileRefreshing(say: () => Promise<unknown>) {
  const drafts = draftsPool(state.database), sent: string[] = [];
  const key = (await see()).stages.find(s => s.id === 'test')!;
  let refreshed = false;
  try {
    await handOver(drafts, 'test', {
      installation: state.id, needed: true,
      say: async () => { refreshed = true; await say(); },
      ask: async <T>(call: string) => {
        if (call !== 'secrets.key') sent.push(call);
        return { key: key.key, epoch: key.epoch, turn: 0 } as T;
      },
    });
    assert.equal(refreshed, true);
    assert.deepEqual(sent, []);
  } finally { await drafts.end(); }
}

test('a newer removal or replacement during policy refresh cancels delivery of the old turn', async () => {
  await live.test.stop();
  await change(await put(NEWER, ['test'], 'hook'));
  await whileRefreshing(() => change({ do: 'remove', plugin: 'mail', name: 'hook', stages: ['test'] }));
  assert.deepEqual((await waiting()).map(w => w.what), ['remove']);
  await whileRefreshing(async () => change(await put(SIGNING, ['test'], 'hook')));
  assert.deepEqual((await waiting()).map(w => w.what), ['put']);
  await start('test'); await until('the replacement arrives', async () => !(await waiting()).length); await reached('test');
});

test('a removal in flight and an old list cannot erase a newer key’s label', async () => {
  const drafts = draftsPool(state.database), key = (await see()).stages.find(s => s.id === 'test')!;
  const noted = async () => (await on.admin.query("SELECT title FROM bridges.kept WHERE stage = 'test' AND plugin = 'mail' AND name = 'hook'")).rows;
  const turn = async () => Number((await on.admin.query("SELECT turn FROM bridges.turns WHERE stage = 'test'")).rows[0].turn);
  await live.test.stop();
  try {
    const replacement = await put(SIGNING, ['test'], 'hook');
    await change({ do: 'remove', plugin: 'mail', name: 'hook', stages: ['test'] });
    const old = await turn();
    let sent = false;
    await handOver(drafts, 'test', {
      installation: state.id, needed: true, say: async () => {},
      ask: async <T>(call: string) => {
        if (call === 'secrets.key') return { key: key.key, epoch: key.epoch, turn: 0 } as T;
        assert.equal(call, 'secrets.remove'); sent = true;
        assert.deepEqual(await change(replacement), { status: 'saved' });
        return { removed: true } as T;
      },
    });
    assert.equal(sent, true); assert.deepEqual((await waiting()).map(w => w.what), ['put']);
    await reconcileKept(drafts, 'test', await turn(), 'mail', 'hook');
    assert.deepEqual(await noted(), [{ title: hook.title }], 'pending replacement');
    await start('test'); await until('the newer turn completes', async () => !(await waiting()).length);
    await reconcileKept(drafts, 'test', old, 'mail', 'hook');
    assert.deepEqual(await noted(), [{ title: hook.title }], 'delivered replacement');
    await reconcileKept(drafts, 'test', old, 'mail', 'absent', hook);
    assert.equal((await on.admin.query("SELECT FROM bridges.kept WHERE name = 'absent'")).rowCount, 0);
  } finally { await drafts.end(); }
});

test('a key that someone typed who doesn’t own the site any more isn’t used', async () => {
  await on.admin.query('INSERT INTO site_owners SELECT $1, id FROM identity.user WHERE email = $2', [SITE, bo.email]); const theirs = await on.signIn(bo), id = (await on.admin.query('SELECT id FROM identity.user WHERE email = $1', [bo.email])).rows[0].id; await live.test.stop();
  assert.deepEqual(await change(await put(NEWER, ['test'], 'hook'), randomUUID(), theirs), { status: 'saved' }); await whileRefreshing(() => on.admin.query('DELETE FROM site_owners WHERE actor = $1', [id])); await start('test'); await until('it is let go', async () => (await waiting())[0]?.what === 'undone'); await reached('test');
  const one = await at('test', 'hook'); assert.deepEqual([one.waiting!.why, one.waiting!.by, one.held!.now!.by], ['owner', 'Bo Example', 'Ada Example']); assert.ok(!JSON.stringify(await waiting()).includes('v1.')); await change(await put(SIGNING, ['test'], 'hook')); assert.deepEqual(await waiting(), []);
});

test('an answer that takes too long, or breaks, isn’t called nothing', async () => {
  s.on.right = KEY; await change(await put(KEY, ['test'])); const again = { do: 'try', plugin: 'mail', name: 'key', stage: { id: 'test', digest: digestOf(mail) } }; await w.top.query("CREATE FUNCTION live.no() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$; CREATE TRIGGER no BEFORE INSERT ON live.secret_record FOR EACH ROW EXECUTE FUNCTION live.no()", 'wiblet_test');
  try { assert.deepEqual(await change(again, 'odd'), { status: 'unknown' }); } finally { await w.top.query('DROP FUNCTION live.no CASCADE', 'wiblet_test'); } assert.deepEqual(await change(again, 'odd'), { status: 'saved', state: 'works' }, 'the same one again says how it went');
  // Prepare the browser’s copy first. Only the write is under test while the recipient cannot respond.
  const pending = await put(KEY, ['test']);
  live.test.child.kill('SIGSTOP');
  try {
    assert.equal((await change(pending)).status, 'saved');
    assert.deepEqual((await waiting()).map(row => [row.stage, row.what]), [['test', 'put']]);
  } finally { live.test.child.kill('SIGCONT'); }
  await until('the suspended stage takes its queued value', async () => !(await waiting()).length);
  await reached('test');
});

test('what nothing needs any more is still there to be removed', async () => {
  await live.test.stop(); await change({ do: 'remove', plugin: 'mail', name: 'hook', stages: ['test'] }); const was = needs; needs = {}; await start('test');
  await until('a removal gets there all the same', async () => !(await waiting()).length); assert.equal((await http(owner, 'GET', '/api/installation')).json.secrets, true); let seen = await see(); assert.deepEqual([seen.needs, seen.kept.filter(k => k.stage === 'test')], [[], [{ stage: 'test', plugin: 'mail', name: 'key', of: 'Mail', title: 'API key', waiting: null }]]);
  assert.deepEqual(await change({ do: 'remove', plugin: 'mail', name: 'extra', stages: ['dev'] }), { status: 'stale' }); for (const k of seen.kept) assert.deepEqual(await change({ do: 'remove', plugin: k.plugin, name: k.name, stages: [k.stage] }), { status: 'saved' });
  assert.deepEqual([(await http(owner, 'GET', '/api/secrets')).status, 'secrets' in (await http(owner, 'GET', '/api/installation')).json], [404, false]); for (const stage of STAGES) assert.equal((await w.top.query('SELECT * FROM live.secrets', `wiblet_${stage}`)).rowCount, 0);
  needs = was; await reached(...STAGES); assert.deepEqual((await see()).kept, []);
});

test('an unreadable manifest still permits removal of exact stored or pending keys, including offline', async () => {
  await uses('dev', 'separate');
  const stored = await put(KEY, ['dev']), pending = await put(SIGNING, ['dev'], 'hook');
  const remove = (name: string) => change({ do: 'remove', plugin: 'mail', name, stages: ['dev'] });
  assert.deepEqual(await change(stored), { status: 'saved' });
  await live.dev.stop();
  assert.deepEqual(await change(pending), { status: 'saved' });
  await on.admin.query("DELETE FROM bridges.kept WHERE stage = 'dev' AND name = 'hook'");
  devFailed = true;
  try {
    const seen = await see();
    assert.deepEqual(seen.kept.filter(k => k.stage === 'dev').map(k => k.name).sort(), ['hook', 'key']);
    assert.equal(seen.stages.find(s => s.id === 'dev')?.trouble, 'needs');
    assert.deepEqual(await change(stored), { status: 'away' });
    assert.deepEqual(await remove('unknown'), { status: 'stale' });
    for (const name of ['key', 'hook']) assert.deepEqual(await remove(name), { status: 'saved' });
    assert.deepEqual((await waiting()).map(w => w.what), ['remove', 'remove']);
    await start('dev');
    await until('removals without granting permissions', async () => !(await waiting()).length);
    assert.equal((await w.top.query('SELECT FROM live.secrets', 'wiblet_dev')).rowCount, 0);
    assert.equal((await see()).kept.length, 0);
  } finally { devFailed = false; }
  await reached('dev');
});

test('after this database was put back from an earlier copy, what waited then is let go and counting goes on', async () => {
  await uses('dev', 'separate'); await live.dev.stop(); await change(await put(KEY, ['dev'])); await change({ do: 'remove', plugin: 'mail', name: 'hook', stages: ['dev'] }); const copy = (await on.admin.query('SELECT * FROM bridges.waiting')).rows, turns = (await on.admin.query('SELECT * FROM bridges.turns')).rows;
  await start('dev'); await until('they are through', async () => !(await waiting()).length); s.on.right = NEWER; await change(await put(NEWER, ['dev'])); await change(await put(SIGNING, ['dev'], 'hook')); const back = async () => { await on.admin.query('DELETE FROM bridges.waiting'); await on.admin.query('INSERT INTO bridges.waiting SELECT * FROM jsonb_populate_recordset(NULL::bridges.waiting, $1)', [JSON.stringify(copy)]); for (const t of turns) await on.admin.query('UPDATE bridges.turns SET turn = $2 WHERE stage = $1', [t.stage, t.turn]); };
  // Even without anyone noticing, the stage takes nothing that is older than what it has.
  await back(); await until('they are let go', async () => (await waiting()).every(r => r.what === 'undone')); assert.deepEqual((await waiting()).map(r => JSON.parse(JSON.stringify(r.given)).why), ['older']); assert.deepEqual([(await live.dev.get(me)).got.status, (await at('dev', 'hook')).held!.now!.state], [200, 'untried']);
  // As it is noticed: the stage has heard more than this database remembers. Until an operator says so, nothing goes there.
  await live.dev.stop(); await back(); await w.top.query('UPDATE live.policy SET number = number + 1000', 'wiblet_dev'); await start('dev'); await wait(400); assert.equal((await see()).stages[0]!.trouble, 'older'); assert.equal((await waiting()).filter(r => r.what === 'undone').length, 0);
  assert.equal((await goOnFrom(on.admin, { ...w.bridges, installation: state.id }, 'dev')).is, 'older'); assert.deepEqual((await waiting()).map(r => [r.name, r.what, r.given]), [['hook', 'undone', { why: 'kept' }], ['key', 'undone', { why: 'copy' }]]); await until('what it had, it has', async () => (await live.dev.get(me)).got?.status === 200);
  assert.deepEqual(await change(await put(NEWER, ['dev'])), { status: 'saved' }); assert.equal((await at('dev')).waiting, null, 'and a new one counts'); await change(await put(NEWER, ['production'])); await change(await put(SIGNING, ['production'], 'hook')); await uses('production', 'separate'); assert.deepEqual(await change(await reuse(NEWER)), { status: 'saved' });
  assert.deepEqual((await waiting()).map(w => [w.stage, w.name, w.what]), [['dev', 'hook', 'undone']]);
  assert.deepEqual(await change(await put(SIGNING, ['dev'], 'hook')), { status: 'saved' });
});

test('a stage with a folder from another Wiblet says so', async () => {
  const file = w.lives('test'), was = sealingFile.read(file)!; await live.test.stop(); sealingFile.keep(file, { ...was, installation: 'another' }, true); await start('test'); await until('it is known', async () => (await see()).stages[1]!.trouble === 'installation'); assert.equal((await see()).stages[1]!.reached, false);
  await live.test.stop(); sealingFile.keep(file, was, true); await start('test'); await reached('test');
});

test('removal is local even when the stage is away', async () => {
  s.on.right = NEWER; assert.deepEqual(await change({ do: 'remove', plugin: 'mail', name: 'key', stages: ['dev'] }), { status: 'saved' }); assert.deepEqual([(await live.dev.get(me)).refused, (await live.production.get(me)).got.status], ['missing', 200]);
  await change(await reuse(NEWER)); await live.dev.stop(); assert.deepEqual(await change({ do: 'remove', plugin: 'mail', name: 'key', stages: ['dev'] }), { status: 'saved' });
  assert.deepEqual([(await live.production.get(me)).got.status, (await at('dev')).waiting!.what], [200, 'remove']); await start('dev'); await until('it is gone', async () => (await waiting()).length === 0); await reached('dev'); assert.equal((await at('dev')).held!.now, null);
});

test('the terminal says whether this database has the stage’s own key', async () => {
  const dir = join(work, 'private'), links = join(work, 'links'); mkdirSync(dir, { mode: 0o700 }); keepInstallation(dir, { ...state, established: true }); symlinkSync(join(w.root, 'admin'), join(dir, 'bridge')); for (const stage of STAGES) { mkdirSync(join(links, stage), { recursive: true }); symlinkSync(w.sockets[stage], join(links, stage, 'live.sock')); }
  const tool = (...words: string[]) => promisify(execFile)(process.execPath, [here('../src/wiblet.ts'), 'bridge', ...words], { env: { PATH: process.env.PATH, WIBLET_PRIVATE: dir, WIBLET_LINKS: links } }).then(r => r.stdout, e => e.stderr as string);
  const { key } = (await see()).stages.find(x => x.id === 'test')!; const said = await tool('key', 'test'); assert.ok(said.includes(grouped(await fingerprintOf(key!)))); assert.match(said, /own database has the same one/); assert.notEqual(await tool('key', 'dev'), said);
  await live.test.stop(); assert.match(await tool('key', 'test'), /^Test site can’t be asked for its key, because it doesn’t run\.$/m); assert.match(await tool('key'), /^Say nothing,.*go-on or key/); await start('test'); await reached('test');
});

test('nothing of any value is left or said anywhere, and nobody without a stage’s key can read one', async () => {
  s.on.right = KEY; assert.deepEqual(await change(await put(KEY, ['dev'])), { status: 'saved' }); assert.deepEqual(await change(await put(KEY, ['test'])), { status: 'saved' }); assert.deepEqual(await change(await put('made-up-but-wrong-key', ['test'])), { status: 'saved' });
  await live.test.stop(); await change(await put(NEWER, ['test'])); assert.equal((await waiting()).length, 1); assert.equal((await at('dev')).held!.now!.state, 'works');
  const found = await nowhere(w, [KEY, NEWER, SIGNING, 'made-up-but-wrong-key'], { 'what was asked and answered': said.join('\n'), 'what the server printed': printed.join('\n'), 'what the live sides printed': every.map(one => one.said()).join('\n') }, on.admin);
  for (const what of ['what was asked and answered', 'the admin’s database', 'the database of dev', 'the database of production']) assert.ok(found[what]!.includes('v1.'), `${what} has sealed ones`);
  // What opens them is in no database, no request and no answer. Only each stage’s own folder has it.
  for (const stage of STAGES) { const { key } = sealingFile.read(w.lives(stage))!; for (const [what, text] of Object.entries(found)) assert.equal(text.includes(key.private.slice(100, 160)), what === 'the folders', `${what} has the key of ${stage}`); }
});
