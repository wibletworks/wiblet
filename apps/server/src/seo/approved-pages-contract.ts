import type { Serving } from '../../../admin/src/release-contracts.ts';
import { randomUUID } from 'node:crypto';
import { canonical,sha256 } from '../../../../internal/publishing/delivery.ts';
import { approvedPagesBinding,buildPages,issues,listings,type Site,type ApprovedPagesSource,type PageParser,type Page } from './approved-pages.ts';

const closed = (properties:Record<string,object>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const nullable = (schema:object)=>({anyOf:[schema,{type:'null'}]});
const id = {type:'string',pattern:'^[A-Za-z0-9._:-]{1,128}$'};
const stage = {enum:['dev','test','production']};
const release = {type:'string',pattern:'^[dtp]-[1-9][0-9]{0,15}$'};
const hash = {type:'string',pattern:'^[a-f0-9]{64}$'};
const location = {installation:id,site:id,workspace:{const:'main'},stage,destination:stage};
const cursor = nullable(hash), count = {type:'integer',minimum:0};
const inputSchema = closed({...location,release,limit:{type:'integer',minimum:1,maximum:20},cursor});
const path = {type:'string',maxLength:512}, address = {type:'string',maxLength:1024};
const text = nullable({type:'string',maxLength:8192});
const pageSchema = closed({path,label:{type:'string',maxLength:1024},address,title:text,description:text,preferred:nullable(address),hidden:{type:'boolean'},listing:{enum:listings},
  outgoing:{type:'array',items:path,maxItems:500},links:count,broken:count,depth:nullable(count),
  structured:count,invalidJson:count,imagesWithoutAlt:count,findings:{type:'array',items:{enum:issues}}});
const counts = closed({pages:count,links:count,broken:count,findings:count,affected:count,unreachable:nullable(count),
  listing:closed(Object.fromEntries(listings.map(s=>[s,count])))});
const outputSchema = {type:'object',oneOf:[closed({status:{enum:['denied','invalid-cursor','incomplete','invalid','unknown','unavailable']}}),
  closed({status:{const:'ok'},receipt:{type:'string',format:'uuid'},serving:closed({releaseId:release,generation:count}),stage,listed:{enum:['yes','off','private']},bundle:hash,policy:count,
    counts,pages:{type:'array',items:pageSchema,maxItems:20},next:cursor})]};
const revision = sha256(canonical(['approved-release-pages-1',inputSchema,outputSchema]));
export const approvedPagesOperation = {
  owner:'core',id:'seo.release.pages',major:1,revision,kind:'read',target:'stage',
  purpose:'Read all approved page addresses, metadata, local links and technical findings for one stage release.',
  input:'seo.release.pages.input.v1',output:'seo.release.pages.output.v1',errors:'seo.release.pages.errors.v1',
  inputSchema,outputSchema,checks:['current-authority','complete-metadata','approved-history','exact-stage'],
  preconditions:['immutable-release','verified-origin'],retry:'read',retention:'scoped audit receipt only',jobs:'none',
  preview:null,verify:'seo.release.pages',reverse:null,guide:'docs/architecture/12-approved-pages.md',
} as const;

export type PagesInput = Site & {release:string;limit:number;cursor:string|null};
export type PagesResult = {status:'denied'|'invalid-cursor'|'incomplete'} |
  {status:'ok';receipt:string;stage:Site['stage'];serving:Serving;listed:'yes'|'private'|'off';bundle:string;policy:number;
    counts:Awaited<ReturnType<typeof buildPages>>['counts'];pages:Page[];next:string|null};
export type PagesScope = Omit<Site,'workspace'|'destination'> & { workspace:string;destination:string;resource:string;
  agent:string;sponsor:string;restrictions:string;source:{kind:string;revision?:string} };
export interface PagesTransaction {
  // Current authenticated repository projection under a single unbroken hold. Never use request data as proof.
  current():Promise<{copy:ApprovedPagesSource;actor:string;sponsor:string;metadataAccess:true;approvedHistory:true;epoch:string}|undefined>;
  parse:PageParser;
  record(event:{receipt:string;operation:string;selection:string;count:number}):Promise<void>;
}
const sameSite = (a:PagesScope|Site,b:Site) => a.installation===b.installation && a.site===b.site &&
  a.workspace===b.workspace && a.stage===b.stage && a.destination===b.destination;
const word = (value:unknown) => typeof value==='string' && new RegExp(id.pattern).test(value);
function decode(body:unknown) {
  if (!body || typeof body!=='object' || Object.getPrototypeOf(body)!==Object.prototype ||
      Reflect.ownKeys(body).length!==inputSchema.required.length || !inputSchema.required.every(k=>{
        const d=Object.getOwnPropertyDescriptor(body,k);
        return d?.enumerable && 'value' in d;
      })) return;
  const v={...body} as PagesInput;
  if (![v.installation,v.site].every(word) || v.workspace!=='main' || !stage.enum.includes(v.stage) ||
      v.destination!==v.stage || typeof v.release!=='string' || !new RegExp(release.pattern).test(v.release) ||
      !Number.isSafeInteger(v.limit) || v.limit<1 || v.limit>20 ||
      !(v.cursor===null || typeof v.cursor==='string' && new RegExp(hash.pattern).test(v.cursor))) return;
  return Object.freeze(v);
}
export const approvedPagesService = {
  decode,
  async run(tx:PagesTransaction,scope:PagesScope,input:PagesInput):Promise<PagesResult> {
    const {agent,sponsor,restrictions} = scope;
    if (!sameSite(scope,input) || scope.resource!==input.release || !word(agent) || !word(sponsor) ||
        typeof restrictions!=='string' || !new RegExp(hash.pattern).test(restrictions) ||
        scope.source.kind!=='core' || scope.source.revision!==revision) return {status:'denied'};
    const allowed = (s:Awaited<ReturnType<PagesTransaction['current']>>,epoch:string) =>
      !!s && s.actor===agent && s.sponsor===sponsor && s.metadataAccess===true && s.approvedHistory===true &&
      word(epoch) && epoch===s.epoch && sameSite(s.copy.inventory.target,input) &&
      s.copy.activation.releaseId===input.release && approvedPagesBinding(s.copy)===restrictions;
    const current=await tx.current();
    if (!current || !allowed(current,current.epoch)) return {status:'denied'};
    const {epoch,copy}=current;
    const pinned={...copy,activation:structuredClone(copy.activation),inventory:structuredClone(copy.inventory)};
    if (approvedPagesBinding(pinned)!==restrictions) return {status:'denied'};
    let report;
    try { report=await buildPages(pinned,html=>tx.parse(html)); }
    catch { report=undefined; }
    if (!allowed(await tx.current(),epoch)) return {status:'denied'};
    if (!report) return {status:'incomplete'};
    const {cursor,...selection}=input;
    const key=sha256(canonical([revision,agent,sponsor,restrictions,selection,sha256(canonical(report))]));
    const mark=(i:number)=>sha256(key+':'+i);
    const offset=cursor===null ? 0 : report.all.findIndex((_,i)=>i>0 && mark(i)===cursor);
    if (offset<0) return {status:'invalid-cursor'};
    const rows:Page[]=[];
    let used=0;
    for (const row of report.all.slice(offset,offset+input.limit)) {
      const size=Buffer.byteLength(canonical(row));
      if (used+size>393216) break;
      rows.push(row);
      used+=size;
    }
    if (!rows.length) return {status:'incomplete'};
    const receipt=randomUUID(), end=offset+rows.length;
    await tx.record({receipt,operation:approvedPagesOperation.id,selection:sha256(canonical([key,cursor])),count:rows.length});
    if (!allowed(await tx.current(),epoch)) throw Error('Discard page read and receipt');
    return {status:'ok',receipt,stage:input.stage,serving:{releaseId:input.release,generation:pinned.activation.generation},
      listed:pinned.inventory.access==='private'?'private':pinned.inventory.search?'yes':'off',
      bundle:pinned.activation.bundle,policy:pinned.inventory.policy,counts:report.counts,pages:rows,
      next:end<report.all.length?mark(end):null};
  },
  project(result:PagesResult):PagesResult|undefined {
    if (result.status!=='ok') return {status:result.status};
    const {receipt,stage,serving,listed,bundle,policy,counts,pages,next}=result;
    if (!pages.length || pages.length>20) return;
    return {status:'ok',receipt,stage,serving,listed,bundle,policy,counts,next,pages:pages.map(
      ({path,label,address,title,description,preferred,hidden,listing,outgoing,links,broken,depth,structured,invalidJson,imagesWithoutAlt,findings})=>
        ({path,label,address,title,description,preferred,hidden,listing,outgoing,links,broken,depth,structured,invalidJson,imagesWithoutAlt,findings}))};
  },
};

// Transport contracts only. The host supplies a server-bound registered service, already scoped to one principal.
export const approvedPagesHttp = {method:'POST',path:'/api/release/seo-pages',cache:'private, no-store',inputSchema,outputSchema} as const;
export const approvedPagesTool = {name:'seo_release_pages_v1',description:approvedPagesOperation.purpose,
  annotations:{readOnlyHint:true},inputSchema,outputSchema} as const;
export function approvedPagesReaders(bound:{
  call(body:unknown):Promise<{status:'ok';output:PagesResult}|{status:'denied'|'invalid'|'unknown'|'unavailable'}>;
}) {
  async function read(body:unknown) {
    const reply=await bound.call(body);
    return reply.status==='ok'?reply.output:{status:reply.status};
  }
  return {
    http:read,
    async mcp(args:unknown) {
      const result=await read(args);
      return {content:[{type:'text',text:JSON.stringify(result)}],isError:result.status!=='ok',
        ...(result.status==='ok'?{structuredContent:result}:{})};
    },
  };
}
