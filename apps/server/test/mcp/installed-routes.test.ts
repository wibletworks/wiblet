import {guideSeal} from '../../src/installed-manual.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {installedCall,type InstalledOperations} from '../../src/mcp/installed-routes.ts';
import {installedSelector,installedPaths} from '../../src/mcp/installed-paths.ts';
import {formsGuideReviews} from '../../src/forms-manual-index.ts';
import type {Host} from '../../../../internal/persistence/gateway.ts';

function setup(){
  let remaining=Infinity;
  const host:Host={transact:run=>run(async sql=>{
    if(sql.includes('SELECT d.sponsor')) return remaining-->0?'owner':undefined;
    if(sql.includes('held_owner_chain'))return JSON.stringify({owner:'11',credentials:'12',at:Date.now(),
      links:[{agent:'agent',issuer:null,expires:'never'}]});
    throw Error(sql);
  })};
  const settings={installation:'installed',origin:'http://localhost',identity:{current:async()=>null},drafts:{} as InstalledOperations['drafts']} as InstalledOperations;
  return {settings,revoke:(n=0)=>remaining=n,call:(name:string,input:unknown={})=>installedCall(settings,host,'site','agent',name,input)};
}
test('only current owner sees the manual, legacy grants get no new operations',async()=>{
  const {call,revoke}=setup();
  const list=await call('list');
  assert.equal('tools' in list&&list.tools.length,4);
  assert.equal((await call('core_docs_search_v1',{query:'recovery'})).status,'ok');
  revoke();
  assert.deepEqual(await call('list'),{status:'ok',tools:[]});
  assert.deepEqual(await call('core_docs_search_v1',null),await call('missing',null));
});
test('withdrawal before disclosure hides all tools',async()=>{
  const {call,revoke}=setup();
  revoke(2);
  assert.deepEqual(await call('list'),{status:'ok',tools:[]});
});
test('fixed routes require an approved package, inspection does not grant record access',async()=>{
  for(const [id,path] of Object.entries(installedPaths))assert.equal(installedSelector(path),id);
  assert.equal(installedSelector('/api/agent/plugin/inspect/extra'),undefined);
  const {call,settings}=setup();
  const id='core_plugin_inspect_v1';
  assert.notEqual((await call(id,{plugin:'forms'})).status,'ok');
  settings.forms={store:'',registry:{async withCurrent(_v,site,stage,use){
    return use({site,stage,state:'active',pin:formsGuideReviews[1]!.pin,release:'a'.repeat(64),guideSeal:guideSeal(formsGuideReviews[1]!),generation:1});
  }}};
  assert.equal((await call(id,{plugin:'forms'})).status,'ok');
  assert.notEqual((await call('plugin_forms_read_v1',{})).status,'ok');
});

import {mcpHandler} from '../../src/mcp/handler.ts';
import {draftMetadata} from '../../src/seo/installed-seo.ts';
test('stdio uses installed selectors for discovery and current calls',async()=>{
  const {call,revoke}=setup();
  const handle=mcpHandler(undefined,undefined,async(path,input)=>({status:200,said:await call(installedSelector(path)!,input)}));
  const ask=async(method:string,params={})=>JSON.parse((await handle(JSON.stringify({jsonrpc:'2.0',id:1,method,params})))!);
  assert.equal((await ask('tools/list')).result.tools.length,4);
  const params={name:'core_docs_search_v1',arguments:{query:'recovery'}};
  assert.ok((await ask('tools/call',params)).result);
  revoke();
  assert.equal((await ask('tools/list')).result.tools.length,0);
  assert.equal((await ask('tools/call',params)).error.code,-32602);
});
test('metadata uses the approved draft and requires both writable columns',async()=>{
  const p={installation:'installed',site:'site',agent:'agent',sponsor:'owner',workspace:'main',stage:'test',client:'local',grant:'agent'} as const;
  const map={draft:'one',route:'route',path:'/a',field:'title',column:'title',modeColumn:'mode'} as const;
  const selection={...p,destination:'test',release:'a'.repeat(64),path:'/a',field:'title'} as const;
  let readOnly=['mode'];
  const tx=draftMetadata(async(sql,args)=>{
    if(sql.includes('set_config'))return '';
    assert.match(sql,/FROM load_draft/);
    assert.deepEqual(args,['site','one','agent']);
    return JSON.stringify({revision:2,body:{title:'Before',mode:'override'},readOnly});
  },p,map,true);
  assert.equal(await tx.field(selection),undefined);
  readOnly=[];
  assert.equal(await tx.field({...selection,path:'/b'}),undefined);
  assert.equal((await tx.field(selection))?.value,'Before');
});

import {resourceInventory} from '../../../../internal/operations/registration.mts';
import {exportBinding} from '../../src/forms-export-operation.ts';
import {canonical,sha256} from '../../../../internal/publishing/delivery.ts';
import {formsPin} from '../../src/installed-forms-read.ts';

test('installed Test export needs a separate host, active selection and current creator',async()=>{
  const {settings,call,revoke}=setup();
  const name='plugin_forms_export_v1';
  assert.equal(installedSelector('/api/agent/forms/export'),name);
  const revision='c'.repeat(64),ref='00000000-0000-4000-8000-000000000001';
  const q={v:1,stage:'test',action:'export',thing:'question',revision,personal:false,offset:0,snapshot:''};
  let selected=true;
  settings.forms={store:'',registry:{async withCurrent(_v,site,stage,use){
    if(!selected)return;
    return use({site,stage,state:'active',pin:formsGuideReviews[1]!.pin,release:'a'.repeat(64),
      guideSeal:guideSeal(formsGuideReviews[1]!),generation:1});
  }},agent:{async hold(){throw Error('Separate read');}}};
  assert.notEqual((await call(name,q)).status,'ok');
  settings.forms.agent!.exportHost=(_v,b)=>({async hold(p,d,target,use){
    const scope={...p,destination:'test',resource:b.release,restrictions:'d'.repeat(64),
      source:{kind:'core' as const,revision:d.revision}};
    const binding=sha256(canonical([p.installation,p.workspace,p.client,p.grant,p.agent,p.sponsor,
      p.site,p.stage,b.release,scope.restrictions]));
    return use({scope,saved:resourceInventory([exportBinding]).review(scope,'granular',[d],null),
      client:p.client,grant:p.grant,allowed:async()=>true,now:Date.now,
      transaction:target.action==='list'?undefined:{
        grant:{...formsPin,actor:p.agent,site:b.site,stage:'test',revision,binding,operation:'forms.export',
          major:1,enabled:true,thing:'question',read:true,export:true,personal:[],expires:Date.now()+30000,
          withdrawn:new AbortController().signal,rows:[{ref,version:1,form:'question'}]},
        page:{result:'page',rows:[{ref,version:1,values:{form:'question',state:'new'}}]}}});
  }});
  const result=await call(name,q);
  assert.equal(result.status,'ok');
  assert.deepEqual('output' in result && (result.output as {rows:unknown}).rows,[{ref,version:1,form:'question',state:'new'}]);
  assert.notEqual((await call(name,{...q,thing:'enquiry'})).status,'ok');
  assert.notEqual((await call(name,{...q,personal:true})).status,'ok');
  selected=false;
  assert.notEqual((await call(name,q)).status,'ok');
  selected=true;
  revoke();
  assert.notEqual((await call(name,q)).status,'ok');
});
