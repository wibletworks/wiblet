import test from 'node:test';
import assert from 'node:assert/strict';
import type {Host} from '../../../../internal/persistence/gateway.ts';
import {agentReply} from '../../src/agent-draft-host.ts';
import {credentialHost} from '../../src/agent-credentials.ts';
import {unifiedDrafts} from '../../src/mcp/unified-drafts.ts';

function fixture(){
  const committed:string[][]=[];
  const state={expired:false,missing:false,fail:false,writes:0};
  const db:Host={async transact(run){
    const pending:string[][]=[];
    const result=await run(async(q,args)=>{
      if(q.includes('hold_agent_proof'))return 't';
      if(q.includes('json_build_array(d.sponsor'))return '["root",null,false]';
      if(q.includes("'pins',r.permissions")){
        assert.deepEqual(args,['site','bot']);
        assert.match(q,/CASE WHEN d.expires_at>clock_timestamp\(\)/);
        assert.match(q,/WHEN d.issuer IS NULL AND NOT coalesce\(r.owner_v1,false\)/);
        if(state.missing)return;
        return JSON.stringify(state.expired?{expiredIndependent:true}:
          {owner:false,sponsor:'root',independent:true,reach:true,pins:null,save:true,read:true,add:true});
      }
      if(q.includes('INSERT INTO delegated_saves')){
        pending.push(args);
        if(state.fail)throw Error('Audit failed');
        return;
      }
      if(q.includes('r.adds THEN'))return 'change';
      if(q.includes('set_config'))return '5s';
      if(q.includes('SELECT save_fields(')){
        state.writes++;
        state.expired=true;
        return '2';
      }
      throw Error('Unexpected query');
    });
    committed.push(...pending);
    return result;
  }};
  const host=credentialHost(db,'bot','wiblet_agent_'+'x'.repeat(43));
  const api=unifiedDrafts({} as Parameters<typeof unifiedDrafts>[0],host,'site','bot');
  return {api,state,committed};
}
const edit={draftId:'page',operationId:'change',fields:{title:'PRIVATE'},baseRevision:1};

test('a live proof waiting past expiry records one bounded refusal for each queued write',async()=>{
  const {api,state,committed}=fixture();
  assert.equal((await api.list()).length,7);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const saving=agentReply(true,async()=>{await gate;return api.raw('saveFields',edit);});
  state.expired=true;
  release();
  assert.deepEqual(await saving,{status:200,body:{status:'denied'}});
  assert.deepEqual(await api.list(),[]);
  assert.deepEqual(await api.raw('readEntry',{draftId:'page'}),{status:'denied'});
  assert.deepEqual(await api.raw('create',{title:'PRIVATE',operationId:'make'}),{status:'denied'});
  assert.deepEqual(await api.raw('setField',{draftId:'a'.repeat(201),operationId:'bad\0',value:'PRIVATE'}),{status:'denied'});
  assert.deepEqual(committed,[
    ['bot','site','["page","change"]','denied'],
    ['bot','site','[null,"make"]','denied'],
    ['bot','site','[null,null]','denied'],
  ]);
  assert.equal(state.writes,0);
});

test('missing scope never fabricates an audit and an audit failure never confirms denial',async()=>{
  const {api,state,committed}=fixture();
  state.missing=true;
  assert.deepEqual(await api.raw('saveFields',edit),{status:'denied'});
  state.missing=false;
  state.expired=state.fail=true;
  await assert.rejects(agentReply(true,()=>api.raw('saveFields',edit)),/Audit failed/);
  assert.deepEqual(committed,[]);
  assert.equal(state.writes,0);
});

test('expiry during post-save advice cannot add a contradictory denial',async()=>{
  const {api,state,committed}=fixture();
  assert.deepEqual(await api.raw('saveFields',edit),{status:'saved',revision:2});
  assert.equal(state.writes,1);
  assert.deepEqual(committed,[]);
});
