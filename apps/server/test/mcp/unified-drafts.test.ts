import {ownerTools} from '../../src/mcp/owner-host.ts';
import {issuedRuntime} from '../../src/mcp/installed-https.ts';
import {registeredIssuer} from '../../src/mcp/generation.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {network} from '../../src/mcp/network.ts';
import {unifiedDrafts} from '../../src/mcp/unified-drafts.ts';
import {mcpHandler,draftTools,type SchemaResult,type SetFieldResult} from '../../src/mcp/handler.ts';
import {draftAction} from '../../src/mcp/draft-routes.ts';
import {listPath} from '../../src/mcp/installed-paths.ts';
import type {InstalledOperations} from '../../src/mcp/installed-routes.ts';
import type {Host,Value} from '../../../../internal/persistence/gateway.ts';
const origin='https://management.example';
const principal={agent:'agent',sponsor:'human',site:'site',installation:'installed',workspace:'main',
  stage:'test',grant:'12345678-1234-1234-1234-123456789abc',client:'fixture'} as const;
const edit={draftId:'draft',operationId:'edit',baseRevision:1};
const calls:Record<string,Record<string,unknown>>={
  core_site_read_v1:{},core_entries_find_v1:{},core_entry_read_v1:{draftId:'draft'},
  core_schema_read_v1:{draftId:'draft'},core_entry_set_field_v1:{...edit,field:'title',value:'Next'},
  core_entry_save_v1:{...edit,operationId:'save',fields:{title:'Next'}},
  core_entry_create_v1:{collection:'posts',operationId:'make',title:'New'},
};
// Real adapter, agentDrafts and gateway. Only the SQL responses and SDK token verifier are scripted.
function fixture(owner=true){
  const rights={owner,sponsor:'human',reach:true,read:true,save:true,add:true,pins:null as string[]|null};
  const state={expired:false,retired:false,writes:0,withdrawOnWrite:false};
  const sql:Value=async(q,args)=>{
    if(q.includes('installation.hold_test_client')||q.includes('identity.hold_test_registration'))return state.retired?'f':'t';
    if(q.includes('installation.owner_enrolments')){
      if(!owner||state.expired||state.retired||args[0]!==principal.grant)return;
      return JSON.stringify(['agent','human','1','2']);
    }
    if(q.includes('SELECT owner_v1'))return owner?'t':'f';
    if(q.includes('SAVEPOINT installed_operation'))return;
    if(q.includes('json_build_array(d.sponsor'))return JSON.stringify(['human',null,owner]);
    if(q.includes('held_owner_chain'))return state.retired?undefined:JSON.stringify({
      owner:'1',credentials:'2',at:1,links:[{agent:'agent',issuer:null,expires:'never'}]});
    if(q.includes("'pins',r.permissions")){
      assert.deepEqual(args,['site','agent']);
      return state.expired?undefined:JSON.stringify(rights);
    }
    if(q.includes('SELECT d.sponsor'))return owner&&!state.retired?'human':undefined;
    if(q.includes('set_config'))return '5s';
    if(q.includes('r.adds THEN'))return 'add';
    if(q.includes('agent_made'))return '0';
    if(q.includes('create_once'))return 'new made';
    if(q.includes('c.name_field'))return 'title';
    if(q.includes('FROM load_draft'))return '{"revision":0,"body":{"title":null},"readOnly":[]}';
    if(q.includes('SELECT save_')){
      assert.equal(args[2],'agent');
      state.writes++;
      if(state.withdrawOnWrite)state.retired=true;
      return q.includes('save_draft')?'1':'2';
    }
    if(q.includes('agent_entries('))return '{"entries":[],"more":false}';
    if(q.includes('agent_schema('))return '{"collection":{"id":"posts","label":"Posts"},"fields":[]}';
    if(q.includes('jsonb_build_object')&&q.includes('agent_entry('))return '{}';
    if(q.includes('agent_entry('))return '{"revision":1,"fields":{"title":"First"}}';
    if(q.includes('agent_site('))return '{"collections":[]}';
    throw Error('Unexpected gateway query');
  };
  const db:Host={transact:async run=>{
    const prior=state.writes;
    try{return await run(sql);}catch(e){state.writes=prior;throw e;}
  }};
  const settings={installation:'installed',origin,identity:{current:async()=>null},drafts:{} as InstalledOperations['drafts']} as InstalledOperations;
  const create=(p?:Parameters<typeof unifiedDrafts>[5])=>unifiedDrafts(settings.drafts,db,'site','agent',settings,p);
  const local=create();
  const stdio=mcpHandler(async args=>await local.raw('setField',args) as SetFieldResult,
    async args=>await local.raw('readSchema',args) as SchemaResult,async(path,body)=>({status:200,
    said:path===listPath?{status:'ok',tools:await local.list()}:await local.raw(draftAction(path)!,body)}));
  const list=async()=>JSON.parse((await stdio('{"jsonrpc":"2.0","id":1,"method":"tools/list"}'))!).result.tools;
  const registration={origin,callback:'http://localhost/callback',clientId:principal.client};
  const issuer=registeredIssuer(principal,registration);
  const runtime=issuedRuntime('site',issuer,()=>settings,new AbortController().signal,()=>false);
  const {tools}=ownerTools(db,principal,registration,runtime);
  return {create,local,state,rights,list,tools,stdio};
}

