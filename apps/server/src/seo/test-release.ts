import {isDeepStrictEqual as same} from 'node:util';
import {readDelivery} from '../../../../internal/publishing/delivery.ts';
import {approvedPagesBinding,type PageParser} from './approved-pages.ts';
import {readApprovedHtml} from './approved-page-html.ts';
import {releaseStagePolicy,type PagesHost} from './approved-pages-store.ts';
import {seoContracts} from './release-opportunities.ts';
import type {SeoApproval,SeoReview} from './installed-seo.ts';

// The supervisor supplies a local trusted browser, never a URL, page or caller script.
type Context={
  route(glob:string,block:(route:{abort():Promise<unknown>})=>Promise<void>):Promise<unknown>;
  newPage():Promise<{setContent(text:string):Promise<unknown>;
    evaluate(fn:typeof readApprovedHtml,input:string):ReturnType<PageParser>}>;
  close():Promise<unknown>;
};
type Browser={newContext(options:{offline:true;serviceWorkers:'block';acceptDownloads:false}):Promise<Context>};
export async function detachedPages(browser:Browser,signal:AbortSignal){
  signal.throwIfAborted();
  const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
  let blocked=false,closing:Promise<unknown>|undefined;
  const close=()=>{
    signal.removeEventListener('abort',lost);
    return closing??=context.close();
  };
  function lost(){void close().catch(()=>{});}
  signal.addEventListener('abort',lost,{once:true});
  function current(){if(signal.aborted||blocked||closing)throw Error('Offline parser unavailable');}
  try{
    current();
    await context.route('**/*',async route=>{blocked=true;await route.abort();});
    const page=await context.newPage();
    await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
    current();
    const parse:PageParser=async html=>{
      current();
      if(Buffer.byteLength(html)>262144)throw Error('Page too large');
      const result=await page.evaluate(readApprovedHtml,html);
      current();
      return result;
    };
    return {parse,close};
  }catch(error){await close();throw error;}
}

type Mapping=NonNullable<SeoApproval['mapping']>;
type Proof={installation:string;site:string;release:string;bundle:string;candidate:string;digest:string};
type Rows=ReadonlyArray<Mapping>;
export interface TestRelease {
  installation:string;site:string;folder:string;
  access:Pick<PagesHost,'clear'|'authorize'|'record'>;
  // Only approved content ownership joined to current editable schema, held
  // under this management transaction. Never infer field IDs from a URL.
  mappings(value:Parameters<SeoReview>[0],proof:Readonly<Proof>):Promise<Rows>;
}
export function mappedField(rows:Rows,selection?:{path:string;field:string}){
  const valid=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(v) &&
    !['prototype','constructor','__proto__'].includes(v);
  const eligible=rows.filter(row=>{
    if(selection && (row.path!==selection.path || row.field!==selection.field))return false;
    return [row.draft,row.route,row.column,row.modeColumn].every(valid) &&
      row.column!==row.modeColumn && ['title','description'].includes(row.field) &&
      rows.every(other=>other.path!==row.path || (other.route===row.route&&other.draft===row.draft)) &&
      rows.filter(other=>other.path===row.path&&other.field===row.field).length===1;
  });
  return eligible.length?structuredClone(eligible[0]!):undefined;
}

export function reviewTestRelease(source:TestRelease,parse:PageParser,signal:AbortSignal):SeoReview {
  const {installation,site,folder}=source;
  const delivery=readDelivery(folder);
  const stage=()=>releaseStagePolicy(folder);
  return async (v,p,d,input)=>{
    if(signal.aborted || p.installation!==installation || p.site!==site ||
       p.workspace!=='main'||p.stage!=='test')return;
    const served=await stage(),live=await delivery.live();
    if(served?.id!=='test'||served.access!=='private'||served.search!==false||!live?.approved)return;
    const {approved,format,generation,bundle,releaseId:release}=live;
    if(input && (input.installation!==installation||input.site!==site||input.stage!=='test'||
      input.destination!=='test'||input.workspace!=='main'||input.release!==release))return;
    const origin=await v('SELECT url FROM releases.destinations WHERE site=$1 AND id=$2 FOR SHARE',[site,'test']);
    if(!origin)return;
    const {candidateId,digest}=approved;
    const manifest=await delivery.manifest(bundle);
    const pin=approvedPagesBinding({activation:{format,generation,bundle,releaseId:release,approved},
      inventory:{target:{installation,site,workspace:'main',stage:'test',destination:'test',candidateId,digest},
        origin,policy:Number(approved.policy.slice(1)),access:served.access,search:served.search,manifest,redirects:[]},
      completeAccess:true,files:new Map()});
    if(!pin)return;
    const metadata=d.id===seoContracts.edit.binding.id || d.id===seoContracts.inspect.binding.id;
    const proof=Object.freeze({installation,site,release,bundle,candidate:candidateId,digest});
    const select=async()=>{
      const rows=await source.mappings(v,proof);
      const target=input && 'path' in input && 'field' in input && typeof input.field==='string' ?
        {path:input.path,field:input.field}:undefined;
      if(input && !target)return;
      const match=mappedField(rows,target);
      if(match && manifest.pages.filter(page=>page.path===match.path).length===1)return match;
    };
    const mapping=metadata?await select():undefined;
    if(metadata&&!mapping)return;
    return {release,pin,...(mapping?{mapping}:{}),
      async fields(){
        const rows=await source.mappings(v,proof);
        return rows.filter(row=>same(mappedField(rows,row),row) &&
          manifest.pages.filter(page=>page.path===row.path).length===1);
      },
      host:{delivery:{stage,live:delivery.live,manifest:delivery.manifest},parse,
        authorize:(...args)=>source.access.authorize(...args),clear:(...args)=>source.access.clear(...args),
        record:(...args)=>source.access.record(...args)},
      async current(){return !signal.aborted && same(await stage(),served) && same(await delivery.live(),live) &&
        (!metadata || same(await select(),mapping)) && !signal.aborted;}};
  };
}
