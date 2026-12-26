import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { getAuthTables } from 'better-auth/db';
import type { Value, Host } from '../../../../internal/persistence/gateway.ts';
import { consumeAuthenticator, enrolment } from '../../src/authenticator.ts';
import { strictOptions } from '../../src/strict-identity.ts';
import { ownerTools, type OwnerRuntime } from '../../src/mcp/owner-host.ts';
import { registration, type Deployment } from '../../src/mcp/registered-client.ts';
import { prepareRegistration } from '../../src/mcp/prepare-registration.ts';

const target: Deployment = { installation:'installation',workspace:'workspace',site:'site',stage:'test' };
const input = { origin:'https://management.test',callback:'http://localhost/callback',clientId:'desktop' };
const binding = { creatorId:'creator',grantId:'generation',clientId:'desktop' };
const session = { actor:'creator',name:'Owner',id:'session' };

test('registration keeps exact native host, rejects aliases, credentials, fragments and insecure origins',()=>{
  for (const host of ['localhost','127.0.0.1','[::1]']) {
    const callback='http://'+host+'/callback';
    assert.equal(registration({...input,callback}).callback,callback);
  }
  for (const callback of ['http://localhost.test/','http://127.1/','https://name@host.test/','https://a.test/#','https://a.test/*'])
    assert.throws(()=>registration({...input,callback}));
  assert.throws(()=>registration({...input,origin:'http://management.test'}));
});

test('only explicit setup may provision and session proof cannot come from user fields',async()=>{
  const pool=new Pool({host:'unused.invalid'});
  try {
    const secret=randomBytes(32).toString('hex');
    const fields=getAuthTables(strictOptions(pool,input.origin,secret)).session!.fields;
    assert.equal(fields.wiblet_mfa!.input,false);
    const setup=prepareRegistration({writer:pool,identity:pool},target,input,secret);
    assert.equal(await setup.approve(new Headers({origin:'https://other.test'})),false);
    assert.equal(pool.totalCount,0);
  } finally { await pool.end(); }
});

test('enrolment binds the sealed seed to its actor and a time step has one winner',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000010000});
  const key=randomBytes(32).toString('hex'), bytes=randomBytes(20);
  const seed=base32.encode(bytes);
  assert.equal(await enrolment(seed,'invalid'),null);
  const store=await enrolment(seed,await createOTP(bytes).totp());
  assert.ok(store);
  let sealed='', spent=false;
  const db={ async query(sql:string,args:string[]) {
    if (sql.startsWith('INSERT')) sealed=args[1]!;
    if (sql.startsWith('SELECT')) return { rows:[{ wiblet_totp:true,sealed }] };
    if (sql.startsWith('UPDATE wiblet_authenticator')) {
      assert.match(sql,/spent < \$3.*clock_timestamp/);
      if (spent) return {rowCount:0};
      spent=true;
    }
    return {rowCount:1};
  } } as unknown as Parameters<typeof store>[0];
  await store(db,key,'creator');
  assert.ok(sealed && !sealed.includes(seed));
  t.mock.timers.tick(30000);
  const code=await createOTP(bytes).totp();
  assert.equal(await consumeAuthenticator(db,key,'other',code),false);
  const results=await Promise.all([1,2].map(()=>consumeAuthenticator(db,key,'creator',code)));
  assert.equal(results.filter(Boolean).length,1);
});

function fixture() {
  const state={ active:true, owner:true, session:true, approved:true, full:true, calls:0 };
  const value:Value=async(sql,args)=>{
    if (sql.includes('hold_strict_session')) return state.session && args[0]==='session'?'t':'f';
    if (sql.includes('hold_test_client')) return state.approved && args[4]==='creator'?'t':'f';
    if (sql.includes('hold_test_registration')) return state.active?'t':'f';
    if (sql.includes('SELECT owner_v1')) return state.full?'t':'f';
    if (sql.includes('held_owner_chain')) return state.owner?JSON.stringify({at:1,owner:'1',credentials:'2',
      links:[{agent:'agent',issuer:null,expires:'never'}]}):undefined;
    if (sql.includes('hold_delegation')) return undefined;
    if (sql.includes('test_client_term')) return state.owner?'12345':undefined;
    throw Error('Unexpected authority query');
  };
  const host:Host={transact:fn=>fn(value)};
  const runtime:OwnerRuntime={
    candidates:async()=>['generation','retired','generation'],
    read:async(_,__,b)=>b.grantId==='generation'?{actor:'agent',label:'Selected'}:null,
    list:async()=>[{name:'read',inputSchema:{type:'object'}}],
    call:async()=>{state.calls++;return {content:[]};},
    render:async()=>{throw Error('Unexpected renderer');},
  };
  return {state,...ownerTools(host,target,input,runtime)};
}

test('selection needs the exact session, creator, client, current generation and preset',async()=>{
  const {choices,tools,state}=fixture();
  assert.deepEqual(await choices(session,'desktop'),[{id:'generation',label:'Selected',preset:'Full Owner',expires:'never'}]);
  assert.deepEqual(await choices({...session,id:'switched'},'desktop'),[]);
  assert.deepEqual(await choices({...session,actor:'other'},'desktop'),[]);
  assert.equal(await tools.resolve({...binding,clientId:'other'}),null);
  assert.equal(await tools.resolve({...binding,grantId:'retired'}),null);
  state.full=false;
  assert.deepEqual(await choices(session,'desktop'),[{id:'generation',label:'Selected',preset:'Scoped',expires:12345}]);
  state.owner=false;
  assert.equal(await tools.resolve(binding),null);
});

test('offline use survives logout but never withdrawal, account loss or demotion between list and call',async()=>{
  for (const key of ['approved','active','owner'] as const) {
    const {state,tools,choices}=fixture();
    state.session=false;
    assert.deepEqual(await choices(session,'desktop'),[]);
    const held=await tools.resolve(binding);
    assert.ok(held);
    assert.equal((await tools.list(held)).length,1);
    await tools.call(held,'read',{});
    state[key]=false;
    assert.equal(await tools.resolve(binding),null);
    assert.deepEqual(await tools.list(held),[]);
    await assert.rejects(tools.call(held,'read',{}));
    assert.equal(state.calls,1);
  }
});
