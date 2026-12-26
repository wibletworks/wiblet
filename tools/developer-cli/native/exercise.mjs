import assert from 'node:assert/strict';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import * as sdk from '@modelcontextprotocol/client';
import { remoteManagement } from '../src/mcp/oauth.ts';
import { sessionCommand } from 'wiblet-dev-rehearsal/session.mjs';

const origin = 'https://management.example', clientId = 'registered';
const db = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
  'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
  emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true } };
const identity = betterAuth(base);
const body = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
const owner = await identity.api.signUpEmail({ body });
const login = await identity.handler(new Request(origin + '/api/auth/sign-in/email', { method: 'POST',
  headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: body.email, password: body.password }) }));
const cookie = login.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie);
const registered = ['localhost','127.0.0.1','[::1]'].map(h => 'http://' + h + '/callback');
db.oauthClient.push({ id: 'row', clientId, name: 'Private CLI', scopes: ['mcp'], redirectUris: registered,
  tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code'], responseTypes: ['code'],
  requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
db.oauthClientResource.push({ id: 'link', clientId, resourceId: origin + '/mcp', createdAt: new Date() });
let active = true, visible = true, calls = 0, admitted = true, site = 'museum';
const name = 'core_project_read_v1';
const route = remoteManagement(base, origin, registered, {
  async resolve(binding) {
    return active && binding.creatorId === owner.user.id && binding.grantId === 'selected' &&
      binding.clientId === clientId ? 'selected' : null;
  },
  async list() { return visible ? [{ name, inputSchema: { type: 'object' } }] : []; },
  async call(grant, tool, input) {
    assert.equal(grant, 'selected');
    assert.equal(tool, name);
    assert.deepEqual(input, {});
    calls++;
    return { content: [], structuredContent: { status: 'ok', output: { status: 'ok', site,
      digest: 'a'.repeat(64), base: 'b'.repeat(64), files: { template: 'private-marker' } } } };
  },
}, undefined, undefined, async headers => {
  const found = await identity.api.getSession({ headers });
  return admitted && found ? { actor: found.user.id, id: found.session.id } : null;
});
const records = new Map();
let revision = 0, closed = 0, reserves = 0, edits = url => url;
const host = { origin, clientId, registered: registered[1], sdk, stage: 'test', profile: 'demo',
  installation: 'local', workspace: 'one', site,
  vault: {
    async read(key) { return records.get(key) ?? null; },
    async compareAndSwap(key, old, value) {
      if ((records.get(key)?.revision ?? null) !== old) return false;
      if (value === null) records.delete(key);
      else records.set(key, { revision: ++revision, value });
      return true;
    },
  },
  async exchange(request) {
    assert.equal(new URL(request.url).origin, origin);
    assert.equal(request.redirect, 'manual');
    assert.ok(!request.headers.has('cookie'));
    return route(request);
  },
  async reserve(registered) {
    const port = 50000 + reserves++;
    return { port, url: registered.replace('/callback', ':' + port + '/callback'),
      async close() { closed++; },
      async authorize(url) {
        const response = await route(new Request(url, { headers: { cookie } }));
        const consent = new URL(response.headers.get('location'), origin);
        assert.equal(consent.pathname, '/mcp/consent');
        const decision = await route(new Request(origin + '/api/auth/oauth2/consent', { method: 'POST',
          headers: { cookie, origin, 'content-type': 'application/json' },
          body: JSON.stringify({ oauth_query: consent.search.slice(1), grantId: 'selected', accept: true }) }));
        return edits((await decision.json()).url);
      } };
  },
};
async function run(command, ok = true, override = {}) {
  const out = await sessionCommand([...command.split(' '), '--json'], { ...host, ...override });
  assert.equal(out.ok, ok, command + ' ' + out.error?.code);
  assert.doesNotMatch(JSON.stringify(out), /private-marker|access_token|refresh_token|cookie|password|verifier/);
  assert.equal(closed, reserves);
  return out.result ?? out.error;
}
for (const callback of registered) {
  host.registered = callback;
  assert.equal((await run('auth login')).active, true);
  const who = await run('whoami');
  assert.equal(who.clientId, clientId);
  assert.equal(who.principal, 'unavailable');
  assert.deepEqual((await run('mcp list')).tools, [name]);
  assert.equal((await run('auth status')).active, true);
  assert.equal((await run('auth status', true, { profile: 'another' })).active, false);
  await run('auth login', false);
  await run('whoami', false, { stage: 'live' });
  let reads = 0;
  const raced = { read: key => ++reads === 1 ? records.get(key) : null };
  assert.equal((await run('whoami', false, { vault: raced })).code, 'denied');
  assert.equal((await run('auth status', true, { stage: 'dev' })).active, false);
  assert.equal((await run('source inspect')).digest, 'a'.repeat(64));
  visible = false;
  assert.equal((await run('source inspect', false)).code, 'denied');
  visible = true;
  site = 'other';
  await run('source inspect', false);
  site = 'museum';
  active = false;
  await run('whoami', false);
  active = true;
  await run('auth logout');
  assert.equal(records.size, 0);
}
assert.equal(calls, 6);
await run('auth login');
const [slot, saved] = [...records.entries()][0];
const copy = { ...saved.value, until: Date.now() - 1 };
await host.vault.compareAndSwap(slot, saved.revision, copy);
assert.equal((await run('auth status')).active, false);
assert.equal(records.size, 0);
await run('auth login', false, { vault: { read: () => ({ revision: 1, value: { ...copy, key: 'wrong' } }) } });
for (edits of [() => null, url => url + '&state=bad', url => url.replace('[::1]', 'localhost'),
  url => url.replace('/callback?', '/other?')]) {
  await run('auth login', false);
  assert.equal(records.size, 0);
}
edits = url => url;
assert.equal((await run('auth login --device', false)).code, 'usage');
await run('auth login', false, { vault: { ...host.vault, compareAndSwap: async () => false } });
assert.equal(records.size, 0);
const before = reserves;
await run('auth login', false, { origin: 'http://management.example' });
await run('auth login', false, { registered: 'http://example.org/callback' });
assert.equal(reserves, before);
for (const response of [Response.redirect(origin + '/different'),
  Response.json({ resource: origin + '/mcp', authorization_servers: ['https://other.example'] })]) {
  let redirected = false;
  await run('auth login', false, { exchange(request) {
    if (request.url.includes('.well-known')) { redirected = true; return response; }
    return host.exchange(request);
  } });
  assert.ok(redirected);
}
admitted = false;
await run('auth login', false);
assert.equal(records.size, 0);
console.log('Passed installed native OAuth with three literal hosts, scoped source reads and refusals');
