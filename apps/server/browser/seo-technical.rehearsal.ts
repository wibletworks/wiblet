import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { canonical,digestOf,readDelivery,sha256 } from '../../../internal/publishing/delivery.ts';
import { inspectDocument } from '../src/seo/technical-dom.ts';
import { binding,technicalReport,type Inventory,type Parser } from '../src/seo/technical.ts';
import { technicalSession,technicalOperation as operation,technicalService as service,type AuditTransaction } from '../src/seo/technical-service.ts';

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

function fixture() {
  const target = { installation:'local',site:'gallery',workspace:'main',stage:'test',destination:'test',
    candidateId:'c-1',digest:'sha256:'+sha256('copy') } as const;
  const origin = 'https://gallery.invalid';
  const files = new Map<string,string>();
  function page(path:string,head:string,body:string) {
    const html = '<!doctype html><html lang="en"><head>'+head+'</head><body>'+body+'</body></html>';
    const file = sha256(html);
    files.set(file,html);
    return { path,label:'HIDDEN',file };
  }
  const pages = [
    page('/','<title>PRIVATE &amp; One</title><meta name=description content="summary"><link rel="canonical" href="https://gallery.invalid/">'+
      '<script type="application/ld+json">{"@type":"Organization"}</script><script>throw Error("never")</script>',
      '<h1>Home</h1><h3>Visit</h3><a href="/old?ticket=SECRET">Go</a><a href="/lost-SECRET"></a>'+
      '<template><a href="/island">inert</a><img></template><a href="https://external.invalid">offsite</a><img alt="">'),
    page('/visit','<title> private &amp; ONE </title><meta name=description content=Summary><meta name=robots content="nofollow noindex">'+
      '<link rel=canonical href="https://other.invalid/SECRET"><script type="application/ld+json">{SECRET</script>',
      '<img><a href="/">Home</a>'),
    page('/island','<meta name=googlebot content=none><meta name=robots content="max-image-preview:none">','<a href="/island">self</a>'),
  ];
  const inventory:Inventory = { target,origin,access:'open',search:true,policy:1,
    manifest:{ format:1,pages,media:[],content:sha256('copy'),design:sha256('theme'),missing:sha256('404') },
    redirects:[{from:'/old',to:'/middle',status:301},{from:'/middle',to:'/visit',status:308},
      {from:'/loop',to:'/loop',status:302},{from:'/broken',to:'/missing-SECRET',status:307}] };
  const scope = { ...target,agent:'reader',sponsor:'owner',resource:target.candidateId,
    source:{kind:'core',revision:operation.revision} as const,restrictions:binding(inventory) };
  const input = { ...target,filter:'all',limit:50,cursor:null };
  const snapshot = { inventory,files,actor:scope.agent,sponsor:scope.sponsor,completeAccess:true as const };
  const receipts:unknown[] = [];
  const tx:AuditTransaction = { snapshot:async () => snapshot,parse:html=>parse(html),record:async e => { receipts.push(e); } };
  return { inventory,files,scope,input,snapshot,tx,receipts };
}
test('stored HTML and policy yield prioritized diagnostics, link depth and exact redirect evidence',async () => {
  const { inventory,files } = fixture();
  const rows = await technicalReport(inventory,files,parse);
  assert.equal(rows[0]?.priority,'high');
  assert.ok(rows.every(row=>row.kind==='finding' ? !!row.advice : row.advice===null));
  for (const code of ['heading-gap','link-name','link-missing','link-redirect','title-duplicate','description-duplicate',
    'heading-missing','image-alt','title-missing','jsonld-blocks','jsonld-invalid','canonical-invalid','redirect-loop',
    'redirect-missing','redirect-chain','unreachable','noindex','bot-restricted','no-block-observed']) {
    assert.ok(rows.some(r => r.code === code),code);
  }
  assert.deepEqual(rows.filter(r=>r.code==='unreachable').map(r=>r.path),['/island']);
  assert.equal(rows.find(r=>r.kind==='page' && r.path==='/visit')?.depth,1);
  assert.equal(rows.filter(r=>r.code==='image-alt').length,1);
  assert.equal(rows.find(r=>r.code==='bot-restricted')?.path,'/island');
  assert.equal(rows.find(r=>r.code==='301')?.related,'/middle');
  assert.doesNotMatch(JSON.stringify(rows),/HIDDEN|SECRET|PRIVATE|other\.invalid/);
});
test('verified stored release reads ignore draft state and reject damaged bytes before parsing',async () => {
  const root = await mkdtemp(join(tmpdir(),'wiblet-technical-'));
  try {
    const { inventory,files } = fixture();
    const digest = digestOf(inventory.manifest);
    await mkdir(join(root,'files'));
    await mkdir(join(root,'releases'));
    await writeFile(join(root,'releases',digest+'.json'),canonical(inventory.manifest));
    for (const [hash,html] of files) await writeFile(join(root,'files',hash),html);
    const reader = readDelivery(root);
    const read = async () => {
      const manifest = await reader.manifest(digest);
      const stored = new Map<string,string>();
      for (const p of manifest.pages) stored.set(p.file,(await reader.file(p.file)).toString('utf8'));
      return technicalReport({...inventory,manifest},stored,parse);
    };
    files.clear();
    const report = await read();
    assert.ok(report.some(row=>row.code==='title-duplicate'));
    await writeFile(join(root,'files',inventory.manifest.pages[0]!.file),'changed');
    await assert.rejects(read());
  } finally { await rm(root,{recursive:true,force:true}); }
});
test('stage access takes precedence, Home absence and redirect collision remain explicit',async () => {
  const { inventory,files } = fixture();
  inventory.manifest.pages.shift();
  inventory.redirects.push({from:'/visit',to:'/old',status:301});
  inventory.search = false;
  for (const access of ['open','private'] as const) {
    inventory.access = access;
    const rows = await technicalReport(inventory,files,parse);
    assert.ok(rows.some(r=>r.code === (access === 'private' ? 'private' : 'stage-excluded')));
    assert.ok(rows.some(r=>r.code === 'home-missing'));
    assert.ok(rows.some(r=>r.code === 'redirect-collision'));
    assert.ok(!rows.some(r=>r.code === 'unreachable' || r.code === 'no-block-observed'));
  }
});
test('large, ambiguous or changed inventories and unsupported HTML never yield partial output',async () => {
  for (const mode of ['hash','missing','duplicate','limit','origin','base','links','size']) {
    const { inventory,files } = fixture();
    const p = inventory.manifest.pages[0]!;
    if (mode === 'hash') files.set(p.file,'changed');
    if (mode === 'missing') files.delete(p.file);
    if (mode === 'duplicate') inventory.manifest.pages.push(p);
    if (mode === 'limit') inventory.manifest.pages = Array(201).fill(p);
    if (mode === 'origin') inventory.origin += '/';
    if (['base','links','size'].includes(mode)) {
      const html = mode === 'base' ? '<base href="/">' : mode === 'links' ? '<a href="/">a</a>'.repeat(501) : 'a'.repeat(262145);
      p.file = sha256(html);
      files.set(p.file,html);
    }
    await assert.rejects(technicalReport(inventory,files,parse),mode);
  }
});
test('selection, principal and cursor are bound to one immutable candidate and filter',async () => {
  const { tx,scope,input,snapshot,receipts } = fixture();
  const ask = { ...input,limit:2 };
  for (const bad of [{...ask,agent:'fake'},{...ask,limit:51},{...ask,[Symbol()]:true},Object.create(ask),
    Object.defineProperty({...ask},'extra',{value:false})]) assert.equal(service.decode(bad),undefined);
  const read = (value:unknown) => service.run(tx,scope,service.decode(value)!);
  const first = await read(ask);
  assert.ok(first.status==='ok' && first.next);
  const second = await read({...ask,cursor:first.next});
  assert.ok(second.status==='ok' && second.rows.length === 2);
  assert.notDeepEqual(first.rows,second.rows);
  assert.equal((await read({...ask,cursor:first.next,filter:'page'})).status,'invalid-cursor');
  assert.equal((await read({...ask,stage:'production'})).status,'denied');
  snapshot.sponsor = 'other';
  assert.equal((await read(ask)).status,'denied');
  snapshot.sponsor = scope.sponsor;
  snapshot.inventory.policy++;
  assert.equal((await read(ask)).status,'denied');
  assert.equal(receipts.length,2);
});

