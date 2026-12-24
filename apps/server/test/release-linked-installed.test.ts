import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { Json } from '../../admin/src/contracts.ts';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { draftGateway } from '../../../internal/persistence/gateway.ts';
import { serveSite } from '../../site/src/serve.ts';
import { freePort } from '../src/checkout.ts';
import { draftsHost, draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { importSite } from '../src/import.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { installedPublishing, openPublishing } from '../src/releases/installed.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';
import { ARTIST, LINK } from './linked-world.ts';

// Quarry Steps imported into an installation, whose owner adds artists while the server runs. Nothing is rebuilt or started again.
const work = mkdtempSync(join(tmpdir(), 'wiblet-quarry-')), entry = join(work, 'main.ts'), folders = { delivery: join(work, 'delivery'), builds: join(work, 'designs') }, SITE = 'quarry-steps';
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const quarry = fileURLToPath(new URL('../../../projects/quarry-steps', import.meta.url)), fixtures = JSON.parse(readFileSync(join(quarry, 'fixtures.json'), 'utf8'));
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, kit = { name: 'Kit Example', email: 'kit@example.test', password: 'synthetic password 2' };
let state: Installation, on: Running, site: Awaited<ReturnType<typeof serveSite>>, pool: Pool, owner: string, me: string;

const ask = async (cookie: string, name: string, body: object = {}) => { const r = await on.http('POST', `/api/release/${name}`, { cookie, body }); assert.equal(r.status, 200, `${name}: ${r.text}`); return r.json; };
const visit = async (path: string) => (await fetch(new URL(path, site.origin))).text();
const open = (mode: 'solo' | 'team') => openPublishing(state.database, folders, site.origin, mode, async () => { const accounts = identityPool(state.database); try { return await addPerson(accounts, state.secret, kit); } finally { await accounts.end(); } });
const asServer = async (sql: string, ...values: unknown[]) => (await pool.query({ text: sql, values, rowMode: 'array' })).rows[0]![0] as string;
const structure = async (asked: object) => { const said = JSON.parse(await asServer('SELECT change_structure($1, $2, $3, $4::jsonb)', SITE, me, randomUUID(), JSON.stringify(asked))); assert.equal(said.status, 'saved', JSON.stringify(said)); return said; };
async function save(id: string, change: { [fieldId: string]: Json }) {
  const drafts = draftGateway(draftsHost(pool, async () => {}), me, SITE), now = await drafts.read(id) as any;
  assert.equal((await drafts.save({ draftId: id, operationId: randomUUID(), baseRevision: now.draft.revision, body: { ...now.draft.body, ...change } })).status, 'saved');
}
const make = async (collection: string, body: { [fieldId: string]: Json }) => { const id = (await asServer('SELECT create_once($1, $2, $3, $4)', SITE, me, randomUUID(), collection)).split(' ')[1]!; await save(id, body); return id; };
async function prepare(changes: [string, string, Json][]): Promise<Candidate> {
  const { serving } = await ask(owner, 'compare', { recordId: 'any', destinationId: 'test' });
  const r = await ask(owner, 'freeze', { operationId: randomUUID(), destinationId: 'test', expectedGeneration: serving.generation, note: '', changes: changes.map(([recordId, fieldId, value]) => ({ recordId, fieldId, value })) });
  assert.equal(r.status, 'frozen', JSON.stringify(r));
  return (await ask(owner, 'candidate', { candidateId: r.candidateId })).candidate;
}
const intent = (c: Candidate) => ({ operationId: randomUUID(), candidateId: c.id, digest: c.digest, destinationId: 'test', expectedGeneration: c.base.generation, policyVersion: c.policyVersion });
const whole = (id: string, body: { [fieldId: string]: Json }) => Object.entries(body).map(([f, v]): [string, string, Json] => [id, f, v]);

before(async () => {
  site = await serveSite(join(folders.delivery, 'test'), await freePort());
  state = await bare(); on = await run(state, entry, { publishing: installedPublishing(folders) }); pool = draftsPool(state.database);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  owner = await on.signIn(ada); me = (await on.admin.query('SELECT owner FROM installation.installation')).rows[0].owner;
  await importSite(state.database, quarry); await open('solo');
});
after(async () => { await pool?.end(); await on?.stop(); await site?.stop(); stopDatabase(); rmSync(work, { recursive: true, force: true }); });

let slow = '', rain = '', iris = '';
test('an imported site publishes without artists, and with one from the moment its owner makes them', async () => {
  slow = await make('exhibition', fixtures['slow-granite']); rain = await make('exhibition', fixtures['a-ladder-for-rain']);
  const first = await prepare([...whole(slow, fixtures['slow-granite']), ...whole(rain, fixtures['a-ladder-for-rain'])]);
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(owner, act, intent(first)), { status: 'applied' });
  assert.doesNotMatch(await visit('/'), /class="by"/);

  const { collection } = await structure(ARTIST);
  assert.equal((await structure({ ...LINK, target: collection })).field, 'artist');
  iris = await make(collection, { name: 'Iris Calloway' });
  for (const id of [slow, rain]) await save(id, { artist: iris });
  const c = await prepare([[slow, 'artist', iris], [rain, 'artist', iris], [iris, 'name', 'Iris Calloway']]);
  assert.deepEqual(c.included.map(i => i.kind), [undefined, undefined, 'Artist']);
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(owner, act, intent(c)), { status: 'applied' });
  for (const path of ['/', `/exhibitions/${slow}`, `/exhibitions/${rain}`]) assert.match(await visit(path), /<p class="by">Iris Calloway<\/p>/, path);
  await ask(owner, 'check', { candidateId: c.id, generation: 2 });
  assert.equal((await ask(owner, 'candidate', { candidateId: c.id })).candidate.activation.check.state, 'matched');
});

