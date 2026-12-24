import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftsPool, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { newClaimCode, type Installation } from '../src/installation.ts';
import { bare, run, stopDatabase, type Running } from './installation-kit.ts';

const entry = join(mkdtempSync(join(tmpdir(), 'wiblet-entry-')), 'main.ts');
writeFileSync(entry, `document.getElementById('root')!.textContent = 'entry ran';`);
const ada = { name: 'Ada Example', email: 'ada@example.test', password: 'synthetic password 1' }, bo = { ...ada, email: 'bo@example.test' };
let state: Installation, on: Running, owner: string, other: string;
before(async () => {
  state = await bare(); on = await run(state, entry);
  assert.equal((await on.http('POST', '/api/claim', { body: { code: await newClaimCode(state.database), ...ada } })).status, 201);
  const accounts = identityPool(state.database);
  try { await addPerson(accounts, state.secret, bo); } finally { await accounts.end(); }
  owner = await on.signIn(ada); other = await on.signIn(bo);
});
after(async () => { await on?.stop(); stopDatabase(); });
const inventory = async (cookie?: string) => { const r = await on.http('GET', '/api/installation', { cookie }); return r.status === 200 ? r.json : r.status; };

test('a claimed installation still has no site, collection or plugin', async () => {
  assert.deepEqual(await inventory(owner), { owner: true, site: null, collections: [], plugins: [], tool: 'pnpm wiblet' });
  for (const [method, path] of [['GET', '/api/exhibitions'], ['POST', '/api/exhibitions'], ['GET', '/api/agents']] as const) {
    assert.deepEqual((await on.http(method, path, { cookie: owner, ...(method === 'POST' ? { body: { title: 'x' } } : {}) })).json, { error: 'no-site' }, path);
  }
  assert.equal((await on.http('POST', '/api/agent/draft/set-field', { origin: null, authorization: `Bearer wiblet_agent_${'a'.repeat(43)}`, body: {} })).status, 401);
});

test('only someone signed in may ask, and only the owner learns more than the site', async () => {
  assert.equal(await inventory(), 401);
  assert.equal(await inventory(`${owner.split('=')[0]}=made.up`), 401);
  assert.deepEqual(await inventory(other), { owner: false, site: null, tool: 'pnpm wiblet' });
  const inDocker = await run(state, entry, { contained: true });
  try { assert.equal((await inDocker.http('GET', '/api/installation', { cookie: owner })).json.contained, true); } finally { await inDocker.stop(); }
  assert.equal((await on.http('POST', '/api/auth/sign-out', { cookie: other, body: {} })).status, 200);
  assert.equal(await inventory(other), 401);
});

test('it is what the database holds, not a fixed answer', async () => {
  await on.admin.query("INSERT INTO installation.plugins VALUES ('forms', 'Forms', '1.0.0')");
  try { assert.deepEqual((await inventory(owner)).plugins, [{ id: 'forms', name: 'Forms', version: '1.0.0' }]); }
  finally { await on.admin.query('DELETE FROM installation.plugins'); }
  const drafts = draftsPool(state.database);
  try {
    for (const statement of ["INSERT INTO installation.plugins VALUES ('x', 'x', '1')", 'SELECT * FROM installation.sites']) await assert.rejects(drafts.query(statement), /permission denied/);
  } finally { await drafts.end(); }
});
