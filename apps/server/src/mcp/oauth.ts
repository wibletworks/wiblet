import { accessRequest, projectAccess } from './access-instance.ts';
import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createCimdClientDiscovery, validateClientIdUrl } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { createAuthEndpoint } from 'better-auth/api';
import { type OAuthRefreshToken, getOAuthProviderApi, oauthProvider, oauthProviderAuthServerMetadata, verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { bindingFor, endpoints, network, type RemoteTools } from './network.ts';

const scopes = ['mcp', 'offline_access'];
const error = (error = 'invalid_request', status = 400) =>
  Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

// Operator configuration only. Request data cannot select a transport or add a URL.
export function clientDocuments(urls: readonly string[], load = fetchClientMetadataResource) {
  const allowed = new Set(urls);
  for (const id of allowed) {
    if (validateClientIdUrl(id) || new URL(id).href !== id) throw new Error('Invalid client document URL');
  }
  const permits = (id: string) => !id.includes(':') || allowed.has(id);
  const discovery = createCimdClientDiscovery({
    metadataProfile: 'mcp-2026-07-28',
    isMetadataDocumentUrlAllowed: id => allowed.has(id),
    fetchClientMetadataResource(input, init) {
      const id = input instanceof Request ? input.url : String(input);
      if (!allowed.has(id)) throw new Error('Unconfigured client metadata resource');
      return load(id, init);
    },
    async onClientCreated({ client, context }) {
      // Better Auth links DCR clients automatically, but CIMD registrations need an explicit link.
      await context.context.adapter.create({ model: 'oauthClientResource', data: {
        clientId: client.clientId, resourceId: new URL('/mcp', context.context.baseURL).href, createdAt: new Date(),
      } });
    },
  });
  return { permits, extensions: allowed.size ? [{ clientDiscovery: discovery }] : [] };
}

/** Use identityOptions(pool, origin, secret, false). Pass the returned options to
 * getMigrations at setup only. Never mount the underlying Better Auth router. */
export function oauthOptions(base: BetterAuthOptions, origin: string, documents = clientDocuments([])) {
  const { resource } = endpoints(origin);
  if (base.baseURL !== origin || base.basePath !== '/api/auth' || !base.secret) throw new Error('Missing identity configuration');
  const choice = new AsyncLocalStorage<{ creatorId: string; grantId: string }>();
  const provider = oauthProvider({
    extensions: documents.extensions,
    loginPage: '/mcp/login', consentPage: '/mcp/consent',
    scopes, grantTypes: ['authorization_code', 'refresh_token'],
    resources: [{ identifier: resource, allowedScopes: scopes }],
    enforcePerClientResources: true, clientRegistrationDefaultResources: [resource],
    allowDynamicClientRegistration: true, allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultScopes: scopes, clientRegistrationAllowedScopes: scopes,
    disableJwtPlugin: true, storeTokens: 'hashed', storeClientSecret: 'encrypted',
    accessTokenExpiresIn: 300, codeExpiresIn: 90, refreshTokenExpiresIn: 2592000, refreshTokenReuseInterval: 0,
    postLogin: {
      page: '/mcp/consent', shouldRedirect: () => false,
      consentReferenceId({ user }) {
        const selection = choice.getStore();
        if (selection && selection.creatorId !== user.id) throw new Error('Session changed');
        return selection?.grantId;
      },
    },
    customAccessTokenClaims: ({ referenceId }) => ({ grant: referenceId }),
  });
  // Pathless endpoint gives the provider its adapter context without exposing introspection.
  const local = { id: 'wiblet-mcp', endpoints: {
    inspectMcp: createAuthEndpoint({ method: 'POST', requireHeaders: true }, async ctx => {
      const token = ctx.headers.get('authorization')?.slice(7);
      if (!token) throw new Error('Missing access token');
      const api = getOAuthProviderApi(ctx, provider.options);
      const claims = await api.requireActiveAccessToken(token);
      await projectAccess(origin, claims, async () => {
        const stored = await api.hashToken(token, 'access_token');
        const row = await ctx.context.adapter.findOne<{id:string}>({
          model:'oauthAccessToken', where:[{field:'token',value:stored}], select:['id'],
        });
        return row?.id;
      });
      return claims;
    }),
  } };
  return { options: { ...base, plugins: [provider, local] }, choice };
}

export type BrowserPage = { page: 'login' } | {
  page: 'consent'; creatorId: string; clientId: string; redirectUri: string; loopback: boolean; resource: string; scopes: string[];
};

// The installed identity must check the current second factor and exact session.
export type AdmitSession = (headers: Headers) => Promise<{ actor: string; id: string } | null>;

// Compare only. The provider receives the original URI and binds it to the code.
function nativeKey(uri: string) {
  const match = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?(\/.*)$/.exec(uri);
  if (!match || Number(match[2]) > 65535 || /[#*\s\\]/.test(uri)) return null;
  const key = 'http://' + match[1] + match[3];
  return new URL(key).href === key ? key : null;
}

export function remoteManagement<A>(base: BetterAuthOptions, origin: string, callbacks: readonly string[],
  tools: RemoteTools<A>, documents = clientDocuments([]), render?: (page: BrowserPage) => Promise<string>,
  admit?: AdmitSession) {
  const { options, choice } = oauthOptions(base, origin, documents);
  const { resource, issuer } = endpoints(origin);
  const allowed = new Set(callbacks);
  const native = new Set<string>();
  for (const uri of allowed) {
    const key = nativeKey(uri);
    if (key) native.add(key);
    else {
      const url = URL.parse(uri);
      if (!url || url.href !== uri || /[#*]/.test(uri) || url.username || url.password || url.protocol !== 'https:')
        throw new Error('Invalid configured redirect');
    }
  }
  function callback(uri: string) {
    return allowed.has(uri) || native.has(nativeKey(uri) ?? '');
  }
  const auth = betterAuth(options);
  const verify = async (token: string) => {
    const claims = await auth.api.inspectMcp({ headers: new Headers({ authorization: 'Bearer ' + token }) });
    if (typeof claims.client_id !== 'string' || !documents.permits(claims.client_id)) throw new Error('Unknown client');
    return claims;
  };
  function transport(req:Request) {
    const access=accessRequest(req.signal);
    return network<A>(origin,token=>access.verify(()=>verify(token)),{
      resolve:binding=>tools.resolve(binding),
      list:authority=>access.run(()=>tools.list(authority)),
      call:(authority,name,input)=>access.run(()=>tools.call(authority,name,input)),
    })(req);
  }
  const metadata = oauthProviderAuthServerMetadata(auth);

  async function signed(raw: string) {
    if (!await verifyOAuthQueryParams(raw, base.secret!)) return null;
    const query = new URLSearchParams(raw);
    const clientId = query.get('client_id'), redirectUri = query.get('redirect_uri');
    if (!clientId || !documents.permits(clientId) || !redirectUri || !callback(redirectUri) ||
        query.get('resource') !== resource || query.get('prompt') !== 'consent') return null;
    return { query, clientId, redirectUri };
  }

  async function current(headers: Headers) {
    const live = await admit?.(new Headers(headers));
    if (!live) return null;
    const found = await auth.api.getSession({ headers, query: { disableCookieCache: true, disableRefresh: true } });
    return found && found.user.id === live.actor && found.session.id === live.id ? found : null;
  }

  async function browser(req: Request, url: URL) {
    if (req.method !== 'GET' || !render) return error('invalid_request', 404);
    const checked = await signed(url.search.slice(1));
    if (!checked) return error();
    const { query, clientId, redirectUri } = checked;
    const session = await current(req.headers);
    let page: BrowserPage;
    if (url.pathname === '/mcp/login') {
      if (query.has('ba_pl')) return error();
      if (session) {
        // Re-enter the provider to obtain a new signed consent query bound to this login.
        const resume = new URL(issuer + '/oauth2/authorize');
        for (const name of ['client_id', 'redirect_uri', 'resource', 'scope', 'state', 'response_type',
          'code_challenge', 'code_challenge_method', 'prompt']) {
          const value = query.get(name);
          if (value !== null) resume.searchParams.set(name, value);
        }
        return new Response(null, { status: 303, headers: { location: resume.href } });
      }
      page = { page: 'login' };
    } else {
      // Better Auth 1.7.31 signs ba_pl with the session ID on consent redirects.
      if (!session || query.get('ba_pl') !== session.session.id) return error('access_denied', 403);
      page = { page: 'consent', creatorId: session.user.id, clientId, redirectUri, loopback: !!nativeKey(redirectUri), resource,
        scopes: query.get('scope')?.split(' ') ?? [...scopes] };
    }
    return new Response(await render(page), { headers: {
      'content-type': 'text/html; charset=utf-8', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    } });
  }

  async function handle(req: Request): Promise<Response | null> {
    const response = await transport(req);
    if (response) return response;
    const url = new URL(req.url);
    if (url.origin !== origin) return error('invalid_request', 403);
    if (url.pathname === '/mcp/login' || url.pathname === '/mcp/consent') return browser(req, url);
    if (url.pathname === '/.well-known/oauth-authorization-server/api/auth' && req.method === 'GET') {
      const data = await (await metadata(req)).json() as Record<string, unknown>;
      if (data.issuer !== issuer) return error('server_error', 500);
      const keys = ['issuer', 'authorization_endpoint', 'token_endpoint', 'registration_endpoint', 'revocation_endpoint',
        'scopes_supported', 'response_types_supported', 'response_modes_supported', 'grant_types_supported',
        'client_id_metadata_document_supported', 'code_challenge_methods_supported', 'authorization_response_iss_parameter_supported'];
      return Response.json({ ...Object.fromEntries(keys.map(key => [key, data[key]])),
        token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'] });
    }
    if (!url.href.startsWith(issuer + '/oauth2/')) return null;
    const route = url.pathname.slice('/api/auth/oauth2/'.length);
    const headers = new Headers(req.headers);
    headers.delete('content-length');
    if (route === 'authorize' && req.method === 'GET') {
      const q = url.searchParams;
      if (!q.get('client_id') || !documents.permits(q.get('client_id')!) ||
          (q.has('scope') && !q.get('scope')?.split(' ').includes('mcp')) ||
          new Set(q.keys()).size !== q.size || q.get('resource') !== resource ||
          !callback(q.get('redirect_uri') ?? '') || q.get('code_challenge_method') !== 'S256' ||
          !/^[\w-]{43}$/.test(q.get('code_challenge') ?? '') || q.get('response_type') !== 'code' ||
          (q.has('prompt') && q.get('prompt') !== 'consent')) return error();
      q.set('prompt', 'consent');
      return auth.handler(new Request(url, { headers }));
    }
    if (req.method !== 'POST' || url.search) return error();
    const mime = headers.get('content-type')?.split(';')[0]?.trim();
    if (route === 'consent') {
      if (headers.get('origin') !== origin || mime !== 'application/json') return error('access_denied', 403);
      const { accept, oauth_query, grantId } = await req.json() as Record<string, unknown>;
      if (typeof accept !== 'boolean' || typeof oauth_query !== 'string') return error();
      const checked = await signed(oauth_query);
      if (!checked) return error();
      const { query, clientId } = checked;
      const session = await current(headers);
      if (!session || query.get('ba_pl') !== session.session.id) return error('access_denied', 403);
      const forward = () => auth.handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({ accept, oauth_query }) }));
      if (!accept) return forward();
      if (typeof grantId !== 'string' || !grantId) return error('access_denied', 403);
      const binding = { creatorId: session.user.id, clientId, grantId };
      if (!await tools.resolve(binding)) return error('access_denied', 403);
      const confirmed = await current(headers);
      if (confirmed?.session.id !== session.session.id || confirmed.user.id !== binding.creatorId)
        return error('access_denied', 403);
      return choice.run(binding, forward);
    }
    // This deployment only supports public clients and bearer credentials.
    if (headers.has('dpop') || headers.has('authorization')) return error();
    headers.delete('cookie');
    if (route === 'register' && mime === 'application/json') {
      const { redirect_uris, token_endpoint_auth_method, client_name, application_type } = await req.json() as Record<string, unknown>;
      if (token_endpoint_auth_method !== 'none' || !Array.isArray(redirect_uris) || !redirect_uris.length ||
          !redirect_uris.every(uri => allowed.has(uri))) return error('invalid_redirect_uri');
      const kind = redirect_uris.some(uri => nativeKey(uri)) ? 'native' : 'web';
      if (application_type !== undefined && application_type !== kind) return error('invalid_client_metadata');
      return auth.handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({
        application_type: kind,
        redirect_uris, token_endpoint_auth_method, client_name, grant_types: ['authorization_code','refresh_token'],
        response_types: ['code'], scope: scopes.join(' '),
      }) }));
    }
    if (!['token', 'revoke'].includes(route) || mime !== 'application/x-www-form-urlencoded') return error();
    const form = new URLSearchParams(await req.text());
    if (new Set(form.keys()).size !== form.size || !form.get('client_id') || !documents.permits(form.get('client_id')!)) return error();
    if (route === 'token' && (form.get('resource') !== resource ||
        (form.get('grant_type') === 'authorization_code' && !callback(form.get('redirect_uri') ?? '')))) return error();
    if (route === 'token' && form.get('grant_type') === 'refresh_token') {
      // Better Auth 1.7.31 rotates before our final grant check. Retrying that refused
      // rotation would trigger replay protection for every grant of this user/client.
      // Match its unprefixed, hashed storage. Never take the binding from the caller.
      const token = form.get('refresh_token');
      if (!token) return error();
      const row = await (await auth.$context).adapter.findOne<OAuthRefreshToken>({
        model: 'oauthRefreshToken',
        where: [{ field: 'token', value: createHash('sha256').update(token).digest('base64url') }],
        select: ['clientId', 'userId', 'referenceId', 'revoked'],
      });
      if (!row || row.clientId !== form.get('client_id') || !row.userId || !row.referenceId)
        return error('invalid_grant');
      // Spent tokens must still reach the provider's replay defense. This check only
      // prevents a fresh rotation. Provider validation and the final check still apply.
      if (!row.revoked && !await tools.resolve({ creatorId: row.userId, clientId: row.clientId, grantId: row.referenceId }))
        return error('invalid_grant');
    }
    const result = await auth.handler(new Request(url, { method: 'POST', headers, body: form }));
    if (!result.ok || route === 'revoke') return result;
    // Check the exact resulting subject and reference before releasing any credentials.
    const tokens = await result.json() as Record<string, unknown>;
    const binding = typeof tokens.access_token === 'string' && bindingFor(origin, await verify(tokens.access_token));
    if (!binding || binding.clientId !== form.get('client_id') || !await tools.resolve(binding)) return error('invalid_grant');
    return Response.json(tokens, { headers: { 'cache-control': 'no-store', pragma: 'no-cache' } });
  }
  return async (req: Request) => {
    try {
      const result = await handle(req);
      const path = new URL(req.url).pathname;
      if (result && (path.startsWith('/api/auth/oauth2/') || path === '/mcp/login' || path === '/mcp/consent')) {
        result.headers.set('cache-control', 'no-store');
        result.headers.set('referrer-policy', 'no-referrer');
      }
      return result;
    }
    catch { return error('server_error', 500); }
  };
}
