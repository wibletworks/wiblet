import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { digestOf,sha256 } from '../../../internal/publishing/delivery.ts';
import { inspectDocument } from '../src/seo/technical-dom.ts';
import type { Inventory } from '../src/seo/technical.ts';
import { readFields } from '../src/seo/suggestion-fields.ts';
import { evidenceBinding,type Evidence,type Parse } from '../src/seo/suggestions.ts';
import { suggestionOperation as operation,suggestionService as service,suggestionSession,
  type SuggestionTransaction,type Request } from '../src/seo/suggestion-service.ts';
import { technicalOperation } from '../src/seo/technical-service.ts';

const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw Error('Set WIBLET_PLAYWRIGHT to the isolated Playwright folder.');
const { chromium } = createRequire(join(from,'package.json'))('playwright');
let browser: any, parse: Parse;
const attempts:string[] = [];
before(async () => {
  browser = await chromium.launch({ executablePath:process.env.WIBLET_AUDIT_CHROMIUM });
  const context = await browser.newContext({ offline:true,serviceWorkers:'block',acceptDownloads:false });
  await context.route('**/*',(route:{abort():Promise<void>}) => { attempts.push('blocked'); return route.abort(); });
  const page = await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
  parse = async html => ({...await page.evaluate(inspectDocument,html),...await page.evaluate(readFields,html)});
});
after(async () => { await browser?.close(); assert.deepEqual(attempts,[]); });

const origin = 'https://gallery.invalid';
const site = {installation:'local',site:'gallery',workspace:'main',stage:'production',destination:'production'} as const;
const map = (...paths:string[])=>'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
  paths.map(path=>'<url><loc>'+origin+path+'</loc></url>').join('')+'</urlset>';
const event = {'@type':'Event',name:'PRIVATE',startDate:'2028-02-29',location:{'@type':'Place',name:'Hall',address:'Street'}};
const crumbs = {'@type':'BreadcrumbList',itemListElement:[
  {'@type':'ListItem',position:1,name:'Home',item:origin+'/'},{'@type':'ListItem',position:2,name:'Visit'}]};
