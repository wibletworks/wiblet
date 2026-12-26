import { connected } from './connected.mjs';

// Only the trusted installation supplies SDK, transport and browser. No ambient
// configuration, runtime imports, profile selection, token input or on-disk state.
const invalid = () => { throw Error('Unavailable'); };
const unique = q => new Set(q.keys()).size === q.size;
const https = value => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) invalid();
  return url;
};

async function authorize(host, run) {
  const { origin, callback, clientId, sdk } = host;
  if (https(origin).origin !== origin || https(callback).origin + https(callback).pathname !== callback ||
      typeof clientId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(clientId)) invalid();
  const resource = origin + '/mcp', issuer = origin + '/api/auth';
  const metadata = origin + '/.well-known/oauth-protected-resource/mcp';
  const discovery = origin + '/.well-known/oauth-authorization-server/api/auth';
  const token = issuer + '/oauth2/token';
  const state = crypto.randomUUID();
  const deadline = Date.now() + 300_000;
  let redirect, verifier, tokens, client, exchanging = false;
  const fetchFn = async (input, init) => {
    const req = new Request(input, { ...init, redirect: 'manual', credentials: 'omit' });
    if (Date.now() >= deadline || req.headers.has('cookie') || req.headers.has('proxy-authorization') ||
        (req.headers.has('authorization') && req.url !== resource) ||
        !(req.url === resource || (req.method === 'GET' && [metadata, discovery].includes(req.url)) ||
          (req.method === 'POST' && req.url === token && exchanging))) invalid();
    const res = await host.exchange(req);
    if (res.redirected || (res.url && res.url !== req.url) || (res.status >= 300 && res.status < 400)) invalid();
    if (req.url === metadata || req.url === discovery) {
      const data = await res.clone().json();
      if (!res.ok || (req.url === metadata ? data.resource !== resource ||
          !Array.isArray(data.authorization_servers) || data.authorization_servers.length !== 1 ||
          data.authorization_servers[0] !== issuer :
          data.issuer !== issuer || data.token_endpoint !== token ||
          data.authorization_endpoint !== issuer + '/oauth2/authorize')) invalid();
    }
    return res;
  };
  const provider = {
    redirectUrl: callback, clientMetadata: { redirect_uris: [callback], client_name: 'Wiblet developer CLI',
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], scope: 'mcp' },
    clientInformation: () => ({ client_id: clientId }),
    state: () => state, tokens: () => tokens,
    saveTokens(value) {
      if (!exchanging || tokens || !value.access_token || value.token_type?.toLowerCase() !== 'bearer' ||
          value.refresh_token || (value.scope !== undefined && value.scope !== 'mcp')) invalid();
      tokens = value;
    },
    redirectToAuthorization(url) {
      if (redirect || exchanging || tokens) invalid();
      redirect = new URL(url);
    },
    saveCodeVerifier(value) { if (verifier || exchanging) invalid(); verifier = value; },
    codeVerifier: () => verifier ?? invalid(), sdkLogger: {},
  };
  try {
    const challenge = await fetchFn(resource);
    if (challenge.status !== 401 || !challenge.headers.get('www-authenticate')?.startsWith(
      'Bearer resource_metadata="' + metadata + '"')) invalid();
    const options = { serverUrl: new URL(resource), resourceMetadataUrl: new URL(metadata), scope: 'mcp', fetchFn };
    if (await sdk.auth(provider, options) !== 'REDIRECT' || !redirect || !verifier) invalid();
    const q = redirect.searchParams;
    if (https(redirect).origin + redirect.pathname !== issuer + '/oauth2/authorize' || !unique(q) ||
        q.get('state') !== state || q.get('client_id') !== clientId || q.get('resource') !== resource ||
        q.get('scope') !== 'mcp' || q.get('redirect_uri') !== callback || q.get('response_type') !== 'code' ||
        q.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(q.get('code_challenge') ?? '')) invalid();
    const returned = https(await host.browser(redirect.href));
    const params = returned.searchParams;
    if (Date.now() >= deadline || returned.origin + returned.pathname !== callback || !unique(params) || params.get('state') !== state ||
        params.get('iss') !== issuer || !params.get('code') ||
        [...params.keys()].some(k => !['code', 'state', 'iss'].includes(k))) invalid();
    const transport = new sdk.StreamableHTTPClientTransport(new URL(resource), { authProvider: provider, fetch: fetchFn });
    exchanging = true;
    await transport.finishAuth(params);
    exchanging = false;
    verifier = undefined;
    if (!tokens) invalid();
    client = new sdk.Client({ name: 'wiblet-dev', version: '1' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(transport);
    return await run({
      async list() {
        const page = await client.listTools();
        if (page.nextCursor !== undefined) invalid();
        return page.tools;
      },
      async call(name, args) {
        if (name !== 'core_diagnostics_health_v1' || Object.keys(args).length) invalid();
        const reply = await client.callTool({ name, arguments: {} });
        if (reply.isError && reply.structuredContent?.status !== 'denied') invalid();
        return reply.structuredContent;
      },
    });
  } finally {
    try { await client?.close(); } finally { tokens = verifier = redirect = undefined; }
  }
}

export async function privateCli(args, host) {
  // Parse before opening the browser. The agent path has no access to a browser session.
  if (host.kind === 'person') return connected(args, async () => {
    const bound = await host.resolve();
    return bound?.kind === 'person' ? bound : null;
  });
  const verb = ['auth login', 'docs list', 'mcp list', 'doctor --target test'].find(v => {
    const words = [...v.split(' '), '--json'];
    return words.length === args.length && words.every((w, i) => args[i] === w);
  });
  if (!verb || host.kind !== 'agent') return connected(args, async () => null);
  try {
    return await authorize(host, async operations => {
      const login = verb === 'auth login';
      const report = await connected(login ? ['mcp', 'list', '--json'] : args,
        async () => ({ kind: 'agent', ask: invalid, operations }));
      if (!login || report.code) return report;
      return { code: 0, stdout: JSON.stringify({ format: 1, ok: true,
        result: { authorized: true, scope: 'mcp', persisted: false } }) + '\n' };
    });
  } catch {
    return connected(['mcp', 'list', '--json'], invalid);
  }
}
