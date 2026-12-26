import test from 'node:test';
import assert from 'node:assert/strict';
import {accessRequest,projectAccess,issuedWindow,withIssuedRead} from '../../src/mcp/access-instance.ts';
import type {Value} from '../../../../internal/persistence/gateway.ts';
import type {AuthenticatedPrincipal as Principal} from '../../src/mcp/dispatch.ts';

const origin='https://management.example';
const p:Principal={installation:'installation',workspace:'main',site:'site',stage:'test',
  agent:'agent',sponsor:'owner',client:'registered',grant:'grant'};
const claims={iss:origin+'/api/auth',aud:origin+'/mcp',scope:'mcp offline_access',active:true,
  sub:p.sponsor,client_id:p.client,grant:p.grant,token_type:'Bearer',sid:'one'};

async function fixture(id='a',changes:Record<string,unknown>={}){
  const stop=new AbortController(),request=accessRequest(stop.signal);
  const exp=Math.floor(Date.now()/1000)+60;
  await request.verify(()=>projectAccess(origin,{...claims,exp,...changes},async()=>id));
  const live=new Set(['a','b']);
  const state={owner:true,checks:0,reads:0};
  const v:Value=async(sql,args)=>{
    assert.match(sql,/identity.hold_test_access/);
    state.checks++;
    return live.has(args[0]!)&&args.slice(1).join('|')===
      [p.sponsor,p.client,p.grant,origin+'/mcp','one',exp].join('|')?'t':'f';
  };
  const current=async()=>{if(!state.owner)throw Error('Ended');};
  const run=<T>(use:()=>Promise<T>)=>request.run(()=>issuedWindow(v,p,current,use));
  const browse=(pause=async()=>{})=>run(async()=>{
    await withIssuedRead(v,p,'discover',async()=>true);
    return withIssuedRead(v,p,'read',async()=>{state.reads++;await pause();return 'private';});
  });
  return {live,state,stop,v,request,run,browse};
}

test('only the selected row qualifies, including after a sibling renews',async()=>{
  const a=await fixture();
  a.live.delete('a');
  await assert.rejects(a.browse());
  assert.equal(a.state.reads,0);
  const b=await fixture('b');
  assert.equal(await b.browse(),'private');
  assert.equal(b.state.checks,5);
  await assert.rejects(b.request.verify(async()=>{}));
});

test('unscoped, expired, wrong audience, issuer, subject, client, session and reference fail closed',async()=>{
  for(const change of [{scope:'offline_access'},{exp:0},{aud:origin},{iss:origin},{sub:'other'},
    {client_id:'other'},{sid:'two'},{grant:'other'},{active:false}]){
    const f=await fixture('a',change);
    await assert.rejects(f.browse());
    assert.equal(f.state.reads,0);
  }
});

test('no privilege across transactions, sites, stages, agent identities or callbacks',async()=>{
  const f=await fixture();
  const read=async()=>{throw new Error('unexpected read');};
  for(const change of [{stage:'production' as const},{agent:'other'},{installation:'x'},{site:'x'},{workspace:'x'}])
    await assert.rejects(f.run(()=>withIssuedRead(f.v,{...p,...change},'discover',read)),/Access unavailable/);
  await assert.rejects(f.run(()=>withIssuedRead(async()=>'t',p,'discover',read)),/Access unavailable/);
  await assert.rejects(f.run(()=>f.request.run(()=>withIssuedRead(f.v,p,'discover',read))),/Access unavailable/);
  await assert.rejects(withIssuedRead(f.v,p,'discover',read),/Access unavailable/);
  await assert.rejects(f.run(()=>withIssuedRead(f.v,p,'read',read)),/Access unavailable/);
  await assert.rejects(f.run(async()=>{
    await withIssuedRead(f.v,p,'discover',async()=>true);
    await withIssuedRead(f.v,p,'read',async()=>true);
    return withIssuedRead(f.v,p,'read',read);
  }),/Access unavailable/);
});

test('no result on loss during read or just before returning to the outer host',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000});
  for(const reason of ['revoked','creator','aborted','expired']){
    const f=await fixture();
    await assert.rejects(f.browse(async()=>{
      await Promise.resolve();
      if(reason==='revoked')f.live.delete('a');
      if(reason==='creator')f.state.owner=false;
      if(reason==='aborted')f.stop.abort();
      if(reason==='expired')t.mock.timers.tick(60000);
    }));
    assert.equal(f.state.reads,1);
  }
  const f=await fixture();
  await assert.rejects(f.run(async()=>{
    const result=await withIssuedRead(f.v,p,'discover',async()=>true);
    f.live.delete('a');
    return result;
  }));
});
