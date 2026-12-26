// The official MCP client signs in for one invented owner. The issuer, its storage and the browser steps are in memory. No socket.
import assert from 'node:assert/strict';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { auth, Client, StreamableHTTPClientTransport, type OAuthClientProvider } from '@modelcontextprotocol/client';
import { clientDocuments, remoteManagement } from '../src/mcp/oauth.ts';
import type { RemoteTools } from '../src/mcp/network.ts';

const origin = 'https://management.example', callback = 'https://agent.example/synthetic-callback';
const models = ['user', 'account', 'session', 'verification', 'oauthClient', 'oauthResource', 'oauthClientResource', 'oauthAccessToken',
  'oauthRefreshToken', 'oauthConsent', 'oauthClientAssertion'];

/** `tools` gets the owner's ID and must recognise the grant they pick. Gives back what a signed-in agent can do. */
export async function signedInAgent<A>(grant: string, tools: (owner: string) => RemoteTools<A>) {
  const base = { database: memoryAdapter(Object.fromEntries(models.map(name => [name, []]))), baseURL: origin, basePath: '/api/auth',
    secret: crypto.randomUUID(), emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true } };
  const identity = betterAuth(base), person = { email: 'owner@example.test', name: 'Owner', password: crypto.randomUUID() };
  const owner = (await identity.api.signUpEmail({ body: person })).user.id;
  const remote = tools(owner);
  let clientId = '';
  const route = remoteManagement(base, origin, [callback], { ...remote,
    // Only the client that this owner approved.
    resolve: async binding => binding.clientId === clientId ? remote.resolve(binding) : null,
  }, clientDocuments([]), undefined, async headers => {
    const found = await identity.api.getSession({ headers });
    return found && { actor: found.user.id, id: found.session.id };
  });
  const fetchFn = async (url: URL | string, init?: RequestInit) => {
    const request = new Request(url, init);
    assert.equal(new URL(request.url).origin, origin);
    if (request.url === origin + '/api/auth/sign-in/email') return identity.handler(request);
    return await route(request) ?? new Response(null, { status: 404 });
  };
  let info: any, tokens: any, verifier = '', redirect: URL | undefined;
  const state = crypto.randomUUID();
  const provider: OAuthClientProvider = {
    redirectUrl: callback, clientMetadata: { redirect_uris: [callback], client_name: 'Synthetic', token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'mcp offline_access' },
    clientInformation: () => info, saveClientInformation(value) { info = value; }, tokens: () => tokens, saveTokens(value) { tokens = value; },
    state: () => state, redirectToAuthorization(url) { redirect = url; }, saveCodeVerifier(value) { verifier = value; }, codeVerifier: () => verifier,
  };
  const resource = new URL('/mcp', origin);
  assert.equal((await fetchFn(resource)).status, 401, 'nothing before sign-in');
  const options = { serverUrl: resource, resourceMetadataUrl: new URL('/.well-known/oauth-protected-resource/mcp', origin), scope: 'mcp offline_access', fetchFn };
  assert.equal(await auth(provider, options), 'REDIRECT');
  const post = (path: string, body: object, cookie = '') => fetchFn(origin + path, { method: 'POST',
    headers: { origin, 'content-type': 'application/json', ...(cookie && { cookie }) }, body: JSON.stringify(body) });
  const cookie = (await post('/api/auth/sign-in/email', { email: person.email, password: person.password })).headers.get('set-cookie')!.split(';')[0]!;
  const consent = new URL((await fetchFn(redirect!, { headers: { cookie } })).headers.get('location')!, origin);
  assert.equal(consent.pathname, '/mcp/consent');
  clientId = info.client_id;
  const decided = await (await post('/api/auth/oauth2/consent', { oauth_query: consent.search.slice(1), grantId: grant, accept: true }, cookie)).json() as { url: string };
  const transport = () => new StreamableHTTPClientTransport(resource, { authProvider: provider, fetch: fetchFn });
  await transport().finishAuth(new URL(decided.url).searchParams);
  const client = new Client({ name: 'fixture', version: '1' });
  await client.connect(transport());
  return { owner, client,
    refresh: () => auth(provider, options),
    status: async () => (await fetchFn(resource, { headers: { authorization: 'Bearer ' + tokens.access_token } })).status };
}
