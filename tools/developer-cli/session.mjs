// Only the trusted installation supplies SDK, transport and browser. No ambient
// configuration, runtime imports, profile selection, token input or on-disk state.
const invalid = () => { throw Error('Unavailable'); };
const unique = q => new Set(q.keys()).size === q.size;
const https = value => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) invalid();
  return url;
};

async function discoverOrLogin(host, listener) {
  const { origin, registered, clientId, sdk } = host;
  const callback = listener?.url;
  if (listener && (!Number.isInteger(listener.port) || listener.port < 1024 || listener.port > 65535 ||
      callback !== registered.replace('/callback', ':' + listener.port + '/callback'))) invalid();
  const resource = origin + '/mcp', issuer = origin + '/api/auth';
  const metadata = origin + '/.well-known/oauth-protected-resource/mcp';
  const discovery = origin + '/.well-known/oauth-authorization-server/api/auth';
  const token = issuer + '/oauth2/token';
  const state = crypto.randomUUID();
  const deadline = Date.now() + 300_000;
  let redirect, verifier, tokens, exchanging = false;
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
    redirectUrl: callback, clientMetadata: { redirect_uris: [registered], client_name: 'Wiblet developer CLI',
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
    if (!listener) {
      await fetchFn(metadata);
      await fetchFn(discovery);
      return { resource, issuer, discovery: 'verified', identity: 'unchecked', grants: 'unchecked' };
    }
    const options = { serverUrl: new URL(resource), resourceMetadataUrl: new URL(metadata), scope: 'mcp', fetchFn };
    if (await sdk.auth(provider, options) !== 'REDIRECT' || !redirect || !verifier) invalid();
    const q = redirect.searchParams;
    if (https(redirect).origin + redirect.pathname !== issuer + '/oauth2/authorize' || !unique(q) ||
        q.get('state') !== state || q.get('client_id') !== clientId || q.get('resource') !== resource ||
        q.get('scope') !== 'mcp' || q.get('redirect_uri') !== callback || q.get('response_type') !== 'code' ||
        q.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(q.get('code_challenge') ?? '')) invalid();
    const raw = await listener.authorize(redirect.href);
    if (raw === null) throw cancelled;
    if (typeof raw !== 'string' || !raw.startsWith(callback + '?') || raw.includes('#')) invalid();
    const returned = new URL(raw);
    const params = returned.searchParams;
    if (Date.now() >= deadline || returned.origin + returned.pathname !== callback || !unique(params) || params.get('state') !== state ||
        params.get('iss') !== issuer || !params.get('code') ||
        [...params.keys()].some(k => !['code', 'state', 'iss'].includes(k))) invalid();
    const transport = new sdk.StreamableHTTPClientTransport(new URL(resource), { authProvider: provider, fetch: fetchFn });
    exchanging = true;
    await transport.finishAuth(params);
    exchanging = false;
    verifier = undefined;
    if (!tokens || !Number.isSafeInteger(tokens.expires_in) || tokens.expires_in < 1 ||
        tokens.expires_in > 300 || Date.now() >= deadline) invalid();
    return { bearer: tokens.access_token, until: Date.now() + tokens.expires_in * 1000 };
  } finally {
    verifier = tokens = redirect = undefined;
  }
}

const cancelled = Symbol(), denied = Symbol();
export const verbs = Object.freeze(['doctor', 'auth login', 'auth status', 'auth logout', 'whoami', 'mcp list', 'source inspect']);
const success = result => ({ format: 1, ok: true, result });
const failure = code => ({ format: 1, ok: false, error: { code, message: {
  usage: 'Choose a supported host command and --json. Device codes are unavailable.',
  denied: 'Check your selected profile and current access.',
  cancelled: 'Sign-in cancelled. No new credential saved.',
  unavailable: 'Check the trusted installation, credential store and SDK.',
}[code] } });

// The host must supply an OS-backed, atomic vault. A new login cannot silently
// replace an active account. Store no refresh tokens, session cookies or codes.
function target(host) {
  const { origin, profile, installation, workspace, site, stage, clientId, registered } = host;
  if (https(origin).origin !== origin || !['dev', 'test'].includes(stage) ||
      ![profile, installation, workspace, site, clientId].every(x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x)) ||
      !['localhost', '127.0.0.1', '[::1]'].some(h => registered === 'http://' + h + '/callback')) invalid();
  return { origin, profile, installation, workspace, site, stage, clientId, registered };
}

