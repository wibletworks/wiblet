import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { digestOf,sha256 } from '../../../internal/publishing/delivery.ts';
import { inspectDocument } from '../src/seo/technical-dom.ts';
import type { Inventory,Parser } from '../src/seo/technical.ts';
import { technicalOperation } from '../src/seo/technical-service.ts';
import { pairBinding,type ApprovedCopy } from '../src/seo/release-comparison.ts';
import { comparisonOperation as operation,comparisonService as service,comparisonSession,
  type ComparisonTransaction,type ComparisonInput } from '../src/seo/release-comparison-service.ts';

const from = process.env.WIBLET_PLAYWRIGHT;
if (!from) throw Error('Set WIBLET_PLAYWRIGHT to the isolated Playwright folder.');
const { chromium } = createRequire(join(from,'package.json'))('playwright');
let browser: any, parse: Parser;
const attempts:string[] = [];
before(async () => {
  browser = await chromium.launch({ executablePath:process.env.WIBLET_AUDIT_CHROMIUM });
  const context = await browser.newContext({ offline:true,serviceWorkers:'block',acceptDownloads:false });
  await context.route('**/*',(route:{abort():Promise<void>}) => { attempts.push('blocked'); return route.abort(); });
  const page = await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
  parse = html => page.evaluate(inspectDocument,html);
});
after(async () => { await browser?.close(); assert.deepEqual(attempts,[]); });

const place = {installation:'local',site:'gallery',workspace:'main',stage:'test',destination:'test'} as const;
function release(generation:number):ApprovedCopy {
  const old = generation===3;
  const files = new Map<string,string>();
  function page(path:string,title:string,body:string) {
    const html = '<!doctype html><html lang="en"><head><title>'+title+'</title></head><body><h1>Gallery</h1>'+body+'</body></html>';
    const file = sha256(html);
    files.set(file,html);
    return {file,path,label:'PRIVATE'};
  }
  const home = page('/','Home','<a href="/visit">Visit</a>'+ (old ? '<img><img>' : '<img><a href="/SECRET">Missing</a>'));
  const visit = page('/visit',old ? '' : 'Visit',old ? '<img>' : '<img><img>');
  const pages = old ? [home,visit,page('/old','','')] : [visit,home];
  const candidateId = 'c-'+generation, digest = 'sha256:'+sha256(candidateId);
  const inventory:Inventory = {target:{...place,candidateId,digest},origin:'https://gallery.invalid',policy:2,
    access:'private',search:false,manifest:{format:1,pages,media:[],missing:sha256('404'),design:sha256('theme'),content:sha256('content')},
    redirects:old ? [] : [{from:'/legacy',to:'/legacy',status:301}]};
  return {inventory,files,completeAccess:true,activation:{format:1,generation,releaseId:'t-'+generation,bundle:digestOf(inventory.manifest),
    approved:{candidateId,digest,policy:'p2',approval:'SECRET-approval'}}};
}
function fixture() {
  const pair = {before:release(3),after:release(4),actor:'author',sponsor:'owner'};
  const scope = {...place,agent:pair.actor,sponsor:pair.sponsor,resource:'t-4',source:{kind:'core',revision:operation.revision},
    restrictions:pairBinding(pair)};
  const input:ComparisonInput = {...place,before:'t-3',after:'t-4',change:'all',area:'all',priority:'all',path:null,limit:50,cursor:null};
  const receipts:unknown[] = [];
  const tx:ComparisonTransaction = {pair:async()=>pair,parse:html=>parse(html),record:async e=>{ receipts.push(e); }};
  const run = (extra:Partial<ComparisonInput>={}) => service.run(tx,scope,service.decode({...input,...extra})!);
  return {tx,pair,scope,input,run,receipts};
}