test('withdrawal during the browser read suppresses results and receipts',async () => {
  const { tx,input,scope,snapshot,receipts } = fixture();
  tx.parse = async html => {
    snapshot.actor = 'changed';
    return parse(html);
  };
  assert.deepEqual(await service.run(tx,scope,service.decode(input)!),{status:'denied'});
  assert.equal(receipts.length,0);
});

test('parser failure still checks current visibility before returning a status',async () => {
  for (const withdraw of [true,false]) {
    const { tx,input,scope,snapshot,receipts } = fixture();
    tx.parse = async () => {
      if (withdraw) Object.assign(snapshot,{completeAccess:false});
      throw Error('private parser detail');
    };
    assert.deepEqual(await service.run(tx,scope,service.decode(input)!),{status:withdraw ? 'denied' : 'incomplete'});
    assert.equal(receipts.length,0);
  }
});
test('unknown and hidden tool names have the same refusal, including malformed arguments',async () => {
  let calls = 0;
  const session = technicalSession({discover:async()=>undefined,call:async()=>{ calls++; return {status:'invalid'}; }});
  const call = (name:string) => session.line(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}}));
  const hidden = await call('seo_technical_audit_v1');
  assert.equal(hidden,await call('unknown'));
  assert.deepEqual(JSON.parse(JSON.parse(hidden!).result.content[0].text),{status:'denied'});
  assert.equal(calls,0);
});

