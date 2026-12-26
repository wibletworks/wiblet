import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
import {writeStage} from '../../../internal/publishing/access.ts';
import {canonical,sha256,digestOf,writeDelivery} from '../../../internal/publishing/delivery.ts';
import type {Host,Value} from '../../../internal/persistence/gateway.ts';
import {testProject} from '../src/seo/test-project.ts';
import {reviewTestRelease,detachedPages} from '../src/seo/test-release.ts';
import {composeOperations} from '../src/mcp/dispatch.ts';
import {installedSeo,testOwnerSeo} from '../src/seo/installed-seo.ts';
import {installedCall,type InstalledOperations} from '../src/mcp/installed-routes.ts';

test('private Test inventory, Workbench change, reviewed fixture switch, MCP recheck and undo',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'wb-test-seo-'));
  t.after(()=>rm(folder,{force:true,recursive:true}));
  const {chromium}=createRequire(resolve(process.env.WIBLET_PLAYWRIGHT!,'package.json'))('playwright');
  const browser=await chromium.launch({executablePath:process.env.WIBLET_AUDIT_CHROMIUM});
  t.after(()=>browser.close());
  const control=new AbortController();
  const parser=await detachedPages(browser,control.signal);
  const site='gallery',installation='synthetic',origin='https://test.invalid';
  const design=sha256('fixed-test-design'),delivery=writeDelivery(folder);
  await writeStage(folder,{id:'test',access:'private',search:false});
  let draft={address:'/',summary:null as string|null,choice:'inherit'},revision=1,owner=true,schema=true;
  const edits=new Map<string,string>();
  function freeze(){
    const text=canonical({records:{home:draft},links:{}});
    const description=draft.choice==='override'?'<meta name="description" content="'+draft.summary!.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')+'">':'';
    const html=Buffer.from('<title>Gallery</title>'+description+'<link rel="canonical" href="'+origin+'/"><script type="application/ld+json">{</script><a href="/missing">Missing</a>');
    const missing=Buffer.from('Missing');
    const manifest={format:1 as const,design,content:sha256(text),pages:[{path:'/',label:'Home',file:sha256(html)}],media:[],missing:sha256(missing)};
    const bundle={manifest,files:new Map([html,missing].map(b=>[sha256(b),b])),digest:digestOf(manifest)};
    const fixed={destination:{id:'test',url:origin},revision};
    return {text,bundle,fixed,digest:'sha256:'+sha256(canonical({site,bundle:bundle.digest,fixed}))};
  }
  let active=freeze();
  async function switchFixture(expected:number){
    const candidate=freeze();
    const next={expected,bundle:candidate.bundle.digest,actor:'fixture',by:'Fixture',at:new Date().toISOString(),operationId:'op'+expected,
      approved:expected<0?null:{approval:String(expected+1),policy:'p1',candidateId:'c-'+(expected+1),digest:candidate.digest}};
    await delivery.activate(candidate.bundle,next,async()=>{assert.ok(owner);assert.equal(freeze().digest,candidate.digest);});
    active=candidate;
  }
  await switchFixture(-1);await switchFixture(0);
  const v:Value=async(sql,args)=>{
    if(sql.includes('SELECT d.sponsor'))return owner?'owner':undefined;
    if(sql.includes('held_owner_chain'))return JSON.stringify({owner:'11',credentials:'12',at:Date.now(),
      links:[{agent:'agent',issuer:null,expires:'never'}]});
    if(sql.includes('set_config')||sql.includes('hold_delegation'))return '';
    if(sql.includes('releases.owns')||sql.includes('releases.may')||sql.includes('drafts.agent_reaches'))return owner?'t':'f';
    if(sql.includes('FOR SHARE'))return origin;
    if(sql.includes('releases.terms'))return '{"access":"private","search":false}';
    if(sql.includes('releases.policies'))return '1';
    if(sql.includes('c.fixed'))return args[6]===active.digest?canonical(active.fixed):undefined;
    if(sql.includes('json_build_array'))return JSON.stringify([canonical(active.bundle.manifest),active.text]);
    if(sql.includes('encode(bytes'))return active.bundle.files.get(args[0]!)?.toString('base64');
    if(sql.includes('load_draft'))return JSON.stringify({body:draft,revision,readOnly:[]});
    if(sql.includes('right(e.operation,64)'))return edits.get(args[3]!);
    if(sql.includes('save_fields')){
      assert.deepEqual(args.slice(0,2),[site,'home']);
      if(!owner||Number(args[4])!==revision)return 'stale';
      draft={...draft,...JSON.parse(args[5]!)};
      revision++;
      if(args[2]==='owner'){
        assert.match(args[3]!,/^seo-v1:[a-f0-9]{64}:[a-f0-9]{64}$/);
        edits.set(args[3]!.slice(0,-64),JSON.stringify({digest:args[3]!.slice(-64),revision:String(revision)}));
      }
      return String(revision);
    }
    if(sql.includes('INSERT INTO seo_edits')){
      edits.set(args[3]!,JSON.stringify({digest:args[4],revision:args[5]}));return args[3];
    }
    if(sql.includes('FROM seo_edits'))return edits.get(args[2]!);
    throw Error('Unexpected SQL');
  };
  const db:Host={transact:run=>run(v)};
  const rule={route:'home',draft:'home',path:'/',field:'description' as const,column:'summary',modeColumn:'choice',addressColumn:'address'};
  const project={site,installation,folder,design,rules:[rule],currentSchema:async()=>schema,
    access:{authorize:async()=>owner?'current':undefined,clear:async()=>owner,record:async()=>{}}};
  assert.throws(()=>testProject({...project,rules:[rule,rule]}));
  const review=reviewTestRelease(testProject(project),parser.parse,control.signal);
  const session={site,installation,workspace:'main' as const,stage:'test' as const,agent:'owner',sponsor:'owner',grant:'session',client:'local'};
  const admin=testOwnerSeo(db,review,async()=>owner,session);
  const settings={installation,origin,identity:{current:async()=>null},drafts:{} as InstalledOperations['drafts'],seo:review};
  const call=(name:string,input:unknown)=>installedCall(settings,db,site,'agent',name,input);
  const api=process.env.WIBLET_SEO_INSTALLED==='1'?{call,list:async()=>{
    const answer=await call('list',{});
    assert.ok('tools' in answer);
    return answer.tools.filter(tool=>tool.name.startsWith('seo_'));
  }}:composeOperations(installedSeo(db,review,async()=>owner),[])({...session,agent:'agent'});
  const selection={site,installation,workspace:'main' as const,stage:'test' as const,destination:'test' as const,release:'t-1'};
  const input={...selection,path:'/'},sel={...input,field:'description' as const};
  const pages=await admin.pages({...selection,limit:10,cursor:null});
  assert.equal(pages.status,'ok');
  assert.equal(pages.pages[0]?.listing,'private');
  assert.equal((await api.list()).length,5);
  const query={...selection,issue:'all' as const,priority:'all' as const,prefix:'/',limit:1,cursor:null};
  const report=await admin.siteAudit(query);
  assert.equal(report.status,'ok');
  assert.equal(report.rows[0]?.code,'broken-link');assert.ok(report.next);
  const tool='seo_release_audit_v1';
  const agentReport=await api.call(tool,query);
  assert.equal(agentReport.status,'ok');
  assert.ok('output' in agentReport);
  const output=agentReport.output as unknown as typeof report;
  assert.deepEqual(output.rows,report.rows);assert.deepEqual(output.counts,report.counts);
  assert.notEqual(output.receipt,report.receipt);
  assert.deepEqual(await api.call(tool,{...query,cursor:report.next}),{status:'ok',output:{status:'invalid-cursor'}});
  const more=await admin.siteAudit({...query,cursor:report.next});
  assert.equal(more.status,'ok');assert.equal(more.rows[0]?.code,'description-missing');
  assert.equal((await admin.siteAudit({...query,priority:'high',cursor:report.next})).status,'invalid-cursor');
  assert.equal((await api.call(tool,{...query,stage:'production',destination:'production',release:'p-1'})).status,'invalid');
  assert.equal((await api.call(tool,{...query,actor:'owner'})).status,'invalid');
  assert.notEqual((await admin.siteAudit({...query,site:'different'})).status,'ok');
  const audit=await admin.audit(input);
  assert.equal(audit.status,'ok');assert.equal(audit.result.graph.broken,1);
  assert.equal(audit.result.structured.invalidJson,1);
  schema=false;assert.notEqual((await admin.inspect(sel)).status,'ok');schema=true;
  const {outputFiles}=await build({stdin:{resolveDir:resolve('apps/admin'),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {TestSeo} from './connected/test-seo.tsx';
    window.show=(selection,result)=>createRoot(document.querySelector('main')).render(<TestSeo token="active"
      selection={selection} bundle={result.bundle} policy={result.policy} answer={{token:'active',result}}
      actions={window} next={()=>{}} mayEdit={()=>true}/>);
  `},jsx:'automatic',bundle:true,write:false});
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  await context.route('**/*',(r:any)=>r.abort());
  const page=await context.newPage();page.setDefaultTimeout(2500);
  for(const k of ['audit','inspect','edit','siteAudit'] as const)await page.exposeFunction(k,admin[k]);
  await page.setContent('<main></main>');
  await page.addScriptTag({content:outputFiles[0]!.text});
  await page.evaluate((args:any)=>(globalThis as any).show(...args),[selection,pages]);
  const region=page.getByRole('region',{name:'Whole site audit'});
  await region.getByRole('combobox',{name:'Issue'}).selectOption('description-missing');
  await region.getByRole('button',{name:'Check whole site'}).press('Enter');
  await region.getByText(/1 matching finding/).waitFor();
  await region.getByRole('button',{name:'Inspect description on /'}).press('Enter');
  await page.getByRole('combobox',{name:'Source'}).selectOption('override');
  await page.getByRole('textbox',{name:'Search description'}).fill('Test & gallery');
  await page.getByRole('button',{name:'Save draft'}).press('Enter');
  await page.getByText(/Draft saved/).waitFor();
  assert.equal(revision,2);
  assert.deepEqual(await admin.audit(input),audit);
  await switchFixture(1);
  assert.notEqual((await admin.audit(input)).status,'ok');
  assert.notEqual((await admin.siteAudit(query)).status,'ok');
  const updated=await admin.siteAudit({...query,issue:'description-missing',release:'t-2'});
  assert.equal(updated.status,'ok');assert.equal(updated.counts.matching,0);
  const next={...input,release:'t-2'};
  const changed=await admin.audit(next);assert.equal(changed.status,'ok');
  assert.equal(changed.result.description,'Test & gallery');
  assert.deepEqual(await api.call('seo_release_opportunities_v1',next),{status:'ok',output:changed});
  const undo={...next,field:'description',mode:'inherit',value:null,expected:'1',operationId:'undo'};
  assert.deepEqual(await api.call('seo_metadata_edit_v1',undo),{status:'ok',output:{status:'conflict'}});
  await api.call('seo_metadata_edit_v1',{...undo,expected:'2'});
  assert.equal(revision,3);assert.equal(draft.summary,null);
  await switchFixture(2);
  const restored=await admin.audit({...input,release:'t-3'});
  assert.equal(restored.status,'ok');assert.equal(restored.result.description,null);
  assert.notEqual((await admin.audit({...input,stage:'production',destination:'production',release:'p-3'})).status,'ok');
  const check={...query,release:'t-3',issue:'description-missing' as const};
  const rechecked=await admin.siteAudit(check);
  assert.equal(rechecked.status,'ok');assert.equal(rechecked.counts.matching,1);
  owner=false;assert.deepEqual(await api.list(),[]);
  assert.notEqual((await admin.siteAudit(check)).status,'ok');
  assert.deepEqual(await api.call(tool,check),await api.call('unknown_tool',check));
  assert.notEqual((await admin.inspect({...sel,release:'t-3'})).status,'ok');
  control.abort();await parser.close();
});

test('allocated project renders inherited, omitted and escaped descriptions and a reciprocal graph',async()=>{
  const {default:design}=await import('./test-seo-design.ts');
  const home={title:'Gallery',address:'/',choice:'inherit',summary:'"><img src=x>'};
  const html=(choice:string,path='/')=>design.render(path,{home:{...home,choice}})!;
  assert.match(html('inherit'),/content="Current exhibition"/);
  assert.doesNotMatch(html('omit'),/name="description"/);
  assert.match(html('override'),/&quot;&gt;&lt;img src=x&gt;/);
  assert.doesNotMatch(html('override'),/<img/);
  assert.match(html('override'),/href="\/visit"/);
  assert.match(html('override','/visit'),/href="\/"/);
  assert.throws(()=>html('other'));
});

test('an allocated run requires a named reviewer independent of the editing owner and agent',async()=>{
  const {independentReviewer}=await import('./test-seo-postgres.ts');
  for(const id of ['','   ','owner','agent'])assert.throws(()=>independentReviewer(id,'owner','agent'));
  assert.equal(independentReviewer('second-person','owner','agent'),'second-person');
});
