import { createMcpHandler, Server, type Tool, type CallToolResult } from '@modelcontextprotocol/server';

export interface Binding { creatorId: string; grantId: string; clientId: string }
export interface RemoteTools<A> {
  /** Re-read the grant and its creator. Never cache an authority across requests. */
  resolve(binding: Binding): Promise<A | null>;
  list(authority: A): Promise<Tool[]>;
  /** The dispatcher must enforce authority again at commit, including for guessed tool names. */
  call(authority: A, name: string, input: Record<string, unknown>): Promise<CallToolResult>;
}

export function endpoints(origin: string) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Expected a canonical HTTPS management origin');
  return { resource: origin + '/mcp', issuer: origin + '/api/auth',
    metadata: origin + '/.well-known/oauth-protected-resource/mcp' };
}

/** Only consume a payload obtained from the provider's local requireActiveAccessToken. */
function activeBinding(origin: string, claims: Record<string, unknown>): Binding | null {
  const { issuer, resource } = endpoints(origin);
  const { active, iss, aud, exp, sub, client_id, grant, scope, cnf, token_type } = claims;
  if (active !== true || iss !== issuer || aud !== resource || cnf !== undefined ||
      typeof token_type !== 'string' || token_type.toLowerCase() !== 'bearer' ||
      typeof exp !== 'number' || !Number.isSafeInteger(exp) || exp <= Date.now() / 1000 ||
      (scope !== undefined && typeof scope !== 'string') ||
      typeof sub !== 'string' || !sub || typeof client_id !== 'string' || !client_id ||
      typeof grant !== 'string' || !grant) return null;
  return { creatorId: sub, clientId: client_id, grantId: grant };
}

function scoped(claims: Record<string, unknown>) {
  return typeof claims.scope === 'string' && claims.scope.split(' ').includes('mcp');
}

export function bindingFor(origin: string, claims: Record<string, unknown>): Binding | null {
  return scoped(claims) ? activeBinding(origin, claims) : null;
}

export function network<A>(origin: string, verify: (token: string) => Promise<Record<string, unknown>>, tools: RemoteTools<A>) {
  const { metadata, resource, issuer } = endpoints(origin);
  return async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url);
    if (!['/mcp', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'].includes(url.pathname)) return null;
    const from = request.headers.get('origin');
    if (url.origin !== origin || (from !== null && from !== origin)) return new Response(null, { status: 403 });
    if (url.search) return new Response(null, { status: 400 });
    if (url.pathname !== '/mcp') {
      if (request.method !== 'GET') return new Response(null, { status: 405, headers: { allow: 'GET' } });
      return Response.json({ resource, authorization_servers: [issuer], scopes_supported: ['mcp', 'offline_access'],
        bearer_methods_supported: ['header'] });
    }
    const token = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    const claims = token ? await verify(token).catch(() => null) : null;
    const binding = claims && activeBinding(origin, claims);
    const authority = binding && await tools.resolve(binding).catch(() => null);
    if (!authority) return new Response(null, { status: 401, headers: {
      'cache-control': 'no-store',
      'www-authenticate': `Bearer resource_metadata="${metadata}", scope="mcp offline_access"` +
        (request.headers.has('authorization') ? ', error="invalid_token"' : ''),
    } });
    // The SDK selects the operation. Never trust a method header or echo an
    // unscoped RPC result. A challenge requires a positive visibility decision.
    const permitted = scoped(claims!);
    let challenge = false;
    function forbidden() {
      const headers = new Headers({ 'cache-control': 'no-store' });
      if (challenge && !request.signal.aborted)
        headers.set('www-authenticate', `Bearer resource_metadata="${metadata}", scope="mcp", error="insufficient_scope"`);
      return new Response(null, { status: 403, headers });
    }
    // One request per instance. No ambient cookie, token or raw header reaches a tool.
    const handler = createMcpHandler(() => {
      const server = new Server({ name: 'wiblet', version: '0.1.0' }, { capabilities: { tools: {} } });
      server.setRequestHandler('tools/list', async () => {
        try {
          const visible = await tools.list(authority);
          if (!permitted) {
            challenge = visible.length > 0;
            return { tools: [] };
          }
          return { tools: visible };
        }
        catch { throw new Error('Tool list unavailable'); }
      });
      server.setRequestHandler('tools/call', async ({ params }) => {
        try {
          const visible = (await tools.list(authority)).some(tool => tool.name === params.name);
          if (!permitted) challenge = visible;
          else if (visible) return await tools.call(authority, params.name, params.arguments ?? {});
          return { isError: true, content: [{ type: 'text', text: 'Denied' }] };
        } catch {
          return { isError: true, content: [{ type: 'text', text: 'Outcome unknown. Check before retrying.' }] };
        }
      });
      return server;
    }, { legacy: 'stateless', logger: {}, maxSubscriptions: 0 });
    try {
      const response = await handler.fetch(request);
      if (!permitted) {
        await response.body?.cancel();
        return forbidden();
      }
      response.headers.set('cache-control', 'no-store');
      return response;
    } catch { return permitted ? new Response(null, { status: 500 }) : forbidden(); }
  };
}
