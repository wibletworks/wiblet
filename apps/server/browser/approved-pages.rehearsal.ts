import { test,before,after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { digestOf,sha256 } from '../../../internal/publishing/delivery.ts';
import { readAll } from '../src/releases/findings.ts';
import { readApprovedHtml } from '../src/seo/approved-page-html.ts';
import { approvedPagesBinding,type ApprovedPagesSource,type PageParser } from '../src/seo/approved-pages.ts';
import { approvedPagesOperation as operation,approvedPagesService as service,approvedPagesReaders,
  approvedPagesTool,approvedPagesHttp,type PagesInput,type PagesTransaction } from '../src/seo/approved-pages-contract.ts';

const from=process.env.WIBLET_PLAYWRIGHT;
if (!from) throw Error('Set WIBLET_PLAYWRIGHT to a folder containing Playwright.');
const {chromium}=createRequire(join(from,'package.json'))('playwright');
let browser:any, parse:PageParser, requests=0;
before(async()=>{
  browser=await chromium.launch({executablePath:process.env.WIBLET_AUDIT_CHROMIUM});
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
  await context.route('**/*',(route:{abort():Promise<void>})=>{ requests++; return route.abort(); });
  const page=await context.newPage();
  await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
  parse=html=>page.evaluate(readApprovedHtml,html);
});
after(async()=>{ await browser?.close(); assert.equal(requests,0); });

const origin='https://gallery.invalid';
const site={installation:'local',site:'gallery',workspace:'main',stage:'test',destination:'test'} as const;
function fixture() {
  const files=new Map<string,string>();
  function page(path:string,title:string,extra:string,body:string) {
    const html='<!doctype html><html><head><title>'+title+'</title><meta name="description" content="Explore '+path+'">'+
      '<link rel="canonical" href="'+origin+path+'">'+extra+'</head><body>'+body+'</body></html>';
    const file=sha256(html);
    files.set(file,html);
    return {path,label:'Page '+path,file};
  }
  const pages=[page('/','Art &amp; Music','','<a href="/visit">Visit</a><a href="/visit">Again</a><a href="/SECRET?q=1">Lost</a>'),
    page('/visit','Visit','<meta name="robots" content="noindex">','<a href="/hall">Hall</a><a href="#">Here</a>'),
    page('/hall','Hall','','<a href="/">Back</a>'),page('/island','HALL','','<img><a href="/island">Loop</a>')];
  const manifest={format:1 as const,pages,media:[],content:sha256('content'),design:sha256('theme'),missing:sha256('missing')};
  const candidateId='c-8', digest='sha256:'+sha256('candidate');
  const copy:ApprovedPagesSource={
    activation:{format:1,generation:4,releaseId:'t-4',bundle:digestOf(manifest),approved:{candidateId,digest,approval:'51',policy:'p2'}},
    inventory:{target:{...site,candidateId,digest},origin,access:'private',search:false,policy:2,manifest,redirects:[]},
    completeAccess:true,files};
  const source={copy,actor:'reader',sponsor:'owner',metadataAccess:true as const,approvedHistory:true as const,epoch:'epoch1'};
  const scope={...site,agent:'reader',sponsor:'owner',resource:'t-4',source:{kind:'core',revision:operation.revision},
    restrictions:approvedPagesBinding(copy)!};
  const input:PagesInput={...site,release:'t-4',cursor:null,limit:20};
  const receipts:unknown[]=[];
  const tx:PagesTransaction={current:async()=>source,parse:html=>parse(html),record:async e=>{receipts.push(e);}};
  const pin=()=>{ copy.activation.bundle=digestOf(manifest); scope.restrictions=approvedPagesBinding(copy)!; };
  const run=(extra:Partial<PagesInput>={})=>service.run(tx,scope,service.decode({...input,...extra})!);
  const replace=(html:string)=>{
    const file=sha256(html);
    files.set(file,html);
    pages[0]!.file=file;
    pin();
  };
  return {files,source,scope,input,tx,receipts,run,copy,replace,pin};
}

test('complete release pages preserve case, listing, incoming counts and Home depth across cursors',async()=>{
  const {run,receipts}=fixture();
  const a=await run({limit:2});
  assert.ok(a.status==='ok' && a.next);
  const b=await run({limit:2,cursor:a.next});
  assert.ok(b.status==='ok' && b.next===null);
  const all=[...a.pages,...b.pages];
  assert.deepEqual(a.serving,{releaseId:'t-4',generation:4});
  assert.deepEqual(a.counts,b.counts);
  assert.deepEqual(all.map(p=>p.path),['/','/visit','/hall','/island']);
  assert.deepEqual(all.map(p=>p.depth),[0,1,2,null]);
  assert.deepEqual(all.map(p=>p.links),[1,1,1,0]);
  assert.equal(a.counts.listing.private,4);
  assert.equal(a.counts.pages,4);
  assert.equal(a.counts.broken,1);
  assert.equal(a.counts.unreachable,1);
  assert.equal(all[0]!.title,'Art & Music');
  assert.equal(all[1]!.description,'Explore /visit');
  assert.equal(all[1]!.address,origin+'/visit');
  assert.equal(all[1]!.preferred,origin+'/visit');
  assert.equal(all[1]!.hidden,true);
  assert.deepEqual(all[0]!.outgoing,['/visit']);
  assert.ok(all[3]!.findings.includes('unreachable') && all[2]!.findings.includes('title-duplicate'));
  assert.doesNotMatch(JSON.stringify([a,b,receipts]),/SECRET|epoch1|approval|<html/);
  assert.deepEqual(await run({limit:3,cursor:a.next}),{status:'invalid-cursor'});
});
test('all 601 routes remain addressable past the former audit cap with a stable release cursor',async()=>{
  const {copy,run,files,pin}=fixture();
  const html='<title>Shared</title><a href="/">Home</a>', file=sha256(html);
  files.set(file,html);
  copy.inventory.manifest.pages=Array.from({length:601},(_,i)=>({path:i?'/p'+i:'/',label:'Page '+i,file}));
  pin();
  const first=await run();
  assert.ok(first.status==='ok' && first.next);
  assert.equal(first.counts.pages,601);
  assert.equal(first.pages[0]!.links,600);
  const paths=first.pages.map(p=>p.path);
  let cursor:string|null=first.next;
  while (cursor) {
    const next=await run({cursor});
    assert.ok(next.status==='ok' && next.pages.length && paths.length<601);
    paths.push(...next.pages.map(p=>p.path));
    cursor=next.next;
  }
  assert.deepEqual(paths,copy.inventory.manifest.pages.map(p=>p.path));
  copy.inventory.manifest.pages.reverse();
  pin();
  assert.deepEqual(await run({cursor:first.next}),{status:'invalid-cursor'});
});
test('an explicit local Test origin is scoped to Test and never inferred from the request',async()=>{
  const {copy,run,pin}=fixture();
  copy.inventory.origin='http://127.0.0.1:4324';
  pin();
  const result=await run();
  assert.ok(result.status==='ok');
  assert.equal(result.pages[0]!.address,'http://127.0.0.1:4324/');
  assert.deepEqual(result.pages[0]!.outgoing,['/visit']);
  assert.equal(result.pages[0]!.preferred,null);
  copy.inventory.target.stage='production';
  copy.inventory.target.destination='production';
  copy.activation.releaseId='p-4';
  assert.equal(approvedPagesBinding(copy),undefined);
});
test('initial HTML only, duplicate fields and unknown preferred addresses are withheld',async()=>{
  const {copy,replace,run}=fixture();
  copy.inventory.access='open';
  copy.inventory.search=true;
  replace('<head><title>A</title><title>Other</title><meta name="robots" content="max-image-preview: none">'+
    '<link rel="canonical" href="https://other.invalid/SECRET"><script type="application/ld+json">{</script></head>'+
    '<body><template><a href="/island">Ignore</a></template><script>throw Error("SECRET")</script></body>');
  const r=await run();
  assert.ok(r.status==='ok');
  const home=r.pages[0]!;
  assert.equal(home.preferred,null);
  assert.equal(home.title,null);
  assert.equal(home.listing,'no-block-observed');
  assert.equal(r.pages[1]!.listing,'noindex');
  assert.equal(home.invalidJson,1);
  assert.deepEqual(home.outgoing,[]);
  assert.doesNotMatch(JSON.stringify(r),/SECRET|other.invalid/);
});
test('deny missing or stale approvals, principal, metadata, release and stage mismatch before parsing',async()=>{
  for (const mode of ['actor','sponsor','stage','history','metadata','site','generation','approval','policy','grant','resource']) {
    const {source,scope,copy,run,tx,receipts}=fixture();
    const a=copy.activation;
    if (mode==='actor') source.actor='other';
    if (mode==='sponsor') source.sponsor='other';
    if (mode==='stage') copy.inventory.target.stage='production';
    if (mode==='history') Object.assign(source,{approvedHistory:false});
    if (mode==='metadata') Object.assign(source,{metadataAccess:false});
    if (mode==='site') Object.assign(scope,{site:'other'});
    if (mode==='generation') a.generation++;
    if (mode==='approval') a.approved=null;
    if (mode==='policy') copy.inventory.policy++;
    if (mode==='grant') scope.source.revision=sha256('old');
    if (mode==='resource') scope.resource='t-3';
    let parsed=0;
    tx.parse=async html=>{parsed++;return parse(html);};
    assert.deepEqual(await run(),{status:'denied'},mode);
    assert.equal(parsed+receipts.length,0);
  }
});
test('closed inputs reject hidden fields and requests cannot supply a source, actor or external URL',()=>{
  const {input}=fixture();
  for (const bad of [{...input,actor:'owner'},{...input,url:origin},{...input,limit:21},{...input,[Symbol()]:true},
    Object.create(input),Object.defineProperty({...input},'extra',{value:1}),{...input,destination:'production'}])
    assert.equal(service.decode(bad),undefined);
});
test('incomplete material never yields partial results, and withdrawal masks parser failure',async()=>{
  for (const mode of ['file','limit','base','withdraw','too-many']) {
    const {source,files,replace,tx,run,copy,pin,receipts}=fixture();
    if (mode==='file') files.clear();
    if (mode==='limit') replace('x'.repeat(262145));
    if (mode==='base') replace('<base href="/">');
    if (mode==='withdraw') tx.parse=async()=>{source.epoch='other';throw Error('PRIVATE');};
    if (mode==='too-many') {copy.inventory.manifest.pages=Array(1001).fill(copy.inventory.manifest.pages[0]);pin();}
    assert.deepEqual(await run(),{status:['withdraw','too-many'].includes(mode)?'denied':'incomplete'},mode);
    assert.equal(receipts.length,0);
  }
});
test('a change during receipt creation aborts the hold',async()=>{
  const {tx,run,source}=fixture();
  tx.record=async()=>{source.sponsor='other';};
  await assert.rejects(run(),/Discard page read/);
});

const patch=new URL('../src/releases/seo.ts',import.meta.url);
test('Claude first slice and the dedicated page list agree on the supported common fields',
  {skip:!existsSync(patch) && 'requires exact first-slice projection'},async()=>{
    const {report}=await import(patch.href);
    const {run,files,copy}=fixture();
    const r=await run();
    assert.ok(r.status==='ok');
    const said=await readAll([...files.keys()],async hashes=>Object.fromEntries(hashes.map(h=>[h,Buffer.from(files.get(h)!).toString('base64')])));
    const old=report(copy.inventory.manifest,said,{destination:{id:'test',url:origin,label:'Test'},serving:r.serving,
      since:'2026-12-26T00:00:00Z',at:'2026-12-26T01:00:00Z',listed:'private'});
    assert.deepEqual(r.pages.map(({path,label,title,description,preferred,hidden,links})=>
      ({path,label,title,description,preferred,hidden,links})),old.pages);
  });

const central=new URL('../../../internal/operations/registration.mts',import.meta.url);
test('central registry enforces separate exact authority for the HTTP and MCP projections',
  {skip:!existsSync(central) && 'requires central registry projection'},async()=>{
    const {registeredService,resourceInventory,inventory}=await import(central.href);
    const technicalOperation=(await import('../src/seo/release-opportunities.ts')).seoContracts.audit.binding;
    const {input,tx,scope,receipts}=fixture();
    const bound=registeredService(operation,service);
    assert.equal(bound.descriptor.name,approvedPagesTool.name);
    assert.equal(bound.descriptor.fingerprint,'67ef3a141672ea32414027248734e03d13a5db7934ad74c078a2bc39cba03367');
    assert.deepEqual(approvedPagesTool.inputSchema,approvedPagesHttp.inputSchema);
    let grant=resourceInventory([operation]).review(scope,'granular',[bound.descriptor],500);
    assert.ok(grant);
    let active=true, revoke=false, now=1;
    const hold=async(run:(ctx:object)=>Promise<unknown>)=>{
      const start=receipts.length;
      try {
        return await run({scope,saved:grant,now:()=>now,allowed:async(d:typeof bound.descriptor)=>active && d.fingerprint===bound.descriptor.fingerprint,
          transaction:{...tx,record:async(e:Parameters<typeof tx.record>[0])=>{await tx.record(e); if (revoke) active=false;}}});
      } catch (error) {receipts.length=start;throw error;}
    };
    const read=approvedPagesReaders({call:body=>bound.call(hold,body)});
    const h=await read.http(input),m=await read.mcp(input);
    assert.ok('pages' in h && m.structuredContent);
    assert.deepEqual({...m.structuredContent,receipt:h.receipt},h);
    now=500;
    assert.equal((await read.http(input)).status,'denied');
    now=1;
    revoke=true;
    assert.equal((await read.mcp(input)).isError,true);
    assert.equal(receipts.length,2);
    active=true;
    grant=resourceInventory([technicalOperation]).review(scope,'full',inventory([technicalOperation]).descriptors,500);
    assert.ok(grant);
    assert.equal((await read.http(input)).status,'denied');
    assert.equal((await read.mcp(input)).isError,true);
  });
