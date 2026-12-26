// Executed from a clean npm consumer inside a disposable, pinned server checkout.
import assert from 'node:assert/strict';
import { Socket } from 'node:net';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import * as sdk from '@modelcontextprotocol/client';
import { combinedIssuer } from '../test/mcp/combined-issuer.ts';
import { markedSessions, syntheticAdmission } from '../test/mcp/synthetic-admission.ts';
import { clientDocuments } from '../src/mcp/oauth.ts';
import { connected } from 'wiblet-dev-rehearsal/connected.mjs';
import { sourceRoutes } from '../src/origin/routes.ts';
import { manualTools } from '../src/mcp/manual-tools.ts';
import { privateCli } from 'wiblet-dev-rehearsal/oauth.mjs';

let network = 0;
Socket.prototype.connect = globalThis.fetch = () => { network++; throw Error('No network'); };
const origin = 'https://installation.example', callback = 'https://cli.example/return', clientId = 'registered';
const db = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
  'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
const base = { ...markedSessions, database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth',
  secret: crypto.randomUUID(), emailAndPassword: { enabled: true }, telemetry: { enabled: false },
  logger: { disabled: true }, onAPIError: { throw: true } };
const identity = betterAuth(base);
const body = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
const owner = await identity.api.signUpEmail({ body });
const combined = combinedIssuer(owner.user.id);
combined.provision(clientId);
db.oauthClient.push({ id: 'row', clientId, name: 'Private CLI', scopes: ['mcp'], redirectUris: [callback],
  tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code'], responseTypes: ['code'],
  requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
db.oauthClientResource.push({ id: 'link', clientId, resourceId: origin + '/mcp', createdAt: new Date() });
const handler = combined.dispatch.remote(base, origin, [callback], clientDocuments([]),
  async page => '<main>' + page.page + '</main>', syntheticAdmission(headers => identity.api.getSession({ headers })));
const login = await identity.handler(new Request(origin + '/api/auth/sign-in/email', { method: 'POST',
  headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: body.email, password: body.password }) }));
const cookie = login.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie);
let exchanges = 0, visits = 0, previous;
const host = { kind: 'agent', sdk, origin, clientId, callback,
  async exchange(request) {
    assert.equal(request.headers.has('cookie'), false);
    assert.equal(request.redirect, 'manual');
    if (request.url.endsWith('/token')) exchanges++;
    const reply = await handler(request);
    if (request.url.endsWith('/token')) {
      assert.equal(reply.status, 200);
      const value = await reply.clone().json();
      assert.ok(value.access_token && !value.refresh_token && value.scope === 'mcp');
    }
    return reply;
  },
  async browser(url) {
    visits++;
    const response = await handler(new Request(url, { headers: { cookie } }));
    const consent = new URL(response.headers.get('location'), origin);
    assert.equal(consent.pathname, '/mcp/consent');
    const page = await handler(new Request(consent, { headers: { cookie } }));
    assert.equal(await page.text(), '<main>consent</main>');
    const decision = await handler(new Request(origin + '/api/auth/oauth2/consent', { method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ oauth_query: consent.search.slice(1), grantId: 'child', accept: true }) }));
    const result = await decision.json();
    previous = result.url;
    return result.url;
  },
};
// The installed host supplies the one trusted binding. No transport can be chosen via argv.
if (process.argv[2] === 'proof-health' && process.argv.length === 3) {
  const { healthProof } = await import('./health.mjs');
  await healthProof({ identity, base, cookie, origin, callback, clientId, sdk,
    admission: syntheticAdmission(headers => identity.api.getSession({ headers })) });
  assert.equal(network, 0);
} else if (process.argv.length > 2) {
  const reply = await privateCli(process.argv.slice(2), host);
  assert.equal(network, 0);
  process.stdout.write(reply.stdout);
  process.exitCode = reply.code;
} else await checks();

async function checks() {
  async function run(words, caller = host, code = 0) {
    const out = await privateCli([...words.split(' '), '--json'], caller);
    assert.equal(out.code, code, words);
    assert.doesNotMatch(out.stdout, /registered|example|Bearer|cookie|access_token|refresh_token|verifier|private-label/);
    const data = JSON.parse(out.stdout);
    assert.equal(data.ok, code === 0);
    return data.result ?? data.error.code;
  }
  assert.deepEqual(await run('auth login'), { authorized: true, scope: 'mcp', persisted: false });
  assert.deepEqual(await run('mcp list'), { tools: ['core_agents_list_v1'] });
  assert.deepEqual(await run('docs list'), { tools: [] });
  assert.equal(await run('doctor --target test', host, 1), 'denied');
  assert.equal(await run('source status', host, 1), 'denied');
  assert.equal(await run('auth login --token private-label', host, 2), 'usage');
  assert.equal(await run('source status', { kind: 'person', resolve: async () => host }, 1), 'denied');
  // Every attempted callback below must fail before exchanging any code.
  for (const browser of [
    async () => previous,
    async () => null,
    async url => {
      const forged = new URL(previous);
      forged.searchParams.set('state', new URL(url).searchParams.get('state'));
      forged.searchParams.set('iss', 'https://other.example/api/auth');
      return forged;
    },
    async url => {
      const dup = new URL(previous);
      dup.searchParams.append('state', new URL(url).searchParams.get('state'));
      return dup;
    },
    async url => {
      const wrong = new URL(previous);
      wrong.pathname = '/other';
      wrong.searchParams.set('state', new URL(url).searchParams.get('state'));
      return wrong;
    },
  ]) assert.equal(await run('auth login', { ...host, browser }, 1), 'unavailable');
  assert.equal(await run('auth login', { ...host, exchange: async () => Response.redirect(origin + '/other') }, 1), 'unavailable');
  const scope = { agent: 'fixture', site: 'site', stage: 'test' };
  let current = true;
  const manuals = manualTools(scope, { async withManual(use) {
    return use({ ...scope, authenticated: true, current, generation: 1, expires: 2, access: ['search'],
      context: { site: scope.site, stage: scope.stage, locale: 'en' } }, {}, 1);
  } });
  const docs = async () => JSON.parse((await connected(['docs', 'list', '--json'],
    async () => ({ kind: 'agent', operations: manuals, ask: assert.fail }))).stdout).result;
  assert.deepEqual(await docs(), { tools: ['core_docs_search_v1'] });
  const source = sourceRoutes({ async read(who) {
    assert.equal(who.sure, false);
    return who.actor === 'owner' ? { site: { name: 'private-label' }, ways: ['git'], way: 'git',
      projects: [], keys: [], servers: [], repository: { address: 'private-label' } } : null;
  } }, {});
  const person = { kind: 'person', resolve: async () => ({ kind: 'person', async get(path) {
    assert.equal(path, '/api/source');
    const said = await source({ id: 'fixture', actor: current ? 'owner' : 'editor' });
    return { status: said ? 200 : 403, said };
  } }) };
  assert.deepEqual(await run('source status', person), { sitePresent: true, selection: 'git',
    repositoryPresent: true, freshness: 'unchecked', busy: null });
  current = false;
  assert.deepEqual(await docs(), { tools: [] });
  assert.equal(await run('source status', person, 1), 'denied');
  assert.equal(exchanges, 4);
  assert.equal(visits, 4);
  assert.equal(network, 0);
  console.log('Passed installed OAuth and dispatcher checks');
}
