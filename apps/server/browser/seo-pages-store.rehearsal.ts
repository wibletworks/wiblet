import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readAll} from '../src/releases/findings.ts';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import type {AuditWindow} from '../../admin/connected/seo-page-window.ts';
import type {Value} from '../../../internal/persistence/gateway.ts';
import {canonical,sha256,digestOf} from '../../../internal/publishing/delivery.ts';
import {approvedPagesBinding,type ApprovedPagesSource,type PageParser} from '../src/seo/approved-pages.ts';
import {approvedPagesOperation,approvedPagesReaders} from '../src/seo/approved-pages-contract.ts';
import {seoContracts} from '../src/seo/release-opportunities.ts';
import {readStoredPages,storedPagesTransaction,type PagesHost} from '../src/seo/approved-pages-store.ts';
import {readApprovedHtml} from '../src/seo/approved-page-html.ts';

const from=process.env.WIBLET_PLAYWRIGHT;
if (!from) throw Error('Set WIBLET_PLAYWRIGHT to a folder containing Playwright.');
const {chromium}=createRequire(resolve(from,'package.json'))('playwright');
let browser:any,context:any,parse:PageParser;
const requests:string[]=[];
before(async()=>{
  browser=await chromium.launch({executablePath:process.env.WIBLET_AUDIT_CHROMIUM});
  context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',(route:any)=>{requests.push(route.request().url());return route.abort();});
  const page=await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
  parse=html=>page.evaluate(readApprovedHtml,html);
});
after(async()=>{await browser?.close();assert.deepEqual(requests,[]);});

