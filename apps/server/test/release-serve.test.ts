import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Candidate } from '../../admin/src/release-contracts.ts';
import { forServing, identityPool } from '../src/database.ts';
import { addPerson } from '../src/identity.ts';
import { allowReleasing } from '../src/releases/setup.ts';
import { serve } from '../src/serve.ts';
import { SITE, world, type World } from './release-world.ts';

// Signed-in people asking the real server over HTTP. What each call decides is in release.test.ts.
let w: World, running: Awaited<ReturnType<typeof serve>>, bare: typeof running, jo: string, kit: string;
const password = randomBytes(24).toString('base64url');
const post = (server: typeof running, path: string, body: unknown, cookie = '', headers: Record<string, string> = {}) =>
  fetch(server.origin + path, { method: 'POST', headers: { origin: server.origin, 'content-type': 'application/json', cookie, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

before(async () => {
  w = await world('serve');
  await w.seed();
  const accounts = identityPool(w.database), entry = join(w.folder, 'main.ts');
  writeFileSync(entry, '');
  const settings = { port: 0, secret: w.state.secret, database: forServing(w.database), site: SITE, draft: 'tides', entry };
  [running, bare] = await Promise.all([serve({ ...settings, publishing: w.base }), serve(settings)]);
  const person = async (name: string, like: string, actions: ('prepare' | 'approve' | 'publish')[]) => {
    const who = { name, email: `${name.toLowerCase()}.http@example.test`, password }, id = await addPerson(accounts, w.state.secret, who);
    await w.admin.query('INSERT INTO draft_grants (site, name, actor, action, field) SELECT site, name, $1, action, field FROM draft_grants WHERE actor = $2', [id, like]);
    await w.admin.query('INSERT INTO link_grants SELECT site, kind, id, $1 FROM link_grants WHERE actor = $2', [id, like]);
    await allowReleasing(w.database, SITE, 'test', id, actions);
    const said = await post(running, '/api/auth/sign-in/email', { email: who.email, password });
    assert.equal(said.status, 200);
    return said.headers.get('set-cookie')!.split(';')[0]!;
  };
  jo = await person('Jo', 'jo', ['prepare']); kit = await person('Kit', 'kit', ['approve', 'publish']);
  await accounts.end();
});
after(async () => { await Promise.all([running?.stop(), bare?.stop()]); await w?.stop(); });

test('a signed-in person’s copy is approved and published by another, and the site serves it', async () => {
  const ask = async (cookie: string, name: string, body: unknown) => { const r = await post(running, `/api/release/${name}`, body, cookie); assert.equal(r.status, 200, name); return r.json() as any; };
  const made = await ask(jo, 'freeze', { operationId: 'h-1', destinationId: 'test', expectedGeneration: 1, changes: [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-12' }], note: '' });
  assert.equal(made.status, 'frozen');
  const { candidate } = await ask(kit, 'candidate', { candidateId: made.candidateId }) as { candidate: Candidate };
  assert.equal(candidate.preparedBy, 'Jo');
  const intent = (operationId: string) => { const { operationId: _, ...rest } = w.intent(candidate); return { operationId, ...rest }; };
  assert.notEqual((await ask(jo, 'approve', intent('h-2'))).status, 'applied', 'not by whoever made it');
  assert.deepEqual(await ask(kit, 'approve', intent('h-3')), { status: 'applied' });
  assert.deepEqual(await ask(kit, 'activate', intent('h-4')), { status: 'applied' });
  assert.match((await w.visit('/exhibitions/tides')).text, /12 February/);
});

test('without a session, from another page, or in another shape, nothing is asked', async () => {
  const asked = { destinationId: 'test' };
  assert.equal((await post(running, '/api/release/history', asked)).status, 401);
  assert.equal((await post(running, '/api/release/history', asked, kit, { origin: 'http://example.test' })).status, 403);
  assert.equal((await post(running, '/api/release/history', { ...asked, actor: 'kit' }, kit)).status, 400);
  assert.equal((await post(running, '/api/release/history', '{', kit)).status, 400);
  assert.equal((await post(running, '/api/release/anything', {}, kit)).status, 404);
  assert.equal((await fetch(`${running.origin}/api/release/history`, { headers: { cookie: kit } })).status, 404);
});

test('a server that doesn’t publish offers nowhere to publish to', async () => {
  assert.deepEqual(await (await post(bare, '/api/release/destinations', {}, kit)).json(), []);
  assert.equal((await post(bare, '/api/release/history', { destinationId: 'test' }, kit)).status, 404);
});

test('screens left open don’t use up the right to ask who is signed in', async () => {
  // The same address asks all of these within one window. Better Auth stops at 100 unless told otherwise.
  const said = await Promise.all(Array.from({ length: 130 }, () => fetch(`${running.origin}/api/auth/get-session`, { headers: { cookie: kit } }).then(r => r.status)));
  assert.deepEqual([...new Set(said)], [200]);
});