test('actionable comparison distinguishes fixes, lost routes, regressions and changed counts',async()=>{
  const {run} = fixture();
  const r = await run();
  assert.ok(r.status==='ok');
  assert.deepEqual([r.summary.pagesBefore,r.summary.pagesAfter,r.summary.highOpen],[3,2,2]);
  assert.equal(r.rows[0]?.priority,'high');
  assert.equal(r.rows[0]?.change,'new');
  const find = (code:string,path:string)=>r.rows.find(row=>row.code===code && row.path===path);
  assert.equal(find('title-missing','/visit')?.change,'cleared');
  assert.equal(find('title-missing','/old')?.change,'removed');
  assert.equal(find('description-absent','/')?.change,'persistent');
  assert.equal(find('redirect-loop','/legacy')?.area,'redirects');
  assert.equal(find('image-alt','/')?.change,'improved');
  assert.equal(find('image-alt','/visit')?.change,'worse');
  assert.equal(find('image-alt','/visit')?.afterCount,2);
  assert.ok(r.rows.every(row=>row.advice.length));
  assert.doesNotMatch(JSON.stringify(r),/SECRET|PRIVATE|<img|candidateId|approval|gallery.invalid/);
});
test('filters preserve global totals and isolate cursors to one exact selection',async()=>{
  const {run} = fixture();
  const first = await run({limit:1});
  assert.ok(first.status==='ok' && first.next);
  const second = await run({limit:1,cursor:first.next});
  assert.ok(second.status==='ok');
  assert.notDeepEqual(first.rows,second.rows);
  const filtered = await run({change:'worse',area:'accessibility',priority:'medium',path:'/visit'});
  assert.ok(filtered.status==='ok');
  assert.deepEqual(filtered.summary,first.summary);
  assert.equal(filtered.total,1);
  for (const change of [{limit:2},{path:'/'},{priority:'high'},{area:'links'},{change:'new'}] as const) {
    assert.equal((await run({limit:1,cursor:first.next,...change})).status,'invalid-cursor');
  }
});
test('identical absolute links across approved origins never imply repairs or new failures',async()=>{
  for (const scenario of ['outbound','inbound','policy-only']) {
    const {pair,scope,run} = fixture();
    const html = '<a href="https://old.invalid/missing">Missing</a><a href="https://old.invalid/go">Visit</a>';
    const file = sha256(html);
    for (const copy of [pair.before,pair.after]) {
      const {inventory:s,activation:a} = copy;
      const external = scenario==='outbound' && copy===pair.after || scenario==='inbound' && copy===pair.before;
      s.origin = external ? 'https://new.invalid' : 'https://old.invalid';
      s.redirects = [{from:'/go',to:'/visit',status:301}];
      s.manifest.pages = [{path:'/',label:'Home',file},{path:'/visit',label:'Visit',file:sha256('Visit')}];
      copy.files = new Map([[file,html],[sha256('Visit'),'Visit']]);
      a.bundle = digestOf(s.manifest);
    }
    if (scenario==='policy-only') {
      pair.after.inventory.policy++;
      pair.after.activation.approved!.policy = 'p3';
    }
    scope.restrictions = pairBinding(pair);
    const result = await run({area:'links'});
    assert.ok(result.status==='ok' && result.summary.policyChanged);
    const codes = result.rows.map(r=>r.code).sort();
    if (scenario==='policy-only') {
      assert.deepEqual(codes,['link-missing','link-redirect']);
      assert.ok(result.rows.every(r=>r.change==='persistent'));
    } else {
      assert.deepEqual(codes,['link-missing','link-redirect','unreachable']);
      assert.ok(result.rows.every(r=>r.change==='unverified'));
      assert.equal(result.summary.counts.unverified,5); // Three links plus both absent canonicals in the global summary.
      const cleared = await run({area:'links',change:'cleared'});
      assert.ok(cleared.status==='ok' && cleared.total===0);
      assert.doesNotMatch(JSON.stringify(result),/old\.invalid|new\.invalid/);
    }
  }
});
test('lost Home coverage never promotes a vanished reachability finding to a fix',async()=>{
  const {run,pair,scope} = fixture();
  const m = pair.after.inventory.manifest;
  m.pages = [...pair.before.inventory.manifest.pages.filter(p=>p.path!=='/')];
  pair.after.files = pair.before.files;
  pair.after.activation.bundle = digestOf(m);
  scope.restrictions = pairBinding(pair);
  const result = await run({change:'unverified'});
  assert.ok(result.status==='ok' && result.summary.homeChanged);
  assert.ok(result.rows.some(r=>r.path==='/old' && r.code==='unreachable'));
});
test('closed selection and both approved snapshots are required, even with a fresh restriction digest',async()=>{
  const {input} = fixture();
  for (const bad of [{...input,limit:51},{...input,priority:'urgent'},{...input,path:'/a?ticket'},Object.create(input),
    {...input,actor:'owner'},{...input,[Symbol()]:true},Object.defineProperty({...input},'hidden',{value:1})]) {
    assert.equal(service.decode(bad),undefined);
  }
  for (const mode of ['stage','hidden','site','approval','candidate','bundle','generation','policy','sponsor','drift']) {
    const {pair,scope,run,receipts} = fixture();
    const a = pair.before.activation;
    if (mode==='stage') pair.after.inventory.target.stage='production';
    if (mode==='hidden') Object.assign(pair.before,{completeAccess:false});
    if (mode==='site') pair.before.inventory.target.site='other';
    if (mode==='approval') a.approved=null;
    if (mode==='candidate') a.approved!.digest='sha256:'+sha256('other');
    if (mode==='bundle') a.bundle=sha256('different');
    if (mode==='generation') a.generation=4;
    if (mode==='policy') pair.after.inventory.policy++;
    if (mode==='sponsor') pair.sponsor='other';
    if (mode==='drift') pair.after.inventory.redirects=[];
    else scope.restrictions=pairBinding(pair);
    assert.equal((await run()).status,'denied',mode);
    assert.equal(receipts.length,0);
  }
});
test('after a parser failure check both current rights before disclosing even incomplete coverage',async()=>{
  for (const withdraw of [true,false]) {
    const {tx,pair,run,receipts} = fixture();
    tx.parse = async()=>{ if (withdraw) pair.actor='other'; throw Error('PRIVATE'); };
    assert.equal((await run()).status,withdraw?'denied':'incomplete');
    assert.equal(receipts.length,0);
  }
});
const registry = new URL('../../../internal/operations/registration.mts',import.meta.url);
test('one central bound comparison serves human and agent, candidate-only rights never widen',
  {skip:!existsSync(registry) && 'needs central registry overlay'},async()=>{
  const {registeredService,resourceInventory,inventory:catalogueInventory} = await import(registry.href);
  const {tx,scope,input,receipts} = fixture();
  const bound = registeredService(operation,service);
  assert.equal(bound.descriptor.fingerprint,'42d4504ba3faa5dc9a19869eb8326a882240172d61fb23c5e28b6643e9875ae5');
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
  const session = comparisonSession({discover:()=>bound.discover(hold),call:body=>bound.call(hold,body)});
  const rpc = async(method:string,params:object)=>JSON.parse((await session.line(JSON.stringify({jsonrpc:'2.0',id:1,method,params})))!).result;
  const call = (name='seo_technical_compare_v1')=>rpc('tools/call',{name,arguments:input});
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