function fixture(human=false) {
  const target={site:'gallery',installation:'local',stage:'test',destination:'test',workspace:'main'} as const;
  const origin='https://gallery.invalid', fixed={destination:{id:'test',url:origin}};
  const html='<title>&lt;img src=x&gt;</title><a href="/missing?private=secret">Missing</a><img>';
  const file=sha256(html);
  const manifest={format:1 as const,pages:[{path:'/',label:'Home',file}],media:[],missing:sha256('404'),content:sha256('c'),design:sha256('d')};
  const bundle=digestOf(manifest), candidateId='c-2',digest='sha256:'+sha256(canonical({site:target.site,bundle,fixed}));
  const activation={format:1 as const,releaseId:'t-3',generation:3,bundle,approved:{candidateId,digest,approval:'8',policy:'p1'}};
  const live={...activation,actor:'publisher',operationId:'op',at:'2026-01-01T00:00:00Z',by:'Publisher',previous:null};
  const copy:ApprovedPagesSource={activation,inventory:{target:{...target,candidateId,digest},origin,manifest,redirects:[],
    policy:1,access:'private',search:false},files:new Map(),completeAccess:true};
  const person={actor:human?'owner':'bot',kind:human?'person' as const:'agent' as const,sponsor:'owner'};
  const scope={...target,agent:person.actor,sponsor:'owner',resource:'t-3',restrictions:approvedPagesBinding(copy)!,
    source:{kind:'core',revision:approvedPagesOperation.revision}};
  const body={...target,release:'t-3',limit:10,cursor:null};
  const state={folder:'test',epoch:'one',role:true,clear:true,whole:true,valid:true,policy:'1',bytes:html,origin,commits:0,receipts:0,
    rollbacks:0,reads:0,afterParse:()=>{},afterRecord:()=>{}};
  const v:Value=async(sql,args)=>{
    if (sql.includes('transaction_timeout')) return '7s';
    if (sql.includes('hold_delegation')) {assert.deepEqual(args,['bot']);return '';}
    if (sql.includes('FOR SHARE')) {assert.deepEqual(args,['gallery','test']);return state.origin;}
    if (sql.includes('releases.may')) {assert.deepEqual(args,['gallery','test','owner']);return state.role?'t':'f';}
    if (sql.includes('drafts.agent_reaches')) {
      assert.deepEqual(args,['gallery','bot','owner','private']);
      assert.match(sql,/r.whole AND d.expires_at>clock_timestamp/);
      return state.whole?'t':'f';
    }
    if (sql.includes('releases.policies')) return state.policy;
    if (sql.includes('releases.terms')) return JSON.stringify({access:'private',search:false});
    if (sql.includes('c.fixed')) {
      assert.deepEqual(args,['gallery','test','3','t-3',bundle,candidateId,digest,'8','1',canonical(manifest),'op','publisher',live.at]);
      return state.valid?JSON.stringify(fixed):undefined;
    }
    if (sql.includes('encode(bytes')) {state.reads++;assert.deepEqual(args,[file]);return Buffer.from(state.bytes).toString('base64');}
    throw Error('Unexpected SQL');
  };
  const host:PagesHost={
    database:{async transact(run){
      try {const result=await run(v);state.commits++;return result;}
      catch (e) {state.receipts=0;state.rollbacks++;throw e;}
    }},
    delivery:{stage:async()=>({id:state.folder,access:'private',search:false}),live:async()=>live,manifest:async()=>manifest},
    authorize:async(value,p,s)=>value===v && p.actor===person.actor && s.restrictions===scope.restrictions?state.epoch:undefined,
    clear:async(value,p,s,b)=>value===v && p.sponsor==='owner' && s.site==='gallery' && b===bundle && state.clear,
    parse:async html=>{const result=await parse(html);state.afterParse();return result;},
    record:async(value,event)=>{assert.equal(value,v);assert.equal(event.operation,'seo.release.pages');state.receipts++;state.afterRecord();},
  };
  const run=(input:unknown=body)=>readStoredPages(host,person,scope,input);
  return {state,person,scope,body,run,live,host,manifest,html,file,origin};
}
test('same approved metadata for the session and sponsored tool, with a receipt per read',async()=>{
  const human=fixture(true),bot=fixture();
  const readers=approvedPagesReaders({call:async args=>({status:'ok',output:await bot.run(args)})});
  const report=await human.run(), reply=await readers.mcp(bot.body);
  assert.equal(report.status,'ok');
  assert.deepEqual(reply.structuredContent,{...report,receipt:reply.structuredContent?.receipt});
  assert.equal(report.pages[0]?.listing,'private');
  assert.equal(report.pages[0]?.imagesWithoutAlt,1);
  assert.equal(JSON.stringify(reply).includes('secret'),false);
  for (const {state} of [human,bot]) {assert.equal(state.reads,1);assert.equal(state.receipts,1);assert.equal(state.commits,1);}
});
test('scope, legacy revision, sponsor, stage and approval checks precede page bytes',async()=>{
  for (const mutate of [
    (f:F)=>{f.scope.source.revision='legacy';},(f:F)=>{f.person.sponsor='other';},(f:F)=>{f.scope.agent='other';},
    (f:F)=>{Object.assign(f.scope,{site:'other'});},(f:F)=>{f.scope.resource='t-2';},(f:F)=>{f.state.whole=false;},
    (f:F)=>{f.state.folder='production';},(f:F)=>{f.state.clear=false;},(f:F)=>{f.state.role=false;},(f:F)=>{f.state.valid=false;},(f:F)=>{f.state.policy='2';},
    (f:F)=>{f.state.origin='https://other.invalid';},(f:F)=>{f.state.epoch='';},
  ]) {
    const f=fixture();mutate(f);
    assert.deepEqual(await f.run(),{status:'denied'});assert.equal(f.state.reads,0);
  }
  const f=fixture();
  assert.deepEqual(await f.run({...f.body,stage:'dev',destination:'dev'}),{status:'denied'});
  assert.equal(f.state.reads,0);
  f.state.bytes='other';
  assert.deepEqual(await f.run(),{status:'denied'});
});
type F=ReturnType<typeof fixture>;
test('changes during parsing discard results and after receipt require rollback',async()=>{
  for (const mutate of [(f:F)=>{f.state.epoch='new';},(f:F)=>{f.state.whole=false;},(f:F)=>{f.state.folder='production';},(f:F)=>{f.state.clear=false;},(f:F)=>{f.state.role=false;},
    (f:F)=>{f.live.operationId='changed';},(f:F)=>{f.state.valid=false;},(f:F)=>{f.state.policy='2';}]) {
    for (const at of ['afterParse','afterRecord'] as const) {
      const f=fixture();f.state[at]=()=>mutate(f);
      assert.deepEqual(await f.run(),{status:'denied'});
      assert.equal(f.state.receipts,0);assert.equal(f.state.rollbacks,at==='afterRecord'?1:0);
    }
  }
});
test('Workbench renders the actual projection, keyboard detail, filters, inert text and stale release denial',async()=>{
  const result=await fixture().run();
  assert.equal(result.status,'ok');
  const window:AuditWindow=result;
  const {outputFiles}=await build({stdin:{resolveDir:resolve('apps/admin'),loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {SeoPages} from './connected/seo-pages.tsx';
    const root=createRoot(document.getElementById('root'));
    window.draw=(result,release,token)=>root.render(<SeoPages token="current" selection={{token,stage:'test',release,bundle:result.bundle,policy:1}} result={result}/>);
  `},jsx:'automatic',bundle:true,write:false});
  const page=await context.newPage();
  await page.setDefaultTimeout(3000);
  await page.setContent('<main id="root"></main>');
  await page.addScriptTag({content:outputFiles[0]!.text});
  const draw=(release:string,token='current')=>page.evaluate(([data,id,key]:any)=>(globalThis as any).draw(data,id,key),[window,release,token]);
  await draw('t-3');
  await page.getByText('Image without alternative text',{exact:false}).press('Enter');
  await page.getByText(/Describe meaningful/).waitFor();
  await page.getByRole('button',{name:'Pages',exact:true}).click();
  await page.getByText('<img src=x>',{exact:true}).waitFor();
  assert.equal(await page.locator('img[src=x]').count(),0);
  await page.getByRole('combobox',{name:'Listing',exact:true}).selectOption('noindex');
  await page.getByText('No matches in this set').waitFor();
  await page.getByRole('combobox',{name:'Listing',exact:true}).selectOption('');
  await page.getByRole('searchbox').fill('[');
  await page.getByText('No matches in this set').waitFor();
  await draw('t-3','other-site');
  await page.getByText('Page checks unavailable').waitFor();
  await draw('t-3');
  await page.getByRole('searchbox').waitFor();
  await draw('t-4');
  await page.getByText('Page checks unavailable').waitFor();
  assert.equal(await page.getByText('https://gallery.invalid/').count(),0);
  await page.close();
});

const patch=new URL('../src/releases/seo.ts',import.meta.url);
test('first-slice release dispatcher and stored reader agree on approved identity and common metadata',
  {skip:!existsSync(patch) && 'requires first-slice overlay'},async()=>{
    const {report}=await import(patch.href);
    const {askReleases}=await import(new URL('./http.ts',patch).href);
    const f=fixture(true);
    const said=await readAll([f.file],async()=>({[f.file]:Buffer.from(f.html).toString('base64')}));
    const people={seo:async(id:string)=>id!=='test'?null:report(f.manifest,said,{
      destination:{id,label:'Test',url:f.origin},serving:{releaseId:f.live.releaseId,generation:f.live.generation},
      since:f.live.at,at:f.live.at,listed:'private'})};
    const path='/api/release/seo';
    assert.equal(await askReleases(people,path,{destinationId:'test',actor:'owner'}),'invalid');
    const {answer}=await askReleases(people,path,{destinationId:'test'});
    const result=await f.run();
    assert.equal(result.status,'ok');
    assert.deepEqual(result.serving,answer.report.serving);
    assert.equal(result.stage,answer.report.destination.id);
    assert.equal(result.listed,answer.report.listed);
    assert.deepEqual(result.pages.map(({path,label,title,description,preferred,hidden,links})=>
      ({path,label,title,description,preferred,hidden,links})),answer.report.pages);
  });

test('the release audit reuses the held SQL reader under its own revision',async()=>{
  const f=fixture(true), audit=seoContracts.audit;
  const scope={...f.scope,source:{kind:'core' as const,revision:audit.binding.revision}};
  const {limit,cursor,...site}=f.body;
  const input=audit.decode({...site,path:'/'})!;
  await f.host.database.transact(async v=>{
    const held=await storedPagesTransaction(f.host,v,f.person,scope,scope.restrictions);
    const result=await audit.run({...held,field:async()=>undefined,previous:async()=>undefined,
      save:async()=>assert.fail('no draft change'),record:async event=>{assert.equal(event.operation,audit.binding.id);}},
      scope,input);
    assert.equal(result.status,'ok');
    assert.ok('imagesWithoutAlt' in result.result);
    assert.equal(result.result.imagesWithoutAlt,1);
    assert.equal(f.state.reads,1);
  });
});
