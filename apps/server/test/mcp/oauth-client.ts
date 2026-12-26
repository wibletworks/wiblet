import assert from 'node:assert/strict';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { Client, StreamableHTTPClientTransport, auth, type OAuthClientProvider } from '@modelcontextprotocol/client';
import { clientDocuments, remoteManagement } from '../../src/mcp/oauth.ts';

export type Exchange = (request: Request) => Promise<Response>;

type Registration = 'dynamic' | 'document' | 'existing';
type Stage = 'setup' | 'challenge' | 'registration' | 'sign-in' | 'authorization' | 'consent' | 'exchange'
  | `${'2025-11-25' | '2026-07-28'} ${'negotiate' | 'list' | 'call'}`
  | 'refresh' | 'demotion' | 'passed';

/** Client, synthetic owner and provider exist only for this invocation. No redirects followed. */
export async function exerciseClient(origin: string, wire: (local: Exchange) => Exchange, mode: Registration = 'dynamic',
  progress: (stage: Stage) => void = () => {}, native?: { registered: string; selected: string }) {
  progress('setup');
  const cimd = mode === 'document';
  const db: Record<string, Record<string, unknown>[]> = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
    'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
  const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true } };
  const identity = betterAuth(base);
  const body = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
  const person = await identity.api.signUpEmail({ body });
  // The client owns the callback. HTTPS loopback is invalid for both web and native registration.
  // This reserved address is parsed only. fetchFn will reject any attempt to visit it.
  const callback = native?.selected ?? 'https://agent.example/synthetic-callback';
  const registered = native?.registered ?? callback;
  const resource = new URL('/mcp', origin);
  let owner = true;
  let approvedClient: string | undefined;
  const documentUrl = 'https://agent.example/oauth/client.json';
  let loads = 0;
  const documents = clientDocuments(cimd ? [documentUrl] : [], (input, init) => {
    assert.equal(input, documentUrl);
    assert.equal(init?.redirect, 'manual');
    loads++;
    return Response.json({ client_id: documentUrl, client_name: 'Synthetic', redirect_uris: [registered],
      response_types: ['code'], grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none', scope: 'mcp offline_access' }, { headers: { 'cache-control': 'max-age=300' } });
  });
  if (mode === 'existing') {
    db.oauthClient!.push({ id: 'row', clientId: 'registered', name: 'Existing', scopes: ['mcp', 'offline_access'],
      redirectUris: [registered], tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'], requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
    db.oauthClientResource!.push({ id: 'link', clientId: 'registered', resourceId: resource.href, createdAt: new Date() });
  }
  const route = remoteManagement(base, origin, [registered], {
    async resolve({ creatorId, grantId, clientId }) {
      return owner && creatorId === person.user.id && grantId === 'narrow' && clientId === approvedClient ? grantId : null;
    },
    async list() { return [{ name: 'read', inputSchema: { type: 'object' } }]; },
    async call(grant) { return { content: [{ type: 'text', text: grant }] }; },
  }, documents, undefined, async headers => {
    // Scripted admission for protocol tests only.
    const found = await identity.api.getSession({ headers });
    return found && { actor: found.user.id, id: found.session.id };
  });
  const exchange = wire(async request => {
    if (request.url === origin + '/api/auth/sign-in/email' && request.method === 'POST') return identity.handler(request);
    return await route(request) ?? new Response(null, { status: 404 });
  });
  const fetchFn = (url: URL | string, init?: RequestInit) => {
    if (new URL(url).origin !== origin) throw new Error('Unexpected fixture destination');
    return exchange(new Request(url, init));
  };
  let info: Parameters<NonNullable<OAuthClientProvider['saveClientInformation']>>[0] | undefined;
  if (mode === 'existing') info = { client_id: 'registered' };
  let tokens: Parameters<OAuthClientProvider['saveTokens']>[0] | undefined;
  let verifier = '';
  let redirect: URL | undefined;
  const state = crypto.randomUUID();
  const provider: OAuthClientProvider = {
    ...(cimd ? { clientMetadataUrl: documentUrl } : {}),
    redirectUrl: callback, clientMetadata: { redirect_uris: [registered], client_name: 'Synthetic',
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'], scope: 'mcp offline_access' },
    clientInformation: () => info, saveClientInformation(value) { info = value; },
    tokens: () => tokens, saveTokens(value) { tokens = value; },
    state: () => state, redirectToAuthorization(url) { redirect = url; },
    saveCodeVerifier(value) { verifier = value; }, codeVerifier: () => verifier,
    sdkLogger: {},
  };
  progress('challenge');
  const challenge = await fetchFn(resource);
  assert.equal(challenge.status, 401);
  const discovery = /resource_metadata="([^"]+)"/.exec(challenge.headers.get('www-authenticate') ?? '')?.[1];
  assert.ok(discovery);
  const options = { serverUrl: resource, resourceMetadataUrl: new URL(discovery), scope: 'mcp offline_access', fetchFn };
  progress('registration');
  assert.equal(await auth(provider, options), 'REDIRECT');
  assert.ok(redirect && info);
  if (cimd) assert.equal(info.client_id, documentUrl);
  if (mode === 'existing') assert.equal(info.client_id, 'registered');
  progress('sign-in');
  const login = await fetchFn(origin + '/api/auth/sign-in/email', { method: 'POST',
    headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email: body.email, password: body.password }) });
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  if (cimd) {
    const unauthorized = new URL(redirect);
    unauthorized.searchParams.set('client_id', 'https://unconfigured.example/client.json');
    assert.equal((await fetchFn(unauthorized, { headers: { cookie } })).status, 400);
    assert.equal(loads, 0);
  }
  progress('authorization');
  const response = await fetchFn(redirect, { headers: { cookie } });
  const consent = new URL(response.headers.get('location') ?? '/', origin);
  assert.equal(consent.origin, origin);
  assert.equal(consent.pathname, '/mcp/consent');
  assert.equal(consent.searchParams.get('client_id'), info.client_id);
  approvedClient = info.client_id;
  progress('consent');
  const decision = await fetchFn(origin + '/api/auth/oauth2/consent', { method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ oauth_query: consent.search.slice(1), grantId: 'narrow', accept: true }) });
  const result = await decision.json() as { url: string };
  const returned = new URL(result.url);
  assert.equal(returned.searchParams.get('iss'), origin + '/api/auth');
  assert.ok(returned.origin + returned.pathname === callback && returned.searchParams.get('state') === state);
  const transport = () => new StreamableHTTPClientTransport(resource, { authProvider: provider, fetch: fetchFn });
  progress('exchange');
  await transport().finishAuth(returned.searchParams);
  assert.ok(tokens?.refresh_token);
  for (const version of ['2025-11-25', '2026-07-28'] as const) {
    const client = new Client({ name: 'fixture', version: '1' }, {
      versionNegotiation: { mode: version === '2025-11-25' ? 'legacy' : { pin: version } },
    });
    try {
      progress(`${version} negotiate`);
      await client.connect(transport());
      assert.equal(client.getNegotiatedProtocolVersion(), version);
      progress(`${version} list`);
      assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['read']);
      progress(`${version} call`);
      const answer = await client.callTool({ name: 'read', arguments: {} });
      assert.deepEqual(answer.content, [{ type: 'text', text: 'narrow' }]);
    } finally { await client.close(); }
  }
  progress('refresh');
  const old = tokens.refresh_token;
  assert.equal(await auth(provider, options), 'AUTHORIZED');
  assert.ok(tokens.refresh_token && tokens.refresh_token !== old);
  const current = () => fetchFn(resource, { headers: { authorization: 'Bearer ' + tokens!.access_token } });
  assert.equal((await current()).status, 405);
  assert.equal(loads, cimd ? 1 : 0);
  progress('demotion');
  owner = false;
  assert.equal((await current()).status, 401);
  progress('passed');
}
