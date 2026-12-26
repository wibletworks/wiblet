import {issuedWindow,withIssuedRead} from '../../src/mcp/access-instance.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { clientDocuments, remoteManagement, type BrowserPage } from '../../src/mcp/oauth.ts';
import { network, type RemoteTools } from '../../src/mcp/network.ts';

async function fields(response: Response) {
  const data = await response.json();
  assert.ok(data && typeof data === 'object');
  return data as Record<string, string>;
}

const origin = 'https://management.example';
const callback = 'https://client.example/callback';
const resource = origin + '/mcp';
const issuer = origin + '/api/auth';
const server = issuer + '/oauth2/';
const claims = { iss: issuer, aud: resource, sub: 'owner', client_id: 'fixture', token_type: 'Bearer',
  active: true, exp: Math.floor(Date.now()/1000)+120, grant: 'narrow', scope: 'mcp' };
const tools: RemoteTools<string> = {
  async resolve({ grantId }) { return grantId === 'narrow' ? grantId : null; },
  async list() { return [{ name: 'read', inputSchema: { type: 'object' } }]; },
  async call(authority) { return { content: [{ type: 'text', text: authority }] }; },
};
function rpc(token: string, method: string, params: object, version = '2025-11-25') {
  return new Request(resource, { method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream', 'mcp-protocol-version': version, 'mcp-method': method, ...('name' in params ? { 'mcp-name': String(params.name) } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

test('Metadata configuration rejects malformed client identifiers', () => {
  for (const id of ['http://client.example/id', 'https://user@client.example/id', 'https://client.example/id#fragment'])
    assert.throws(() => clientDocuments([id]));
});

test('Only active, correctly bound credentials reach the registry', async () => {
  for (const change of [{ iss: origin }, { aud: origin }, { exp: 0 }, { scope: 'other', exp: 0 }, { scope: 'other', grant: 'ended' }, { active: false },
    { grant: 'other' }, { cnf: {} }, { client_id: '' }]) {
    const response = await network(origin, async () => ({ ...claims, ...change }), tools)(rpc('fake','tools/list', {}));
    assert.equal(response?.status, 401);
    assert.match(response!.headers.get('www-authenticate')!, /invalid_token/);
  }
});

test('A live binding without MCP scope challenges for only the missing scope', async () => {
  for (const scope of [undefined, '', 'offline_access', 'other:mcp']) {
    const response = await network(origin, async () => ({ ...claims, scope }), tools)(rpc('fake', 'tools/list', {}));
    assert.equal(response?.status, 403);
    assert.equal(response!.headers.get('www-authenticate'),
      `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="mcp", error="insufficient_scope"`);
  }
});

test('SDK handles both protocol generations and the same scoped tools', async () => {
  const handle = network(origin, async () => claims, tools);
  const run = async (method: string, params: object, v?: string) => (await handle(rpc('fake', method, params, v)))!.text();
  assert.match(await run('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'fixture', version: '1' } }), /2025-11-25/);
  assert.match(await run('tools/list', {}), /"read"/);
  assert.match(await run('tools/call', { name: 'read' }), /narrow/);
  assert.match(await run('tools/call', { name: 'publish' }), /Denied/);
  assert.equal((await handle(rpc('fake', 'tools/list', {}, '2099-12-31')))?.status, 400);
  const v = '2026-07-28';
  const _meta = { 'io.modelcontextprotocol/protocolVersion': v, 'io.modelcontextprotocol/clientCapabilities': {} };
  assert.match(await run('server/discover', { _meta }, v), /"supportedVersions":\["2026-07-28"/);
  assert.match(await run('tools/list', { _meta }, v), /"read"/);
});

test('Local OAuth provider with signed owner consent, PKCE, rotation and live grant checks', async () => {
  const db = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
    'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
  const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true }, advanced: { defaultCookieAttributes: { sameSite: 'strict' as const } } };
  const identity = betterAuth(base);
  const user = await identity.api.signUpEmail({ body: { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() },
    asResponse: true });
  const cookie = user.headers.get('set-cookie')!.split(';')[0]!;
  const session = await identity.api.getSession({ headers: { cookie } });
  let owner = true;
  const documentId = 'https://client.example/metadata.json';
  let attempted = false;
  const documents = clientDocuments([documentId], () => {
    attempted = true;
    return Response.json({ client_id: documentId + '/different', client_name: 'Mismatch', redirect_uris: [callback] });
  });
  const admitted = { actor: session!.user.id, id: session!.session.id };
  let live: typeof admitted | null = admitted;
  let withdrawDuringResolution = false;
  const pages: BrowserPage[] = [];
  const registered = 'http://localhost:4711/callback?client=test';
  const selected = 'http://localhost:53412/callback?client=test';
  for (const bad of ['http://user@localhost/callback','http://localhost/callback#','http://localhost/*',
    'http://127.1/callback','http://localhost./callback','http://localhost:65536/callback','https://*.example/callback'])
    assert.throws(() => remoteManagement(base, origin, [bad], tools), /Invalid configured redirect/);
  const instances:string[]=[];
  const handle = remoteManagement(base, origin, [callback, registered], { ...tools,
    async list(grant:string) {
      const p={installation:'i',site:'s',workspace:'main',stage:'test' as const,
        agent:'agent',sponsor:admitted.actor,grant,client:client_id!};
      const sql=async (_:string,[id]:string[])=>{
        const row=(db.oauthAccessToken as unknown as {id:string;revoked?:Date}[]).find(r=>r.id===id);
        return row&&!row.revoked?'t':'f';
      };
      let selected='';
      const value=async(q:string,args:string[])=>{selected=args[0]!;return sql(q,args);};
      const result=await issuedWindow(value,p,async()=>{},()=>withIssuedRead(value,p,'discover',()=>tools.list(grant)));
      instances.push(selected);
      return result;
    }, async resolve(binding) {
    if (withdrawDuringResolution) live = null;
    return owner && binding.creatorId === session!.user.id ? tools.resolve(binding) : null;
  } }, documents, async page => {
    pages.push(page);
    return '<main>Fixture</main>';
  }, async () => live);
  const get = async (url: string) => (await handle(new Request(url, { headers: { cookie } })))!;
  const post = async (path: string, body: object, form = false) => (await handle(new Request(server + path, {
    method: 'POST', headers: { origin, cookie, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: form ? new URLSearchParams(body as Record<string,string>) : JSON.stringify(body),
  })))!;
  const missing = await get(resource);
  assert.equal(missing.status, 401);
  assert.match(missing.headers.get('www-authenticate')!, /resource_metadata=.*oauth-protected-resource\/mcp/);
  assert.equal((await handle(new Request(resource, { headers: { origin: 'https://other.example' } })))?.status, 403);
  assert.equal((await fields(await get(origin + '/.well-known/oauth-protected-resource/mcp'))).resource, resource);
  assert.equal((await fields(await get(origin + '/.well-known/oauth-authorization-server/api/auth'))).issuer, issuer);
  assert.equal((await handle(rpc('unknown', 'tools/list', {})))?.status, 401);
  const registration = { redirect_uris: [callback], token_endpoint_auth_method: 'none', client_name: 'Fixture' };
  assert.equal((await post('register', { ...registration, redirect_uris: [callback + '/other'] })).status, 400);
  const { client_id } = await fields(await post('register', registration));
  assert.ok(client_id);
  // RFC 7636 Appendix B test vector.
  const code_verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const query = new URLSearchParams({ client_id, resource, redirect_uri: callback, response_type: 'code',
    scope: 'mcp offline_access', state: 'fixture', code_challenge_method: 'S256',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' });
  assert.equal((await get(server + 'authorize?' + query + '&resource=' + origin)).status, 400);
  assert.equal((await get(server + 'authorize?' + query.toString().replace('S256', 'plain'))).status, 400);
  const mismatch = new URLSearchParams(query);
  mismatch.set('client_id', documentId);
  const rejected = await get(server + 'authorize?' + mismatch);
  assert.ok(attempted);
  assert.ok(!rejected.headers.get('location')?.includes('/mcp/consent'));
  assert.equal(db.oauthClient!.length, 1);
  for (const uri of [selected.replace('localhost','127.0.0.1'), selected.replace('localhost','[::1]'),
    selected.replace('test','other'), selected.replace('callback','other'), selected + '#',
    callback.replace('example/', 'example:53412/')]) {
    const invalid = new URLSearchParams(query);
    invalid.set('redirect_uri', uri);
    assert.equal((await get(server + 'authorize?' + invalid)).status, 400);
  }
  const signedOut = await handle(new Request(server + 'authorize?' + query));
  assert.equal(new URL(signedOut!.headers.get('location')!, origin).pathname, '/mcp/login');
  const login = new URL(signedOut!.headers.get('location')!, origin);
  const signInPage = await handle(new Request(login));
  assert.equal(signInPage?.status, 200);
  assert.deepEqual(pages, [{ page: 'login' }]);
  const resumed = await get(login.href);
  assert.equal(resumed.status, 303);
  const resumeUrl = new URL(resumed.headers.get('location')!);
  assert.equal(resumeUrl.origin + resumeUrl.pathname, server + 'authorize');
  assert.equal(resumeUrl.searchParams.get('state'), 'fixture');
  assert.equal(resumeUrl.searchParams.has('sig'), false);
  const redirect = await get(resumeUrl.href);
  const consent = new URL(redirect.headers.get('location')!, origin);
  assert.equal(consent.pathname, '/mcp/consent');
  assert.equal((await handle(new Request(consent)))?.status, 403);
  assert.equal((await get(consent.href + '&extra=1')).status, 400);
  const page = await get(consent.href);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  assert.deepEqual(pages[1], { page: 'consent', creatorId: session!.user.id, clientId: client_id,
    redirectUri: callback, loopback: false, resource, scopes: ['mcp', 'offline_access'] });
  const approve = { oauth_query: consent.search.slice(1), accept: true, grantId: 'narrow' };
  assert.equal((await post('consent', { ...approve, grantId: 'other' })).status, 403);
  assert.equal((await post('consent', { ...approve, oauth_query: approve.oauth_query.replace('fixture', 'changed') })).status, 400);
  const other = await identity.api.signUpEmail({ body: { email: 'second@example.org', name: 'Other', password: crypto.randomUUID() }, asResponse: true });
  const otherHeaders = { cookie: other.headers.get('set-cookie')!.split(';')[0]!, origin, 'content-type': 'application/json' };
  assert.equal((await handle(new Request(consent, { headers: otherHeaders })))?.status, 403);
  assert.equal((await handle(new Request(server + 'consent', { method: 'POST', headers: otherHeaders,
    body: JSON.stringify(approve) })))?.status, 403);
  assert.equal((await post('consent', { ...approve, oauth_query: login.search.slice(1) })).status, 403);
  assert.equal(pages.length, 2);
  for (live of [null, { ...admitted, id: 'other' }, { ...admitted, actor: 'other' }]) {
    assert.equal((await get(consent.href)).status, 403);
    assert.equal((await post('consent', approve)).status, 403);
  }
  live = admitted;
  const missingAdmission = remoteManagement(base, origin, [callback], tools, documents, async () => 'Unavailable');
  assert.equal((await missingAdmission(new Request(consent, { headers: { cookie } })))?.status, 403);
  withdrawDuringResolution = true;
  assert.equal((await post('consent', approve)).status, 403);
  withdrawDuringResolution = false;
  live = admitted;
  // A configured native callback is still registered to one specific client.
  assert.equal((await post('register', { ...registration, application_type: 'web', redirect_uris: [registered] })).status, 400);
  const native = await fields(await post('register', { ...registration, redirect_uris: [registered] }));
  assert.ok(native.client_id);
  const request = new URLSearchParams(query);
  request.set('redirect_uri', selected);
  const wrongClient = await get(server + 'authorize?' + request);
  assert.ok(!wrongClient.headers.get('location')?.includes('/mcp/consent'));
  request.set('client_id', native.client_id!);
  const location = (await get(server + 'authorize?' + request)).headers.get('location');
  assert.ok(location);
  const choice = new URL(location, origin);
  assert.equal(choice.pathname, '/mcp/consent');
  assert.equal(choice.searchParams.get('redirect_uri'), selected);
  assert.equal((await get(choice.href)).status, 200);
  const shown = pages.at(-1);
  assert.ok(shown?.page === 'consent' && shown.loopback && shown.redirectUri === selected);
  const decision = await fields(await post('consent', { ...approve, oauth_query: choice.search.slice(1) }));
  const returned = new URL(decision.url!);
  assert.equal(returned.port, '53412');
  assert.equal(returned.searchParams.get('iss'), issuer);
  const changed = await post('token', { grant_type: 'authorization_code', client_id: native.client_id,
    resource, code: returned.searchParams.get('code'), code_verifier, redirect_uri: registered }, true);
  assert.equal(changed.status, 400);
  assert.ok(!('access_token' in await fields(changed)));
  const reply = await fields(await post('consent', approve));
  const code = new URL(reply.url!).searchParams.get('code');
  assert.ok(code);
  const exchange = { grant_type: 'authorization_code', client_id, resource, code, code_verifier, redirect_uri: callback };
  assert.equal((await post('token', { ...exchange, resource: origin }, true)).status, 400);
  assert.equal((await post('token', { ...exchange, redirect_uri: callback + '/other' }, true)).status, 400);
  const tokens = await fields(await post('token', exchange, true));
  assert.ok(tokens.refresh_token && tokens.access_token);
  assert.equal(JSON.stringify(db).includes(tokens.refresh_token), false);
  assert.equal(JSON.stringify(db).includes(tokens.access_token), false);
  const list = async (token: string) => {
    const response=await handle(rpc(token,'tools/list',{}));
    await response?.text();
    return response;
  };
  assert.equal((await list(tokens.access_token!))?.status, 200);
  const refresh = (refresh_token: string) => post('token', { grant_type: 'refresh_token', client_id, resource, refresh_token }, true);
  const renewed = await fields(await refresh(tokens.refresh_token));
  assert.ok(renewed.refresh_token && renewed.refresh_token !== tokens.refresh_token);
  await list(renewed.access_token!);
  assert.equal(instances.length,2);
  assert.notEqual(instances[0],instances[1]);
  assert.equal((await post('revoke', { client_id, token: renewed.access_token, token_type_hint: 'access_token' }, true)).status, 200);
  assert.equal((await list(renewed.access_token!))?.status, 401);
  assert.equal(instances.length,2);
  await list(tokens.access_token!);
  assert.equal(instances.length,3);
  assert.equal(instances[0],instances[2]);
  const final = await fields(await refresh(renewed.refresh_token));
  assert.ok(final.access_token && final.refresh_token);
  owner = false;
  assert.equal((await list(final.access_token))?.status, 401);
  assert.equal((await refresh(final.refresh_token)).status, 400);
  assert.equal((await post('token', exchange, true)).ok, false);
});

test('scope challenges follow current discovery, never guessed names or a cached list', async () => {
  let mode = 'open', calls = 0;
  const handle = network(origin, async () => ({ ...claims, scope: 'offline_access' }), {
    ...tools,
    async list(authority) {
      if (mode === 'outage') throw Error('unavailable');
      return mode === 'open' ? tools.list(authority) : [];
    },
    async call() { calls++; throw Error('must not execute'); },
  });
  for (const version of ['2025-11-25', '2026-07-28']) {
    const meta = version === '2026-07-28' ? { _meta: { 'io.modelcontextprotocol/protocolVersion': version,
      'io.modelcontextprotocol/clientCapabilities': {} } } : {};
    async function ask(name?: string) {
      const result = await handle(rpc('fake', name ? 'tools/call' : 'tools/list',
        name ? { ...meta, name, arguments: { unexpected: true } } : meta, version));
      assert.equal(result?.status, 403);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.equal(await result.text(), '');
      return result.headers.get('www-authenticate');
    }
    mode = 'open';
    assert.match((await ask('read'))!, /insufficient_scope/);
    assert.equal(await ask('publish'), null);
    assert.equal(await ask('missing'), null);
    for (mode of ['withdrawn', 'outage']) {
      assert.equal(await ask('read'), null);
      assert.equal(await ask(), null);
    }
  }
  assert.equal(calls, 0);
});

test('HTTP SDK dispatch to held owner receipts under both revisions ends with the parent', async () => {
  const { installedCredentialTools } = await import('../../src/mcp/installed-credentials.ts');
  let active = true;
  const target = { installation: 'install', workspace: 'work', site: 'site', stage: 'test' as const };
  const registry = installedCredentialTools({
    transact: run => run(async (sql,args) => {
      if (sql.includes('held_owner_chain')) {
        assert.deepEqual(args,['site','owner','parent']);
        return active ? JSON.stringify({ owner: '11', credentials: '12', at: 1,
          links: [{ agent: 'parent', issuer: null, expires: 'never' }] }) : undefined;
      }
      assert.ok(sql.includes('credential_status'));
      assert.deepEqual(args,['site','owner','parent','receipt']);
      return JSON.stringify({ action: 'issue', id: 'child', private: 'never disclose' });
    }),
  },target,{
    async hold(_value,reference) {
      assert.deepEqual(reference,{ ...target, creatorId: 'owner', grantId: 'narrow', clientId: 'fixture' });
      return { reference, agent: 'parent', restrictions: 'a'.repeat(64),
        allows: async d => d.name === 'core_agents_status_v1',
        custody: { current: async () => false, stage: async () => assert.fail() } };
    },
  });
  const handle = network(origin,async () => claims,registry);
  for (const version of ['2025-11-25','2026-07-28']) {
    const _meta = version === '2025-11-25' ? undefined : { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} };
    const list = await (await handle(rpc('fixture','tools/list',{ _meta },version)))!.text();
    assert.match(list,/core_agents_status_v1/);
    assert.doesNotMatch(list,/core_agents_issue_v1/);
    const result = await (await handle(rpc('fixture','tools/call',{
      _meta, name: 'core_agents_status_v1', arguments: { operationId: 'receipt' },
    },version)))!.text();
    assert.match(result,/child/);
    assert.doesNotMatch(result,/never disclose/);
  }
  active = false;
  assert.equal((await handle(rpc('fixture','tools/list',{})))?.status,401);
});

for (const reason of ['ended', 'expired', 'replay', 'owner withdrawn', 'credential epoch', 'ended during rotation'] as const) {
  test('same client, independent owner grants: ' + reason, async () => {
    const db: Record<string, Record<string, unknown>[]> = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
      'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
    const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
      emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true } };
    const identity = betterAuth(base);
    const user = await identity.api.signUpEmail({ body: { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() },
      asResponse: true });
    const cookie = user.headers.get('set-cookie')!.split(';')[0]!;
    const session = await identity.api.getSession({ headers: { cookie } });
    assert.ok(session);
    const client_id = 'desktop';
    db.oauthClient!.push({ id: 'row', clientId: client_id, name: 'Desktop', scopes: ['mcp', 'offline_access'],
      redirectUris: [callback], tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'], requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
    db.oauthClientResource!.push({ id: 'link', clientId: client_id, resourceId: resource, createdAt: new Date() });
    // Scripted authority and admission only. All OAuth storage, consent, rotation and replay handling are real.
    let owner = true, ended = false, expires = Date.now() + 3600000, writes = 0;
    const issuedEpoch = 1;
    let currentEpoch = issuedEpoch, endAfterRead = false;
    const route = remoteManagement<string>(base, origin, [callback], {
      async resolve({ creatorId, grantId, clientId }) {
        if (!owner || currentEpoch !== issuedEpoch || creatorId !== session.user.id || clientId !== client_id) return null;
        if (endAfterRead && grantId === 'hour') {
          endAfterRead = false;
          ended = true;
          return grantId;
        }
        return grantId === 'permanent' || (grantId === 'hour' && !ended && expires > Date.now()) ? grantId : null;
      },
      async list() { return ['read','save'].map(name => ({ name, inputSchema: { type: 'object' as const } })); },
      async call(grant, name) {
        if (name === 'save') writes++;
        return { content: [{ type: 'text', text: grant }] };
      },
    }, undefined, undefined, async () => ({ actor: session.user.id, id: session.session.id }));
    const post = async (path: string, body: Record<string,string|boolean>) => (await route(new Request(server + path, {
      method: 'POST', headers: path === 'token' ? { 'content-type': 'application/x-www-form-urlencoded' } :
        { origin, cookie, 'content-type': 'application/json' },
      body: path === 'token' ? new URLSearchParams(body as Record<string,string>) : JSON.stringify(body),
    })))!;
    async function connect(grantId: string) {
      const params = new URLSearchParams({ client_id, resource, redirect_uri: callback, response_type: 'code',
        scope: 'mcp offline_access', state: crypto.randomUUID(), code_challenge_method: 'S256',
        code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM' });
      const redirect = await route(new Request(server + 'authorize?' + params, { headers: { cookie } }));
      const consent = new URL(redirect!.headers.get('location')!, origin);
      assert.equal(consent.pathname, '/mcp/consent');
      const reply = await fields(await post('consent', { accept: true, grantId, oauth_query: consent.search.slice(1) }));
      const code = new URL(reply.url!).searchParams.get('code');
      assert.ok(code);
      const pair = await fields(await post('token', { grant_type: 'authorization_code', client_id, resource, code,
        redirect_uri: callback, code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' }));
      assert.ok(pair.access_token && pair.refresh_token);
      return { access: pair.access_token, refresh: pair.refresh_token };
    }
    const renew = (refresh_token: string) => post('token', { grant_type: 'refresh_token', client_id, resource, refresh_token });
    const call = async (access: string, name: string) => (await route(rpc(access, 'tools/call', { name })))!;
    const deny = async (token: string) => {
      const response = await renew(token);
      assert.equal(response.status, 400);
      const body = await fields(response);
      assert.equal(body.error, 'invalid_grant');
      assert.ok(!('access_token' in body || 'refresh_token' in body));
    };
    const first = await connect('hour'), second = await connect('permanent');
    assert.match(await (await call(first.access, 'read')).text(), /hour/);
    assert.match(await (await call(second.access, 'read')).text(), /permanent/);
    if (reason === 'replay') {
      const rotated = await fields(await renew(first.refresh));
      assert.ok(rotated.access_token && rotated.refresh_token);
      await deny(first.refresh);
      assert.equal((await call(rotated.access_token, 'save')).status, 401);
      await deny(rotated.refresh_token);
      assert.equal((await call(second.access, 'save')).status, 401);
      await deny(second.refresh);
      return;
    }
    if (reason === 'ended during rotation') {
      endAfterRead = true;
      await deny(first.refresh);
      assert.equal((await call(first.access, 'save')).status, 401);
      return;
    }
    if (reason === 'credential epoch') currentEpoch++;
    if (reason === 'owner withdrawn') owner = false;
    if (reason === 'ended') ended = true;
    if (reason === 'expired') expires = Date.now() - 1;
    assert.equal((await call(first.access, 'save')).status, 401);
    if (!owner || currentEpoch !== issuedEpoch) {
      await deny(first.refresh);
      await deny(second.refresh);
      assert.equal((await call(second.access, 'save')).status, 401);
      return;
    }
    assert.match(await (await call(second.access, 'save')).text(), /permanent/);
    const stored = db.oauthRefreshToken!.length;
    await deny(first.refresh);
    assert.equal((await call(second.access, 'read')).status, 200);
    await deny(first.refresh);
    assert.equal((await call(second.access, 'read')).status, 200, 'sibling still authorized after two refused refreshes');
    assert.equal(db.oauthRefreshToken!.length, stored, 'no rotation on a dead grant');
    assert.ok(db.oauthRefreshToken!.every(row => !row.revoked));
    const renewed = await fields(await renew(second.refresh));
    assert.ok(renewed.access_token && renewed.refresh_token && renewed.refresh_token !== second.refresh);
    assert.match(await (await call(renewed.access_token, 'save')).text(), /permanent/);
    assert.equal(writes, 2);
  });
}
