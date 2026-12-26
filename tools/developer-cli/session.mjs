// Only the trusted installation supplies SDK, transport and browser. No ambient
// configuration, runtime imports, profile selection, token input or on-disk state.
const invalid = () => { throw Error('Unavailable'); };
const opaque = value => typeof value === 'string' && /^[A-Za-z0-9._~+/-]{1,4096}={0,2}$/.test(value);
const unique = q => new Set(q.keys()).size === q.size;
const https = value => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) invalid();
  return url;
};

async function discoverOrLogin(host, listener) {
  const { origin, registered, clientId, sdk } = host;
  const scope = host.renew === true ? 'mcp offline_access' : 'mcp';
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
      token_endpoint_auth_method: 'none', response_types: ['code'], scope,
      grant_types: host.renew === true ? ['authorization_code', 'refresh_token'] : ['authorization_code'] },
    clientInformation: () => ({ client_id: clientId }),
    state: () => state, tokens: () => tokens,
    saveTokens(value) {
      if (!exchanging || tokens || !value.access_token || value.token_type?.toLowerCase() !== 'bearer' ||
          (host.renew === true ? !opaque(value.refresh_token) : value.refresh_token) ||
          (value.scope !== undefined && value.scope !== scope)) invalid();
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
    const options = { serverUrl: new URL(resource), resourceMetadataUrl: new URL(metadata), scope, fetchFn };
    if (await sdk.auth(provider, options) !== 'REDIRECT' || !redirect || !verifier) invalid();
    const q = redirect.searchParams;
    if (https(redirect).origin + redirect.pathname !== issuer + '/oauth2/authorize' || !unique(q) ||
        q.get('state') !== state || q.get('client_id') !== clientId || q.get('resource') !== resource ||
        q.get('scope') !== scope || q.get('redirect_uri') !== callback || q.get('response_type') !== 'code' ||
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
    return { bearer: tokens.access_token, until: Date.now() + tokens.expires_in * 1000,
      ...host.renew === true && { refresh: tokens.refresh_token } };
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
// replace an active account. Store no session cookies or codes, and a refresh
// token only when the host sets `renew`.
function target(host) {
  const { origin, profile, installation, workspace, site, stage, clientId, registered } = host;
  if (https(origin).origin !== origin || !['dev', 'test'].includes(stage) ||
      ![profile, installation, workspace, site, clientId].every(x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x)) ||
      !['localhost', '127.0.0.1', '[::1]'].some(h => registered === 'http://' + h + '/callback')) invalid();
  return { origin, profile, installation, workspace, site, stage, clientId, registered };
}

// One form request to the issuer. The caller decides what a refusal means.
async function send(host, slot, route, fields) {
  const url = slot.origin + '/api/auth/oauth2/' + route;
  const res = await host.exchange(new Request(url, { method: 'POST', redirect: 'manual', credentials: 'omit',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: slot.clientId, ...fields }).toString() }));
  if (res.redirected || (res.url && res.url !== url) || res.headers.has('location')) invalid();
  return res;
}

async function revoke(host, slot, token) {
  try {
    return (await send(host, slot, 'revoke', { token, token_type_hint: 'refresh_token' })).ok;
  } catch { return false; }
}

// A refresh token works once. Sending a spent one makes the issuer end every
// connection of this person and client. So take it out of the vault before it is
// sent, let only the process that did so send it, and never send it again.
const claimFor = 60_000, early = 30_000, pause = 200;

function usable({ until }) {
  if (!Number.isSafeInteger(until) || until > Date.now() + 300_000) invalid();
  return until > Date.now();
}

// The saved record as this command may use it, or null when the person has to sign in.
async function current(host, slot, key, login) {
  const store = host.vault;
  for (;;) {
    const saved = await store.read(key);
    if (saved === null) return null;
    if (!saved?.revision || saved.value?.key !== key) invalid();
    const { claim, refresh, until } = saved.value, left = until - Date.now();
    if (claim) {
      // Another process holds the token. Use what it saves, and never ask the issuer.
      if (left > 0 && left <= claimFor) {
        if (login) throw denied;
        if (host.signal?.aborted) invalid();
        await new Promise(done => setTimeout(done, pause));
      } else await store.compareAndSwap(key, saved.revision, null); // It stopped before it could save
    } else if (refresh && !(left > early && left <= 300_000)) {
      if (host.renew !== true || !opaque(refresh)) invalid();
      if (login) throw denied;
      const renewed = await renewal(host, slot, key, saved);
      if (renewed !== undefined) return renewed;
    } else return saved;
  }
}