const block = (value:unknown)=>'<script type="application/ld+json">'+JSON.stringify(value)+'</script>';
const graph = (...entries:unknown[])=>block({'@context':'https://schema.org','@graph':entries});
function fixture(html = graph(event,crumbs)) {
  const files = new Map<string,string>();
  const page = (path:string,head='',canonical=path)=>{
    const source = '<!doctype html><html lang="en"><head><title>'+path+'</title><link rel="canonical" href="'+origin+canonical+'">'+
      head+'</head><body><h1>Gallery</h1>'+(path==='/' ? '<img alt=""><img><a href="/visit">Visit</a><a href="/SECRET?key=X">Lost</a>' : '')+'</body></html>';
    const file = sha256(source);
    files.set(file,source);
    return {path,file,label:'PRIVATE'};
  };
  const candidateId='c-4',digest='sha256:'+sha256('release');
  const pages=[page('/',html),page('/visit'),page('/hide','<meta name=robots content="noindex">'),
    page('/alias','','/visit'),page('/header'),page('/error')];
  const inventory:Inventory = {target:{...site,candidateId,digest},origin,policy:2,access:'open',search:true,
    manifest:{format:1,pages,media:[],missing:sha256('404'),content:sha256('body'),design:sha256('design')},
    redirects:[{from:'/old',to:'/visit',status:301}]};
  const bundle=digestOf(inventory.manifest),releaseId='p-4';
  const source:Evidence = {actor:'agent',sponsor:'owner',copy:{inventory,files,completeAccess:true,
    activation:{format:1,generation:4,bundle,releaseId,approved:{candidateId,digest,approval:'PRIVATE',policy:'p2'}}},
    outputs:{bundle,releaseId,sitemap:map('/','/visit'),robots:'User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml',
      responses:pages.map(({path})=>({path,status:path==='/error'?404:200,robots:path==='/header'?['googlebot: none']:['max-image-preview: none']}))}};
  const input:Request = {...site,release:releaseId,limit:50,cursor:null,topic:'all'};
  const scope = {...site,agent:source.actor,sponsor:source.sponsor,resource:releaseId,source:{kind:'core',revision:operation.revision},
    restrictions:evidenceBinding(source)!};
  const receipts:unknown[]=[];
  const tx:SuggestionTransaction={current:async()=>source,parse:html=>parse(html),record:async e=>{receipts.push(e);}};
  const run = (extra:Partial<Request>={})=>service.run(tx,scope,service.decode({...input,...extra})!);
  const pin = ()=>{scope.restrictions=evidenceBinding(source)!;};
  return {input,scope,source,tx,receipts,run,pin};
}
test('approved output checks exclude redirects, alternates, failed responses and crawler restrictions',async()=>{
  const {run}=fixture();
  const r=await run();
  assert.ok(r.status==='ok');
  assert.equal(r.eligible,2);
  assert.ok(!r.rows.some(row=>['structured','sitemap','robots'].includes(row.topic)));
  assert.equal(r.rows.find(row=>row.code==='link-missing')?.field,'link[2]/@href');
  assert.equal(r.rows.find(row=>row.code==='image-alt')?.field,'img[2]/@alt');
  assert.ok(r.rows.every(row=>row.action && row.impact && row.field));
  assert.doesNotMatch(JSON.stringify(r),/SECRET|PRIVATE|gallery\.invalid|<img|approval/);
});
test('a body exclusion or a restricted header prevents recommending an unverified listing',async()=>{
  const {source,run,pin}=fixture('</head><body><meta name="robots" content="none">');
  source.outputs.responses[1]!.robots=['max-image-preview: none, noindex'];
  pin();
  const r=await run();
  assert.ok(r.status==='ok' && r.eligible===0);
  assert.ok(r.rows.some(row=>row.code==='robots-outside-head'));
  assert.equal(r.rows.filter(row=>row.code==='sitemap-excluded').length,2);
  source.copy.inventory.search=false;
  pin();
  const excluded=await run();
  assert.ok(excluded.status==='ok' && !excluded.rows.some(row=>row.path==='/visit' && row.code==='noindex-absent'));
});
test('structured evidence identifies exact graph properties without exposing claims',async()=>{
  const {run}=fixture(graph({...event,name:'',startDate:'2027-02-29',location:null},
    {...crumbs,itemListElement:[{'@type':'ListItem',position:0,name:'PRIVATE',item:origin+'/SECRET'},crumbs.itemListElement[1]]})+
    '<script type="application/ld+json">{SECRET</script>'+block({'@type':'Event'})+
    graph({...event,endDate:'2026-01-01'}));
  const r=await run({topic:'structured'});
  assert.ok(r.status==='ok');
  const where = (code:string)=>r.rows.find(row=>row.code===code)?.field;
  assert.equal(where('event-name'),'jsonld[1]#/@graph/0/name');
  assert.equal(where('event-start'),'jsonld[1]#/@graph/0/startDate');
  assert.equal(where('event-location'),'jsonld[1]#/@graph/0/location');
  assert.equal(where('breadcrumb-order'),'jsonld[1]#/@graph/1/itemListElement/0/position');
  assert.equal(where('breadcrumb-target'),'jsonld[1]#/@graph/1/itemListElement/0/item');
  assert.equal(where('jsonld-invalid'),'jsonld[2]#');
  assert.equal(where('schema-context'),'jsonld[3]#/@context');
  assert.equal(where('event-end'),'jsonld[4]#/@graph/0/endDate');
  assert.doesNotMatch(JSON.stringify(r),/SECRET|PRIVATE/);
});
test('strict sitemap coverage and robots records identify the affected element and line',async()=>{
  const {source,pin,run}=fixture();
  source.outputs.sitemap=map('/','/','/hide','/alias','/header','/error','/old','/SECRET');
  source.outputs.robots='User-agent: *\nDisallow: /\nAllow: /visit\nSitemap: https://other.invalid/SECRET';
  pin();
  const r=await run();
  assert.ok(r.status==='ok');
  assert.equal(r.rows.filter(row=>row.code==='sitemap-excluded').length,6);
  assert.equal(r.rows.find(row=>row.code==='sitemap-missing')?.path,'/visit');
  assert.equal(r.rows.find(row=>row.code==='sitemap-duplicate')?.field,'urlset/url[2]/loc');
  assert.equal(r.rows.find(row=>row.code==='robots-block' && row.path==='/hide')?.field,'line[2]');
  assert.ok(!r.rows.some(row=>row.code==='robots-block' && row.path==='/visit'));
  assert.equal(r.rows.find(row=>row.code==='robots-sitemap')?.field,'line[4]');
  assert.doesNotMatch(JSON.stringify(r),/SECRET|other\.invalid/);
});
test('unsupported policy and XML yield explicit coverage warnings without fetching entities',async()=>{
  for (const sitemap of ['<urlset/>','<!DOCTYPE x SYSTEM "https://other.invalid/SECRET">'+map('/'),'<urlset>']) {
    const {source,pin,run}=fixture();
    source.outputs.sitemap=sitemap;
    source.outputs.robots='User-agent: *\nDisallow: /*';
    pin();
    const r=await run();
    assert.ok(r.status==='ok');
    assert.ok(r.rows.some(row=>row.code==='sitemap-format'));
    assert.ok(r.rows.some(row=>row.code==='robots-profile'));
    assert.ok(!r.rows.some(row=>row.code==='sitemap-missing'||row.code==='robots-block'));
  }
});
test('private approval never offers a public listing and still needs a generic exclusion',async()=>{
  const {source,pin,run}=fixture();
  source.copy.inventory.access='private';
  pin();
  const r=await run();
  assert.ok(r.status==='ok' && r.eligible===0);
  assert.equal(r.rows.filter(row=>row.code==='sitemap-excluded').length,2);
  assert.ok(r.rows.some(row=>row.code==='noindex-absent' && row.path==='/header'));
  assert.ok(!r.rows.some(row=>row.code==='sitemap-missing'));
});
test('stale artifacts, unauthorized history, excessive input and lost access return no evidence',async()=>{
  for (const mode of ['approval','bundle','release','large','drift','withdraw','missing','blocks']) {
    const {source,run,tx,receipts}=fixture(mode==='blocks'?block(event).repeat(33):undefined);
    if (mode==='approval') source.copy.activation.approved=null;
    if (mode==='bundle') source.outputs.bundle=sha256('stale');
    if (mode==='release') source.outputs.releaseId='p-3';
    if (mode==='large') source.outputs.robots='x'.repeat(65537);
    if (mode==='drift') source.outputs.sitemap=null;
    if (mode==='missing') source.outputs.responses.pop();
    if (mode==='withdraw') tx.parse=async()=>{source.sponsor='other';throw Error('PRIVATE');};
    assert.deepEqual(await run(),{status:mode==='blocks'?'incomplete':'denied'},mode);
    assert.equal(receipts.length,0);
  }
});
test('closed read and scoped pagination cannot select another topic or stage with a saved cursor',async()=>{
  const {input,run}=fixture();
  assert.equal(service.decode({...input,url:origin}),undefined);
  assert.equal(service.decode({...input,[Symbol()]:true}),undefined);
  const first=await run({limit:1});
  assert.ok(first.status==='ok' && first.next);
  assert.equal((await run({limit:1,cursor:first.next})).status,'ok');
  assert.equal((await run({limit:1,cursor:first.next,topic:'links'})).status,'invalid-cursor');
  assert.equal((await run({stage:'test'})).status,'denied');
});
const registry = new URL('../../../internal/operations/registration.mts',import.meta.url);
test('one central bound suggestions read serves human and agent, candidate-only rights never widen',
  {skip:!existsSync(registry) && 'needs central registry overlay'},async()=>{
  const {registeredService,resourceInventory,inventory:catalogueInventory} = await import(registry.href);
  const {tx,scope,input,receipts} = fixture();
  const bound = registeredService(operation,service);
  assert.equal(bound.descriptor.fingerprint,'8584f52e0dce1f9cd8372684d4b7774a4f38dae801b16d796eade01640f7a2a2');
  const inventory = resourceInventory([technicalOperation,operation]);
  const grant = inventory.review(scope,'granular',[bound.descriptor],100);
  assert.ok(grant);
  let saved = grant, now = 1, allowed = true, revoke = false;
  const hold = async(run:(context:object)=>Promise<unknown>)=>{
    const start = receipts.length;
    try {
      return await run({scope,saved,now:()=>now,allowed:async(d:typeof bound.descriptor)=>allowed && d.fingerprint===bound.descriptor.fingerprint,
        transaction:{...tx,record:async(e:Parameters<typeof tx.record>[0])=>{await tx.record(e); if (revoke) allowed=false;}}});
    } catch (error) { receipts.length=start; throw error; }
  };
  const session = suggestionSession({discover:()=>bound.discover(hold),call:body=>bound.call(hold,body)});
  const rpc = async(method:string,params:object)=>JSON.parse((await session.line(JSON.stringify({jsonrpc:'2.0',id:1,method,params})))!).result;
  const call = (name='seo_technical_suggest_v1')=>rpc('tools/call',{name,arguments:input});
  assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'})).protocolVersion,'2025-11-25');
  assert.equal((await rpc('tools/list',{})).tools[0].name,bound.descriptor.name);
  const human = await session.human(input);
  assert.ok('rows' in human);
  const agent = (await call()).structuredContent;
  assert.deepEqual({...agent,receipt:human.receipt},human);
  assert.notEqual(agent.receipt,human.receipt);
  const onlyAudit = resourceInventory([technicalOperation]);
  saved = onlyAudit.review(scope,'full',catalogueInventory([technicalOperation]).descriptors,100);
  assert.ok(saved);
  assert.deepEqual((await rpc('tools/list',{})).tools,[]);
  assert.deepEqual(await call(),await call('unknown'));
  saved = grant;
  now = 100;
  assert.equal((await call()).isError,true);
  now = 1;
  revoke = true;
  assert.equal((await call()).isError,true);
  assert.equal(receipts.length,2);
});