for(const version of ['2025-11-25','2026-07-28'])test('same seven live draft operations over SDK '+version,async()=>{
  const {tools,state,list}=fixture();
  const handle=network(origin,async()=>({iss:origin+'/api/auth',aud:origin+'/mcp',sub:'human',client_id:'fixture',
    token_type:'Bearer',active:true,exp:Math.floor(Date.now()/1000)+60,grant:principal.grant,scope:'mcp'}),tools);
  const rpc=async(name?:string)=>{
    const method=name?'tools/call':'tools/list';
    const params={...(name?{name,arguments:calls[name]}:{}),...(version==='2026-07-28'?{_meta:{
      'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientCapabilities':{}}}:{})};
    return (await handle(new Request(origin+'/mcp',{method:'POST',headers:{authorization:'Bearer fixture',
      'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':version,
      'mcp-method':method,...(name?{'mcp-name':name}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})))!;
  };
  const names=(await list()).map((t:{name:string})=>t.name);
  assert.equal(names.length,11);
  const wire=await (await rpc()).text();
  for(const name of names)assert.ok(wire.includes(name),name);
  for(const name of Object.keys(calls)){
    const result=await (await rpc(name)).text();
    assert.match(result,/"isError":false/,name+' '+result.slice(0,220));
  }
  assert.equal(state.writes,3);
  state.expired=true;
  assert.equal((await rpc('core_entry_save_v1')).status,401);
  state.expired=false;
  state.retired=true;
  assert.equal((await rpc('core_entry_save_v1')).status,401);
  assert.equal(state.writes,3);
});
test('scoped grants, exact selections, field loans, expiry and sponsor downgrade filter list and call',async()=>{
  const {local,rights,state,list}=fixture(false);
  assert.equal((await list()).length,7);
  rights.save=rights.add=false;
  assert.equal((await list()).length,4);
  assert.equal((await local.call('core_entry_save_v1',calls.core_entry_save_v1!)).isError,true);
  rights.pins=['core_site_read_v1'];
  assert.deepEqual((await list()).map((t:{name:string})=>t.name),['core_site_read_v1']);
  assert.equal((await local.raw('readEntry',{draftId:'draft'})).status,'denied');
  rights.pins=null;rights.reach=false;rights.save=true;
  assert.deepEqual((await list()).map((t:{name:string})=>t.name),['core_schema_read_v1','core_entry_set_field_v1']);
  state.expired=true;
  assert.deepEqual(await list(),[]);
  assert.equal((await local.raw('setField',calls.core_entry_set_field_v1)).status,'denied');
  assert.equal(state.writes,0);
});
test('wrong bound identity and authority loss inside a save cannot commit',async()=>{
  const {create,state}=fixture();
  for(const diff of [{site:'other'},{stage:'production' as const},{installation:'other'},{agent:'other'}]){
    const api=create({...principal,...diff});
    assert.deepEqual(await api.list(),[]);
    assert.equal((await api.call('core_site_read_v1',{})).isError,true);
  }
  state.withdrawOnWrite=true;
  await assert.rejects(create(principal).call('core_entry_set_field_v1',calls.core_entry_set_field_v1!));
  assert.equal(state.writes,0);
  assert.equal(draftTools().length,7);
});

test('write-only selection returns the receipt without read advice and never enters OAuth',async()=>{
  const {local,rights,tools}=fixture(false);
  rights.pins=['core_entry_save_v1'];
  assert.deepEqual((await local.list()).map(t=>t.name),rights.pins);
  assert.deepEqual(await local.raw('saveFields',calls.core_entry_save_v1),{status:'saved',revision:2});
  assert.deepEqual(await local.raw('readEntry',{draftId:'draft'}),{status:'denied'});
  assert.equal(await tools.resolve({creatorId:'human',clientId:'fixture',grantId:principal.grant}),null);
});
test('an enrolled client cannot substitute an actor or use a different client or generation',async()=>{
  const {tools}=fixture();
  const ref={creatorId:'human',clientId:'fixture',grantId:principal.grant};
  for(const diff of [{creatorId:'sibling'},{clientId:'other'},{grantId:'agent'}])
    assert.equal(await tools.resolve({...ref,...diff}),null);
});

test('stdio exercises each authorized draft action with the same selectors and refuses a stale list',async()=>{
  const {stdio,state,rights,list}=fixture(false);
  const invoke=async(name:string)=>JSON.parse((await stdio(JSON.stringify({
    jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:calls[name]},
  })))!).result;
  for(const {name} of await list())assert.equal((await invoke(name)).isError,false,name);
  assert.equal(state.writes,3);
  rights.save=false;
  assert.equal((await invoke('core_entry_set_field_v1')).isError,true);
  assert.equal(state.writes,3);
});
