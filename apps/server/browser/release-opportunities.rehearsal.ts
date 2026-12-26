import {build} from 'esbuild';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {digestOf,sha256} from '../../../internal/publishing/delivery.ts';
import {inventory,resourceInventory,type HeldResource,type ResourceScope} from '../../../internal/operations/registration.mts';
import {composeOperations,operationTools} from '../src/mcp/dispatch.ts';
import {readApprovedHtml} from '../src/seo/approved-page-html.ts';
import {approvedPagesBinding,type ApprovedPagesSource} from '../src/seo/approved-pages.ts';
import {seoOperations,seoAdmin,seoContracts,fieldBinding,type MetadataTransaction} from '../src/seo/release-opportunities.ts';
import type {Edit,FieldState} from '../../admin/connected/seo-opportunities.ts';

const from=process.env.WIBLET_PLAYWRIGHT;
if (!from) throw Error('Set WIBLET_PLAYWRIGHT');
const {chromium}=createRequire(resolve(from,'package.json'))('playwright');
let browser:any,page:any,requests=0;
before(async()=>{
  browser=await chromium.launch({executablePath:process.env.WIBLET_AUDIT_CHROMIUM});
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',(route:any)=>{requests++;return route.abort();});
  page=await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
});
after(async()=>{await browser?.close();assert.equal(requests,0);});

