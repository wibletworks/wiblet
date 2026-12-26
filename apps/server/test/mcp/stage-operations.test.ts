import test from 'node:test';
import assert from 'node:assert/strict';
import {composeOperations,type AuthenticatedPrincipal} from '../../src/mcp/dispatch.ts';
import {testStagePaths} from '../../src/mcp/stage-paths.ts';
import {stageOperations,installedTestStage,bridgeService,releaseService,type StageLease,type StageHost} from '../../src/mcp/stage-operations.ts';

const p:AuthenticatedPrincipal={installation:'install',workspace:'main',agent:'agent',sponsor:'root',
  site:'site',grant:'g',client:'c',stage:'test'};
const dest={destinationId:'test'};
const intent={...dest,candidateId:'c-1',digest:'hash',expectedGeneration:3,policyVersion:'p1',operationId:'o1'};
function fixture(){
  const events:unknown[]=[];
  const state={active:true,operator:true,owner:true,withdraw:false,wrong:false,expires:5,now:1,denied:false};
  const gateway=new Proxy({}, {get:(_t,name:string)=>async(...args:unknown[])=>{
    events.push([name,...args]);
    if(state.withdraw)state.owner=false;
    if(state.denied)return {status:'denied'};
    if(name==='destinations')return [{id:state.wrong?'production':'test',may:['prepare']}];
    if(name==='compare')return {destination:{id:'test'}};
    if(name==='candidate')return {status:'ok',candidate:{destination:{id:state.wrong?'production':'test'},id:args[0]}};
    if(name==='page'||name==='servedPage')return '<h1>Page</h1>';
    if(name==='activate'&&args[0] && (args[0] as typeof intent).digest!=='hash')return {status:'changed'};
    if(name==='restore'||name==='freeze')return {status:'frozen',candidateId:'c-1'};
    return {status:'applied'};
  }}) as NonNullable<StageLease['gateway']>;
  const bridge={async status(){events.push('standing');return {stage:'test',is:'ready',why:'private',policy:2} as const;},
    async recover(){events.push('goOnFrom');return {stage:'test',is:'older',why:'private',policy:2} as const;}};
  const hold:StageHost['hold']=async(principal,d,_target,run)=>{
    const scope={...principal,destination:'test',resource:'test',restrictions:'e'.repeat(64),source:{kind:'core' as const,revision:d.revision}};
    return run({scope,grant:p.grant,client:p.client,transaction:{principal:p,destination:'test',gateway,bridge},
      saved:inventory.review(scope,'granular',[d],state.expires),now:()=>state.now,
      allowed:async()=>state.active && (!d.id.includes('.bridge.')||state.operator)});
  };
  const {inventory,modules}=installedTestStage({transact:fn=>fn(async()=>undefined)},
    {bridge:true,holdFor:()=>({hold})},async()=>state.owner);
  const bind=composeOperations(modules,[]);
  const api=bind(p);
  const call=(name:string,input:unknown=dest)=>api.call('core_test_'+name+'_v1',input);
  return {api,call,bind,events,state,hold};
}

test('discovery has no effects, binds exact Test paths and labels pairing as an effect',async()=>{
  const {api,events,state,bind,hold}=fixture();
  const tools=await api.list();
  assert.equal(tools.length,13);
  assert.deepEqual(tools.map(t=>t.name),Object.keys(testStagePaths));
  assert.equal(new Set(Object.values(testStagePaths)).size,13);
  assert.equal(tools.find(t=>t.name.endsWith('bridge_health_v1'))?.annotations.readOnlyHint,false);
  assert.deepEqual(events,[]);
  state.operator=false;
  assert.equal((await api.list()).length,11);
  assert.deepEqual(await bind({...p,stage:'production'}).list(),[]);
  assert.deepEqual(await bind({...p,agent:'another'}).list(),[]);
  assert.deepEqual(await bind({...p,grant:'rotated'}).list(),[]);
  const prod=stageOperations('production',{hold});
  assert.ok(prod.modules.every(m=>m.descriptor.name.startsWith('core_production_')));
  assert.deepEqual(await composeOperations(prod.modules,[])(p).list(),[]);
});