test('the reviewer the operator adds can read artists and added fields, but nothing kept to the owners', async () => {
  const secret = await structure({ make: 'field', collection: 'exhibition', base: 2, label: 'Insurance', type: 'text', shared: false });
  const donors = await structure({ make: 'collection', label: 'Donor', plural: 'Donors', nameLabel: 'Donor name', seenBy: 'owners', keptBy: 'owners' }), donor = await make(donors.collection, { 'donor-name': 'Quiet Person' });
  await open('team');
  const who = (await on.admin.query(`SELECT id FROM identity."user" WHERE email = $1`, [kit.email])).rows[0].id;
  const grants = (name: string) => on.admin.query("SELECT array_agg(field ORDER BY field) AS f FROM drafts.draft_grants WHERE name = $1 AND actor = $2 AND action = 'read'", [name, who]).then(r => r.rows[0].f);
  assert.deepEqual([await grants(iris), await grants(slow), await grants(donor), secret.field], [['name'], ['artist', 'closes', 'cover', 'opens', 'summary', 'title'], null, 'insurance']);

  await save(iris, { name: 'Iris Galloway' });
  const c = await prepare([[iris, 'name', 'Iris Galloway']]), theirs = await on.signIn(kit);
  assert.deepEqual(await ask(owner, 'approve', intent(c)), { status: 'denied' });
  for (const act of ['approve', 'activate']) assert.deepEqual(await ask(theirs, act, intent(c)), { status: 'applied' });
  assert.match(await visit(`/exhibitions/${rain}`), /Iris Galloway/);
});

test('after a restart the names are there, and the test site needs nothing else', async () => {
  await on.stop();
  assert.match(await visit('/'), /Iris Galloway.*Iris Galloway/s);
  on = await run(state, entry, { publishing: installedPublishing(folders) }); owner = await on.signIn(ada);
  assert.deepEqual((await ask(owner, 'served', { recordId: iris })).served[0].body, { name: 'Iris Galloway' });
});