function fixture(stage:'test'|'production'='test',human=false,field:'title'|'description'='description') {
  const release=stage==='test'?'t-1':'p-1', origin='https://gallery.invalid';
  const site={installation:'example',site:'gallery',workspace:'main' as const,stage,destination:stage};
  const principal={...site,agent:human?'owner':'reader',sponsor:'owner',grant:'g1',client:'client'};
  const files=new Map<string,string>();
  function route(path:string,body:string,canonical=path) {
    const html='<title>Exhibitions</title><meta name="description" content="What is on">'+
      (canonical?'<link rel="canonical" href="'+origin+canonical+'">':'')+body;
    const file=sha256(html);files.set(file,html);
    return {path,label:path,file};
  }
  const pages=[route('/','<a href="/one">A</a><a href="/one">B</a>'),route('/one',
    '<img><script type="application/ld+json">{</script><a href="/secret?token=hidden">Missing</a>'),
    route('/two','', '/one'),route('/three','',''),route('/four','<meta name="robots" content="noindex">')];
  const manifest={format:1 as const,pages,media:[],missing:sha256('404'),design:sha256('d'),content:sha256('c')};
  const candidateId='c-1',digest='sha256:'+sha256('candidate');
  const copy:ApprovedPagesSource={activation:{format:1,generation:1,releaseId:release,bundle:digestOf(manifest),
    approved:{candidateId,digest,approval:'7',policy:'p1'}},completeAccess:true,files,
    inventory:{target:{...site,candidateId,digest},manifest,access:stage==='test'?'private':'open',search:stage==='production',
      origin,policy:1,redirects:[]}};
  const input={...site,release,path:'/one'};
  const selector={...input,field};
  const change:Edit={...selector,expected:'r1',operationId:'change-1',mode:'override',value:'The current exhibition'};
  const owner={route:'entry-1',draft:'draft-1',path:'/one',field:selector.field};
  const state={row:{...owner,mode:'inherit',value:null,revision:'r1'} as FieldState & typeof owner,epoch:'epoch',
    saved:new Map<string,{digest:string;revision:string}>(),receipts:0,writes:0,visible:true,whole:true,now:1,
    afterSave:()=>{},afterRead:()=>{},writeAllowed:true,sponsor:'owner',legacy:false};
  const tx:MetadataTransaction={
    current:async()=>state.whole?{actor:principal.agent,sponsor:state.sponsor,metadataAccess:true,approvedHistory:true,epoch:state.epoch,copy}:undefined,
    parse:html=>page.evaluate(readApprovedHtml,html),
    field:async()=>state.row,
    record:async()=>{state.receipts++;state.afterRead();},
    previous:async k=>state.saved.get(k),
    save:async({key,digest,before,mode,value})=>{
      assert.equal(state.row.revision,before.revision);
      state.row={...state.row,revision:'r'+(2+state.writes++),mode,value};
      state.saved.set(key,{digest,revision:state.row.revision});state.afterSave();
    },
  };
  const pin=approvedPagesBinding(copy)!;
  const hold=(id:string)=>async<R>(run:(ctx:HeldResource<MetadataTransaction>&{client:string;grant:string})=>Promise<R>)=>{
    const service=Object.values(seoContracts).find(s=>s.binding.id===id)!;
    const {binding}=service;
    const scope:ResourceScope={...principal,resource:release,restrictions:id===seoContracts.audit.binding.id?pin:fieldBinding(pin,owner),
      source:{kind:'core',revision:binding.revision}};
    const registry=resourceInventory([binding]);
    const saved=registry.review(scope,'granular',inventory([binding]).descriptors,100)!;
    if (state.legacy) Object.assign(scope,{source:{kind:'core',revision:sha256('legacy')}});
    const snapshot=structuredClone({row:state.row,saved:state.saved,writes:state.writes,receipts:state.receipts});
    try { return await run({scope,saved,now:()=>state.now,grant:'g1',client:'client',transaction:tx,
      allowed:async d=>state.visible && d.id===id && (binding.kind!=='draft'||state.writeAllowed)}); }
    catch (e) {Object.assign(state,snapshot);throw e;}
  };
  const operations=seoOperations({hold:(_p,d,_target,use)=>hold(d.id)(use)});
  const mcp=()=>composeOperations(operations,[])(principal);
  const admin=seoAdmin(b=>hold(b.id));
  return {input,selector,change,admin,mcp,state,copy,operations,principal};
}
const audit='seo_release_opportunities_v1', inspect='seo_metadata_inspect_v1', edit='seo_metadata_edit_v1';
test('approved page evidence is identical for people and agents and hides raw missing targets',async()=>{
  const f=fixture(), person=fixture('test',true);
  const result=await person.admin.audit(person.input);
  assert.equal(result.status,'ok');
  assert.deepEqual(await f.mcp().call(audit,f.input),{status:'ok',output:result});
  const a=result.result;
  assert.deepEqual(a.graph,{depth:1,incoming:{total:1,paths:['/']},outgoing:{total:0,paths:[]},broken:1});
  assert.equal(a.sameDescription.total,4);assert.equal(a.sameTitle.total,4);
  assert.deepEqual(a.structured,{scripts:1,invalidJson:1});
  assert.equal(a.imagesWithoutAlt,1);assert.equal(a.actions[0]?.code,'broken-link');
  assert.equal(a.sitemap,'excluded');assert.doesNotMatch(JSON.stringify(a),/secret|hidden/);
});
test('sitemap advice distinguishes blocked, alternate, missing canonical and still unverified delivery',async()=>{
  const f=fixture('production');
  for (const [path,expected] of [['/one','verify-delivery'],['/two','excluded'],['/three','check-canonical'],['/four','excluded']] as const) {
    const result=await f.admin.audit({...f.input,path});
    assert.equal(result.status,'ok');assert.equal(result.result.sitemap,expected);
    if (path==='/two') assert.ok(result.result.actions.some(a=>a.code==='unreachable'));
  }
});
test('agent and person read, edit and inspect one draft without changing the approved page',async()=>{
  const f=fixture(),person=fixture('test',true), api=f.mcp();
  assert.deepEqual((await api.list()).map(t=>t.name),[audit,inspect,edit]);
  assert.deepEqual(await api.call(inspect,f.selector),{status:'ok',output:await person.admin.inspect(person.selector)});
  const expected=await person.admin.edit(person.change);
  assert.equal(expected.status,'ok');
  assert.equal(expected.result.revision,'r2');
  for(let n=0;n<2;n++) assert.deepEqual(await api.call(edit,f.change),{status:'ok',output:expected});
  assert.equal(f.state.writes,1);assert.deepEqual(await f.admin.inspect(f.selector),expected);
  for(const patch of [{value:'Changed'},{operationId:'another'}])
    assert.deepEqual(await f.admin.edit({...f.change,...patch}),{status:'conflict'});
  const page=await f.admin.audit(f.input);
  assert.equal(page.status,'ok');assert.equal(page.result.description,'What is on');
  for (const mode of ['omit','inherit'] as const) {
    const result=await f.admin.edit({...f.change,mode,value:null,expected:f.state.row.revision,operationId:mode});
    assert.equal(result.status,'ok');assert.equal(result.result.mode,mode);
  }
  assert.equal(f.state.writes,3);
});
test('closed input, precise field, stage, site, sponsor and revision checks',async()=>{
  for(const patch of [{actor:'owner'},{mode:'omit',value:null,field:'title'},{path:'/../one'},{value:' '},{value:'\0'}]) {
    const f=fixture();assert.deepEqual(await f.mcp().call(edit,{...f.change,...patch}),{status:'invalid'});
  }
  for(const patch of [{field:'title'},{site:'other'},{stage:'production',destination:'production'},{path:'/two'},{release:'t-2'}]) {
    const f=fixture();assert.deepEqual(await f.mcp().call(edit,{...f.change,...patch}),{status:'ok',output:{status:'denied'}});
    assert.equal(f.state.writes,0);
  }
  const f=fixture();f.state.writeAllowed=false;
  assert.deepEqual(await f.mcp().call(edit,{}),await f.mcp().call('unknown',{}));
  assert.deepEqual((await f.mcp().list()).map(t=>t.name),[audit,inspect]);
  f.state.legacy=true;assert.deepEqual(await f.mcp().list(),[]);
  f.state.legacy=false;f.state.sponsor='other';
  assert.deepEqual(await f.admin.inspect(f.selector),{status:'denied'});
});
test('withdrawal, clock expiry and draft or release drift roll back writes and read receipts',async()=>{
  type F=ReturnType<typeof fixture>;
  for (const change of [(f:F)=>{f.state.visible=false;},(f:F)=>{f.state.epoch='new';},(f:F)=>{f.state.now=100;},
    (f:F)=>{f.state.whole=false;},(f:F)=>{f.copy.inventory.policy++;},(f:F)=>{f.state.row.route='moved';}]) {
    const f=fixture();f.state.afterSave=()=>change(f);
    const out=await f.mcp().call(edit,f.change);
    assert.notEqual(out.status,'ok');assert.equal(f.state.writes,0);assert.equal(f.state.saved.size,0);
    const g=fixture();g.state.afterRead=()=>change(g);
    assert.notEqual((await g.admin.inspect(g.selector)).status,'ok');assert.equal(g.state.receipts,0);
  }
});
test('Workbench opens a finding and submits a revision-bound override through the person service',async()=>{
  const f=fixture('test',true), report=await f.admin.audit(f.input), field=await f.admin.inspect(f.selector);
  assert.equal(report.status,'ok');assert.equal(field.status,'ok');
  const {outputFiles}=await build({stdin:{resolveDir:resolve('apps/admin'),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {SeoPageReview} from './connected/seo-page-review.tsx';
    const root=createRoot(document.getElementById('root'));
    window.show=(selection,report,draft,token,enabled)=>root.render(<SeoPageReview selection={selection} token={token}
      answer={{token:'current',report,draft}} editor={enabled?{edit:window.edit,operationId:()=> 'browser-1'}:undefined}/>);
  `},jsx:'automatic',bundle:true,write:false});
  const ui=await page.context().newPage();
  ui.setDefaultTimeout(3000);
  await ui.exposeFunction('edit',f.admin.edit);
  await ui.setContent('<main id="root"></main>');
  await ui.addScriptTag({content:outputFiles[0]!.text});
  const show=(token:string,edit:boolean)=>ui.evaluate((args:any)=>(globalThis as any).show(...args),
    [f.input,report.result,field.result,token,edit]);
  await show('current',false);
  await ui.getByText(/Check first · Broken link/).press('Enter');
  await ui.getByText(/Check the links/).waitFor();
  assert.equal(await ui.getByRole('button',{name:'Save draft'}).count(),0);
  await show('current',true);
  await ui.getByRole('combobox',{name:'Source'}).selectOption('override');
  await ui.getByRole('textbox',{name:'Search description'}).fill('Changed from the Workbench');
  await ui.getByRole('button',{name:'Save draft'}).press('Enter');
  await ui.getByText(/Draft saved/).waitFor();
  assert.equal(f.state.row.value,'Changed from the Workbench');assert.equal(f.state.writes,1);
  await ui.getByText('Description · What is on').waitFor();
  await show('stale',true);
  await ui.getByText('Review unavailable').waitFor();
  assert.equal(await ui.getByRole('textbox').count(),0);
  await ui.close();
});

test('exact schema pins, title override through MCP tools and revoked session refusal',async()=>{
  const f=fixture('test',false,'title');
  assert.deepEqual(f.operations.map(o=>o.descriptor.fingerprint),[
    '5513100526c28196ace1d41ec42e08380c29b620646a48f4e8cd4625a7cd0270',
    'fa97ef5d87e6238b4e718c197de021b4b13ba890b10261a58780d1c0b318254a',
    '8af789cd9360f01effadbd9532ef77f91d8cd150eeb3054f241e4cb1a02f9cbd',
  ]);
  const tools=operationTools(composeOperations(f.operations,[]),async()=>f.state.visible?f.principal:null);
  const api=await tools.resolve({creatorId:'owner',grantId:'g1',clientId:'client'});
  assert.ok(api);
  const listing=await tools.list(api);
  assert.deepEqual(listing.map(x=>x.annotations.readOnlyHint),[true,true,false]);
  const done=await tools.call(api,edit,f.change);
  assert.deepEqual(done.structuredContent,{status:'ok',output:{status:'ok',result:{
    field:'title',revision:'r2',mode:'override',value:f.change.value}}});
  assert.equal(f.state.writes,1);
  f.state.visible=false;
  assert.deepEqual(await tools.list(api),[]);
  assert.equal((await tools.call(api,edit,f.change)).isError,true);
  assert.equal(f.state.writes,1);
});