test('same release HTTP selectors receive exact arguments and inert page bytes',async()=>{
  const {call,events}=fixture();
  await call('release_destinations');
  await call('release_compare', {...dest,recordId:'r'});
  await call('release_history');await call('release_waiting');
  await call('release_candidate',{...dest,candidateId:'c-1'});
  assert.deepEqual(await call('release_page',{...dest,candidateId:'c-1',side:'after',path:'/walks'}),
    {status:'ok',output:{html:'<h1>Page</h1>'}});
  await call('release_served_page',{...dest,path:'/'});
  assert.deepEqual(events,[['destinations'],['compare',{...dest,recordId:'r'}],['releases','test'],['waiting','test'],
    ['candidate','c-1'],['page','c-1','after','/walks'],['servedPage','/','test']]);
});

test('freeze, approval, activation and rollback preparation stay separate and keep their exact pins',async()=>{
  const {call,state,events}=fixture();
  const request={...dest,operationId:'prep',changes:[{fieldId:'f',recordId:'r',value:'v'}],note:'',expectedGeneration:3};
  const restore={...dest,operationId:'back',releaseId:'T-1',expectedGeneration:4,part:'all',removes:[],note:''};
  await call('release_freeze',request);
  state.denied=true;
  assert.deepEqual(await call('release_approve',intent),{status:'ok',output:{status:'denied'}});
  state.denied=false;
  const activate={...intent,operationId:'switch'};
  await call('release_approve',intent);
  await call('release_activate',activate);
  const stale={...activate,digest:'stale'};
  assert.deepEqual(await call('release_activate',stale),{status:'ok',output:{status:'changed'}});
  assert.deepEqual(await call('release_restore',restore),{status:'ok',output:{status:'frozen',candidateId:'c-1'}});
  assert.deepEqual(events,[['freeze',request],['approve',intent],['approve',intent],['activate',activate],['activate',stale],['restore',restore]]);
});

test('rejects ambient identity, cross-stage selectors, optional second approval and malformed field changes',async()=>{
  const {call,events}=fixture();
  for(const value of [{...intent,actor:'root'},{...intent,also:intent},{...intent,destinationId:'production'},
    {...intent,expectedGeneration:-1},{...intent,policyVersion:undefined},{}])
    assert.equal((await call('release_approve',value)).status,'invalid');
  for(const path of ['https://example.invalid','//other','/x?ticket=y','/\\host'])
    assert.equal((await call('release_served_page',{...dest,path})).status,'invalid');
  await call('release_freeze',{...dest,operationId:'bad',expectedGeneration:1,note:'',
    changes:[{recordId:'r',fieldId:'f',value:1,actor:'root'}]});
  assert.deepEqual(events,[]);
});

test('Bridge recovery reports previous state, never credentials or success inferred from that state',async()=>{
  const {call,state,events}=fixture();
  assert.equal((await call('bridge_health',{...dest,socket:'elsewhere'})).status,'invalid');
  assert.deepEqual(await call('bridge_recover'),{status:'ok',output:{stage:'test',policy:2,state:'older',observation:'before'}});
  assert.deepEqual(await call('bridge_health'),{status:'ok',output:{stage:'test',policy:2,state:'ready',observation:'current'}});
  state.operator=false;
  assert.equal((await call('bridge_recover')).status,'denied');
  assert.deepEqual(events,['goOnFrom','standing']);
});

test('withdrawal, expired pins, hidden tools and cross-stage data fail closed',async()=>{
  const {api,call,state,events}=fixture();
  state.active=false;
  assert.deepEqual(await api.list(),[]);
  assert.equal((await call('release_activate',intent)).status,'denied');
  state.active=true;state.now=5;
  assert.equal((await call('release_activate',intent)).status,'denied');
  assert.deepEqual(events,[]);
  state.now=1;state.wrong=true;
  assert.deepEqual(await call('release_destinations'),{status:'unavailable'});
  assert.deepEqual(await call('release_candidate',{...dest,candidateId:'c-1'}),{status:'unavailable'});
  state.wrong=false;state.withdraw=true;
  assert.deepEqual(await call('release_candidate',{...dest,candidateId:'c-1'}),{status:'denied'});
  assert.deepEqual(await api.list(),[]);
});

test('service factories refuse unbound destinations, installation mismatch and shared sockets before any I/O',async()=>{
  const db={transact:async()=>{throw Error('unexpected access');}};
  await assert.rejects(releaseService(db,p,'helper',{destination:'production'} as Parameters<typeof releaseService>[3]),/Stage mismatch/);
  const pool={} as Parameters<typeof bridgeService>[0];
  await assert.rejects(bridgeService(pool,{installation:'other',folder:'',sockets:{test:'a'}},p),/Bridge unavailable/);
  await assert.rejects(bridgeService(pool,{installation:p.installation,folder:'',sockets:{test:'a',production:'a'}},p),/Bridge unavailable/);
});
