// Wiblet's own sign-in code on in-memory storage, with a made-up person, client and two grants. For the checks only.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { remoteManagement } from '../../apps/server/src/mcp/oauth.ts';

const from = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const load = name => import(pathToFileURL(from.resolve(name)).href);
const { betterAuth } = await load('better-auth');
const { memoryAdapter } = await load('better-auth/adapters/memory');
export const clientId = 'registered', tool = 'core_project_read_v1';
export const callbacks = ['http://localhost/callback', 'http://127.0.0.1/callback'];

export async function issuer(origin) {
  const db = Object.fromEntries(['user', 'account', 'session', 'verification', 'oauthClient', 'oauthResource', 'oauthClientResource',
    'oauthAccessToken', 'oauthRefreshToken', 'oauthConsent', 'oauthClientAssertion'].map(k => [k, []]));
  const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true } };
  const identity = betterAuth(base);
  const person = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
  const owner = await identity.api.signUpEmail({ body: person });
  const entered = await identity.handler(new Request(origin + '/api/auth/sign-in/email', { method: 'POST',
    headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(person) }));
  const cookie = entered.headers.get('set-cookie').split(';')[0];
  db.oauthClient.push({ id: 'row', clientId, name: 'Check', scopes: ['mcp', 'offline_access'], redirectUris: callbacks, tokenEndpointAuthMethod: 'none',
    grantTypes: ['authorization_code', 'refresh_token'], responseTypes: ['code'], requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
  db.oauthClientResource.push({ id: 'link', clientId, resourceId: origin + '/mcp', createdAt: new Date() });
  const live = new Set(['selected', 'other']);
  const route = remoteManagement(base, origin, callbacks, {
    resolve: async b => live.has(b.grantId) && b.creatorId === owner.user.id && b.clientId === clientId ? b.grantId : null,
    list: async () => [{ name: tool, inputSchema: { type: 'object' } }],
    call: async () => ({ content: [], structuredContent: { status: 'ok',
      output: { status: 'ok', site: 'museum', digest: 'a'.repeat(64), base: 'b'.repeat(64) } } }),
  }, undefined, undefined, async headers => {
    const found = await identity.api.getSession({ headers });
    return found ? { actor: found.user.id, id: found.session.id } : null;
  });

  // Stands in for the person's browser and Wiblet's approval page. The way back is a real local request.
  async function approve(address, accept = true, grantId = 'selected') {
    const page = new URL((await route(new Request(address, { headers: { cookie } }))).headers.get('location'), origin);
    assert.equal(page.pathname, '/mcp/consent');
    const decision = await route(new Request(origin + '/api/auth/oauth2/consent', { method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ oauth_query: page.search.slice(1), grantId, accept }) }));
    const { url } = await decision.json();
    assert.equal(await new Promise((done, no) => request(url, { agent: false }, r => { r.resume(); done(r.statusCode); }).on('error', no).end()), 200);
  }
  return { route, approve, live };
}