// Returns the new record, null when the sign-in is over, or undefined when another process was first.
async function renewal(host, slot, key, saved) {
  // Find out that the server is unreachable while the token is still unspent.
  await discoverOrLogin(host, null);
  const store = host.vault, token = saved.value.refresh;
  const claim = { key, claim: crypto.randomUUID(), until: Date.now() + claimFor };
  if (await store.compareAndSwap(key, saved.revision, claim) !== true) return undefined;
  const held = await store.read(key);
  if (held?.value?.claim !== claim.claim) return undefined;
  let next, refusal = false, spare;
  try {
    const res = await send(host, slot, 'token', { grant_type: 'refresh_token', refresh_token: token, resource: slot.origin + '/mcp' });
    refusal = [400, 401, 403].includes(res.status);
    if (!res.ok) invalid();
    const got = await res.json();
    if (!opaque(got.refresh_token) || got.refresh_token === token) invalid();
    spare = got.refresh_token;
    if (!opaque(got.access_token) || got.token_type?.toLowerCase() !== 'bearer' ||
        (got.scope !== undefined && got.scope !== 'mcp offline_access') ||
        !Number.isSafeInteger(got.expires_in) || got.expires_in < 1 || got.expires_in > 300) invalid();
    next = { key, bearer: got.access_token, until: Date.now() + got.expires_in * 1000, refresh: spare };
  } catch (error) {
    // The token may be spent even when no answer came back. Don't keep it.
    await store.compareAndSwap(key, held.revision, null);
    if (spare) await revoke(host, slot, spare);
    if (refusal) return null;
    throw error;
  }
  if (await keep(host, slot, key, held.revision, next)) return store.read(key);
  return null; // Signed out meanwhile
}

// Give a token back only when the vault says that it doesn't have it. When the
// vault fails instead, the token may be saved, and revoking it would spend it.
async function keep(host, slot, key, revision, next) {
  if (await host.vault.compareAndSwap(key, revision, next) === true) return true;
  if (next.refresh) await revoke(host, slot, next.refresh);
  return false;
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
      principal: 'unavailable', ...credential.refresh && { renews: true }, expiresAt: new Date(credential.until).toISOString() };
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
    const swap = async (revision, next) => {
      if (await store.compareAndSwap(key, revision, next) !== true) invalid();
    };
    if (verb === 'auth logout') {
      const saved = await store.read(key);
      if (saved !== null && (!saved?.revision || saved.value?.key !== key)) invalid();
      if (saved) await swap(saved.revision, null);
      const token = saved?.value.refresh;
      return success({ active: false, remoteRevoked: opaque(token) && await revoke(host, slot, token) });
    }
    if (verb === 'auth login') {
      const saved = await current(host, slot, key, true);
      if (saved && usable(saved.value)) throw denied;
      const listener = await host.reserve(slot.registered);
      if (!listener || typeof listener.close !== 'function') invalid();
      let credential;
      try { credential = { ...await discoverOrLogin(host, listener), key }; }
      finally { await listener.close(); }
      let result;
      try {
        if (!opaque(credential.bearer)) invalid();
        result = await query(host, slot, credential, verb);
        if (Date.now() >= credential.until) throw denied;
      } catch (error) {
        if (credential.refresh) await revoke(host, slot, credential.refresh);
        throw error;
      }
      if (!await keep(host, slot, key, saved?.revision ?? null, credential)) invalid();
      return success(result);
    }
    for (let again = false; ; again = true) {
      const saved = await current(host, slot, key, false);
      if (saved && !usable(saved.value)) await swap(saved.revision, null);
      if (!saved || !usable(saved.value)) {
        if (verb === 'auth status') return success({ active: false });
        throw denied;
      }
      const credential = saved.value;
      // Another process may renew this sign-in while the command runs. A sign-out still ends it.
      const renewed = async () => {
        const now = await store.read(key);
        return now?.revision === saved.revision ? false :
          credential.refresh && now?.value?.key === key && (now.value.refresh || now.value.claim) ? true : null;
      };
      try {
        if (!opaque(credential.bearer)) invalid();
        const result = await query(host, slot, credential, verb);
        if (Date.now() >= credential.until || await renewed() === null) throw denied;
        return success(result);
      } catch (error) {
        // Every command here only reads, so it can run once more with the renewed token.
        if (error !== denied || again || !await renewed()) throw error;
      }
    }
  } catch (error) {
    return failure(error === cancelled ? 'cancelled' : error === denied ? 'denied' : 'unavailable');
  }
}
