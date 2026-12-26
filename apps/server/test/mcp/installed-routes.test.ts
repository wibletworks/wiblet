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

import {draftTools,mcpHandler} from '../../src/mcp/handler.ts';
import {draftMetadata} from '../../src/seo/installed-seo.ts';
test('stdio uses installed selectors for discovery and current calls',async()=>{
  const {call,revoke}=setup();
  const handle=mcpHandler(undefined,undefined,async(path,input)=>({status:200,said:await call(installedSelector(path)!,input)}));
  const ask=async(method:string,params={})=>JSON.parse((await handle(JSON.stringify({jsonrpc:'2.0',id:1,method,params})))!);
  assert.equal((await ask('tools/list')).result.tools.length,draftTools().length+4);
  const params={name:'core_docs_search_v1',arguments:{query:'recovery'}};
  assert.ok((await ask('tools/call',params)).result);
  revoke();
  assert.equal((await ask('tools/list')).result.tools.length,draftTools().length);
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