async function query(host, slot, credential, verb) {
  const resource = slot.origin + '/mcp';
  const { sdk } = host;
  const client = new sdk.Client({ name: 'wiblet-dev', version: '1' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  // The SDK can wrap a fetch rejection. Remember only an observed HTTP
  // refusal for this query, never infer it from exception text or response data.
  let refused = false;
  const fetch = async (input, init) => {
    if (refused) throw denied;
    const req = new Request(input, { ...init, redirect: 'manual', credentials: 'omit' });
    if (req.url !== resource || req.headers.has('cookie') || req.headers.has('authorization') ||
        req.headers.has('proxy-authorization') || Date.now() >= credential.until) invalid();
    req.headers.set('authorization', 'Bearer ' + credential.bearer);
    const res = await host.exchange(req);
    if (res.redirected || (res.url && res.url !== resource) || res.headers.has('location')) invalid();
    if (res.status === 401 || res.status === 403) {
      refused = true;
      throw denied;
    }
    if (!res.ok && res.status !== 405) invalid();
    return res;
  };
  try {
    await client.connect(new sdk.StreamableHTTPClientTransport(new URL(resource), { fetch }));
    const page = await client.listTools();
    if (page.nextCursor !== undefined || page.tools.length > 1024) invalid();
    const tools = page.tools.map(t => t.name).sort();
    if (tools.some(n => !/^[a-z][a-z0-9_]{0,119}_v[1-9][0-9]{0,5}$/.test(n)) ||
        new Set(tools).size !== tools.length) invalid();
    if (verb === 'mcp list') return { tools };
    if (verb === 'source inspect') {
      const name = 'core_project_read_v1';
      if (!tools.includes(name)) throw denied;
      const reply = await client.callTool({ name, arguments: {} });
      const result = reply.structuredContent;
      if (reply.isError || result?.status !== 'ok') throw denied;
      const out = result.output;
      if (out?.status !== 'ok' || out.site !== slot.site || ![out.digest, out.base].every(
        v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v))) invalid();
      return { site: out.site, digest: out.digest, base: out.base };
    }
    // MCP discovery proves current access, not the grant creator's identity.
    return { active: true, clientId: slot.clientId, profile: slot.profile, resource,
      configuredTarget: { installation: slot.installation, workspace: slot.workspace, site: slot.site, stage: slot.stage },
      principal: 'unavailable', expiresAt: new Date(credential.until).toISOString() };
  } catch (error) {
    throw refused ? denied : error;
  } finally { await client.close(); }
}

export async function sessionCommand(args, supplied) {
  const verb = verbs.find(v => {
    const words = [...v.split(' '), '--json'];
    return args.length === words.length && words.every((word, i) => args[i] === word);
  });
  if (!verb) return failure('usage');
  try {
    const host = Object.freeze({ ...supplied });
    const slot = target(host);
    if (verb === 'doctor') return success(await discoverOrLogin(host, null));
    const key = JSON.stringify(['wiblet-dev', 1, slot]);
    const store = host.vault;
    const saved = await store.read(key);
    const replace = async next => {
      if (await store.compareAndSwap(key, saved?.revision ?? null, next) !== true) invalid();
    };
    if (saved !== null && (!saved?.revision || saved.value?.key !== key)) invalid();
    if (verb === 'auth logout') {
      if (saved) await replace(null);
      return success({ active: false, remoteRevoked: false });
    }
    let credential = saved?.value;
    if (credential && (!Number.isSafeInteger(credential.until) || credential.until > Date.now() + 300_000)) invalid();
    if (credential && credential.until <= Date.now()) {
      if (verb !== 'auth login') await replace(null);
      credential = null;
    }
    if (verb === 'auth login') {
      if (credential) throw denied;
      const listener = await host.reserve(slot.registered);
      if (!listener || typeof listener.close !== 'function') invalid();
      try { credential = { ...await discoverOrLogin(host, listener), key }; }
      finally { await listener.close(); }
    }
    if (!credential) {
      if (verb === 'auth status') return success({ active: false });
      throw denied;
    }
    if (typeof credential.bearer !== 'string' || !/^[A-Za-z0-9._~+/-]{1,4096}={0,2}$/.test(credential.bearer)) invalid();
    const result = await query(host, slot, credential, verb);
    if (Date.now() >= credential.until) throw denied;
    if (verb === 'auth login') await replace(credential);
    else if ((await store.read(key))?.revision !== saved.revision) throw denied;
    return success(result);
  } catch (error) {
    return failure(error === cancelled ? 'cancelled' : error === denied ? 'denied' : 'unavailable');
  }
}
