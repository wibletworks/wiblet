import {localRegistration,operatorRequest} from '../../src/test-owner-https.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { clientDocuments,remoteManagement } from '../../src/mcp/oauth.ts';
import { testDesktop } from '../../src/mcp/test-desktop.ts';
import { privateFetch,returned,connectDesktop,draftAccess } from '../../src/mcp/test-desktop-client.ts';

const origin='https://127.0.0.1:47813',plan=testDesktop(origin,'registered');
const callback='http://127.0.0.1:51234/callback';

test('operator config pins a public native client to private HTTPS',()=>{
  assert.deepEqual(plan.issuer,{origin,clientId:'registered',callback:'http://127.0.0.1/callback'});
  assert.equal(plan.resource,origin+'/mcp');
  for(const host of ['http://127.0.0.1:47813','https://localhost:47813',origin+'/',origin+'?client',origin+'/mcp','https://127.0.0.1:1000'])
    assert.throws(()=>testDesktop(host,'registered'));
  assert.throws(()=>testDesktop(origin,''));
});
test('authorization callback binds path, state and issuer exactly once',()=>{
  const read=(s:string)=>returned(s,callback,'state',plan.authorizationServer);
  const ok='/callback?code=synthetic&state=state&iss='+encodeURIComponent(plan.authorizationServer);
  assert.equal(read(ok).get('code'),'synthetic');
  for(const invalid of [ok+'&state=state',ok+'#fragment',ok.replace('state=state','state=other'),ok.replace('47813','47814'),
    ok.replace('code=synthetic','error=access_denied'),ok.replace('/callback','/different')])assert.throws(()=>read(invalid));
});
test('no client registration, redirect, cookie or cross-origin requests',async()=>{
  let calls=0;
  const send=privateFetch(plan,async()=>{calls++;return Response.redirect('https://outside.example/');});
  for(const url of ['https://outside.example/mcp',origin+'/api/auth/oauth2/register',plan.resource+'?foo',origin+'/mcp/consent'])
    await assert.rejects(send(url));
  await assert.rejects(send(plan.resource,{headers:{cookie:'forbidden'}}));
  assert.equal(calls,0);
  await assert.rejects(send(plan.resource));
  assert.equal(calls,1);
});

test('real SDK and in-memory OAuth server with scripted admission, consent, tool visibility and owner loss',async()=>{
  const db: Record<string, Record<string, unknown>[]> = Object.fromEntries(['user','account','session','verification','oauthClient','oauthResource',
    'oauthClientResource','oauthAccessToken','oauthRefreshToken','oauthConsent','oauthClientAssertion'].map(k => [k, []]));
  const base = { database: memoryAdapter(db), baseURL: origin, basePath: '/api/auth', secret: crypto.randomUUID(),
    emailAndPassword: { enabled: true }, telemetry: { enabled: false }, logger: { disabled: true }, onAPIError: { throw: true } };
  const identity = betterAuth(base);
  const body = { email: 'owner@example.org', name: 'Owner', password: crypto.randomUUID() };
  const person = await identity.api.signUpEmail({ body });
  const registered=plan.issuer.callback,resource=new URL(plan.resource);
  let owner=true;
    db.oauthClient!.push({ id: 'row', clientId: 'registered', name: 'Existing', scopes: ['mcp', 'offline_access'],
      redirectUris: [registered], tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'], requirePKCE: true, disabled: false, createdAt: new Date(), updatedAt: new Date() });
    db.oauthClientResource!.push({ id: 'link', clientId: 'registered', resourceId: resource.href, createdAt: new Date() });
  const route = remoteManagement(base, origin, [registered], {
    async resolve({ creatorId, grantId, clientId }) {
      return owner && creatorId === person.user.id && grantId === 'narrow' && clientId === 'registered' ? grantId : null;
    },
    async list() { return [{ name:'core_site_read_v1', inputSchema: { type: 'object' } }]; },
    async call(grant) { return { content: [{ type: 'text', text: grant }] }; },
  }, clientDocuments([]), undefined, async headers => {
    // Scripted admission for protocol tests only.
    const found = await identity.api.getSession({ headers });
    return found && { actor: found.user.id, id: found.session.id };
  });
  // Exercise the exact operator request boundary without opening a listener.
  const clientPlan=localRegistration(plan.issuer);
  assert.equal(clientPlan.resource,plan.resource);
  const send=async(r:Request)=>{
    const url=new URL(r.url),bytes=Buffer.from(await r.arrayBuffer());
    assert.equal(url.origin,clientPlan.origin);
    const headers=new Headers(r.headers);
    headers.set('host',url.host);
    if(bytes.length)headers.set('content-length',String(bytes.length));
    const request=operatorRequest(clientPlan.origin,r.method,url.pathname+url.search,
      [...headers.entries()].flat(),bytes,r.signal);
    return await route(request)??new Response(null,{status:404});
  };
  const client=await connectDesktop(plan,callback,send,async redirect=>{
    const login=await identity.handler(new Request(origin+'/api/auth/sign-in/email',{method:'POST',
      headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:body.email,password:body.password})}));
    const cookie=login.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(cookie);
    const response=await send(new Request(redirect,{headers:{cookie}}));
    const consent=new URL(response.headers.get('location')!,origin);
    assert.equal(consent.pathname,'/mcp/consent');
    const decision=await send(new Request(origin+'/api/auth/oauth2/consent',{method:'POST',
      headers:{cookie,origin,'content-type':'application/json'},
      body:JSON.stringify({oauth_query:consent.search.slice(1),grantId:'narrow',accept:true})}));
    const result=await decision.json() as {url:string};
    return new URL(result.url).searchParams;
  });
  try{
    const api=draftAccess(client);
    assert.deepEqual((await api.visible()).map(t=>t.name),['core_site_read_v1']);
    assert.ok(!(await api.call('core_site_read_v1',{})).isError);
    await assert.rejects(api.call('core_entry_create_v1',{}));
    await assert.rejects(api.call('core_agents_list_v1',{}));
    owner=false;
    await assert.rejects(api.call('core_site_read_v1',{}));
  }finally{await client.close();}
});