// Main's seven-tool prototype does not include this registry. Exercise the actual central module on the combined tree.
const registry = new URL('../../../internal/operations/registration.mts',import.meta.url);
test('central registry under one synthetic hold returns identical human and MCP reports and rolls back withdrawal',
  { skip:!existsSync(registry) && 'requires the reviewed central registry overlay' },async () => {
  const { resourceInventory,registeredService } = await import(registry.href);
  const { tx,scope,input,snapshot,receipts } = fixture();
  const bound = registeredService(operation,service);
  const inventory = resourceInventory([operation]);
  const descriptor = bound.descriptor;
  assert.equal(descriptor.fingerprint,'1424770d4e0ae9f71bba55aa38060e897b45ce43542b52cf2bde79031962d115');
  const grant = inventory.review(scope,'granular',[descriptor],200);
  assert.ok(grant);
  let now = 1, live = true, saved = grant, withdraw = false, locked = false;
  const hold = async (run:(context:object)=>Promise<unknown>) => {
    assert.equal(locked,false);
    locked = true;
    const count = receipts.length;
    try {
      return await run({ transaction:{ ...tx,record:async (e:Parameters<typeof tx.record>[0])=>{
        assert.ok(locked);
        await tx.record(e);
        if (withdraw) live = false;
      } },scope,saved,now:()=>now,allowed:async (d:typeof descriptor)=>locked && live && d.fingerprint===descriptor.fingerprint });
    } catch (error) { receipts.length = count; throw error; }
    finally { locked = false; }
  };
  const session = technicalSession({discover:()=>bound.discover(hold),call:body=>bound.call(hold,body)});
  const rpc = async (method:string,params:object) => JSON.parse((await session.line(JSON.stringify({jsonrpc:'2.0',id:1,method,params})))!).result;
  const list = async () => (await rpc('tools/list',{})).tools;
  const call = async (args:object=input) => rpc('tools/call',{name:'seo_technical_audit_v1',arguments:args});
  assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25'})).protocolVersion,'2025-11-25');
  assert.equal((await list())[0].name,descriptor.name);
  const human = await session.human(input);
  assert.ok('rows' in human);
  const agent = (await call()).structuredContent;
  assert.deepEqual(agent.rows,human.rows);
  assert.equal(agent.total,human.total);
  assert.notEqual(agent.receipt,human.receipt);
  assert.equal((await call({...input,site:'elsewhere'})).isError,true);
  Object.assign(snapshot,{completeAccess:false});
  assert.equal((await call()).isError,true);
  Object.assign(snapshot,{completeAccess:true});
  saved = {...grant,pins:[]};
  assert.deepEqual(await list(),[]);
  assert.equal((await call()).isError,true);
  assert.deepEqual(await call(),await rpc('tools/call',{name:'unknown',arguments:input}));
  saved = grant;
  now = 200;
  assert.deepEqual(await list(),[]);
  assert.equal((await call()).isError,true);
  now = 1;
  withdraw = true;
  assert.equal((await call()).isError,true);
  assert.deepEqual(await list(),[]);
  assert.equal(receipts.length,2);
});
