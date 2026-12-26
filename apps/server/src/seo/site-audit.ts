import {randomUUID} from 'node:crypto';
import {canonical,sha256} from '../../../../internal/publishing/delivery.ts';
import {withInputSchema} from '../../../../internal/operations/catalogue.mts';
import type {ResourceScope} from '../../../../internal/operations/registration.mts';
import {guidance,urgent,type Issue,type Query,type Finding,type AuditResult} from '../../../admin/connected/site-audit.ts';
import {approvedPagesOperation,approvedPagesService,type PagesTransaction} from './approved-pages-contract.ts';
import {approvedPagesBinding,buildPages,type Page,type PageParser} from './approved-pages.ts';

const codes=Object.keys(guidance) as Issue[];
const properties={...approvedPagesOperation.inputSchema.properties,stage:{const:'test'},destination:{const:'test'},
  release:{type:'string',pattern:'^t-[1-9][0-9]{0,15}$'},issue:{enum:['all',...codes]},priority:{enum:['all','high','review']},
  prefix:{type:'string',pattern:'^/[A-Za-z0-9_~./-]{0,511}$'}};
export const auditSchema={type:'object' as const,additionalProperties:false as const,properties,required:Object.keys(properties)};
const hash=(value:unknown)=>sha256(canonical(value));
const id='seo.release.audit',revision=hash([id,1,auditSchema,guidance,urgent,approvedPagesOperation.revision]);
export const auditBinding=withInputSchema({owner:'core',id,major:1,revision,kind:'read',target:'stage',
  purpose:'Prioritize findings across every approved private Test page. Filter by issue, priority and path prefix before paging.',
  input:id+'.input.v1',output:id+'.output.v1',errors:id+'.errors.v1',checks:['current-authority','complete-release','exact-stage'],
  preconditions:['approved-history','private-test'],retry:'read',retention:'scoped audit receipt only',jobs:'none',
  preview:null,verify:id,reverse:null,guide:'docs/architecture/12-site-audit.md'},auditSchema);

function decode(raw:unknown):Query|undefined {
  if(!raw||typeof raw!=='object'||Object.getPrototypeOf(raw)!==Object.prototype||
    Reflect.ownKeys(raw).length!==auditSchema.required.length||!auditSchema.required.every(k=>{
      const d=Object.getOwnPropertyDescriptor(raw,k);
      return d?.enumerable&&'value' in d;
    }))return;
  const {issue,priority,prefix,...base}=raw as Query;
  const input=approvedPagesService.decode(base);
  if(!input||input.stage!=='test'||!input.release.startsWith('t-')||!properties.issue.enum.includes(issue)||
    !properties.priority.enum.includes(priority)||typeof prefix!=='string'||!new RegExp(properties.prefix.pattern).test(prefix)||
    prefix.includes('//')||prefix.startsWith('/-/')||new URL(prefix,'https://local.invalid').pathname!==prefix)return;
  return Object.freeze({...input,issue,priority,prefix});
}

// A preferred address is already restricted to an approved local page.
// Walk each component once. Distinguish an upstream chain from the loop itself.
type Markup=Awaited<ReturnType<PageParser>>;
function rankPages(all:Page[],positions:Map<string,number[]>,markup:Map<string,Markup>,media:Set<string>,origin:string){
  const addresses=new Map(all.map(p=>[p.address,p]));
  const next=(p:Page)=>p.preferred&&p.preferred!==p.address?addresses.get(p.preferred):undefined;
  const visited=new Set<Page>(),cycles=new Set<Page>();
  for(const start of all){
    const trail=new Set<Page>();
    let p:Page|undefined=start;
    while(p&&!visited.has(p)){trail.add(p);visited.add(p);p=next(p);}
    while(p&&trail.has(p)){cycles.add(p);trail.delete(p);p=next(p);}
  }
  const duplicates=(key:'title'|'description')=>{
    const groups=new Map<string,string[]>();
    for(const p of all){
      const normalized=p[key]?.toLowerCase();
      if(!normalized)continue;
      const paths=groups.get(normalized)??[];
      paths.push(p.path);groups.set(normalized,paths);
    }
    return (p:Page)=>groups.get(p[key]?.toLowerCase()??'')?.find(path=>path!==p.path)??null;
  };
  const title=duplicates('title'),description=duplicates('description');
  const rows:Finding[]=[];
  const byIssue=Object.fromEntries(codes.map(k=>[k,0])) as Record<Issue,number>;
  let affected=0,high=0;
  for(const p of all){
    const findings=[...p.findings] as Issue[];
    const target=next(p),outgoing=p.outgoing.filter(path=>path!==p.path).length;
    const data=markup.get(p.path)!;
    if(!data.headings)findings.push('heading-missing');
    if(data.headings>1)findings.push('heading-multiple');
    if(!data.language)findings.push('language-missing');
    if(!data.noindex)findings.push('test-noindex');
    const imagePositions:number[]=[];
    for(const [i,src] of data.images.entries()){
      const url=URL.parse(src,p.address);
      if(!url||!src.trim()||(url.origin===origin&&['http:','https:'].includes(url.protocol)&&
        !url.pathname.startsWith('/-/')&&!media.has(url.pathname)))imagePositions.push(i+1);
    }
    if(imagePositions.length)findings.push('image-missing');
    if(p.path!=='/'&&!p.links)findings.push('orphan');
    if(all.length>1&&!outgoing)findings.push('dead-end');
    if(p.depth!==null&&p.depth>=4)findings.push('deep');
    if(cycles.has(p))findings.push('canonical-cycle');
    else if(target&&next(target))findings.push('canonical-chain');
    if(findings.length)affected++;
    for(const code of findings){
      const [reason,action]=guidance[code],priority=urgent.includes(code)?'high':'review';
      byIssue[code]++;
      if(priority==='high')high++;
      rows.push({path:p.path,code,priority,reason,action,depth:p.depth,incoming:p.links,outgoing,
        field:code.startsWith('title-')?'title':code.startsWith('description-')?'description':null,
        occurrences:code==='image-missing'?imagePositions.length:code==='heading-multiple'?data.headings:
          code==='broken-link'?p.broken:code==='image-alt'?p.imagesWithoutAlt:code==='jsonld-invalid'?p.invalidJson:1,
        duplicatePath:code==='title-duplicate'?title(p):code==='description-duplicate'?description(p):null,
        imagePositions:code==='image-missing'?imagePositions.slice(0,12):[],
        linkPositions:code==='broken-link'?positions.get(p.path)??[]:[],
        preferredPath:target?.path??null});
    }
  }
  const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
  rows.sort((a,b)=>compare(a.priority,b.priority)||b.incoming-a.incoming||compare(a.path,b.path)||compare(a.code,b.code));
  return {rows,affected,high,byIssue};
}

export const siteAuditService={
  decode,
  async run(tx:PagesTransaction,scope:ResourceScope,input:Query):Promise<AuditResult>{
    const {agent,sponsor,restrictions}=scope;
    const stamp=hash(scope);
    if(typeof restrictions!=='string'||!/^[a-f0-9]{64}$/.test(restrictions)||scope.workspace!=='main'||
      !agent||!sponsor||scope.source.kind!=='core'||scope.source.revision!==revision||scope.stage!=='test'||scope.destination!=='test'||
      input.stage!=='test'||input.destination!=='test'||input.installation!==scope.installation||input.site!==scope.site||
      input.workspace!==scope.workspace||input.release!==scope.resource)return {status:'denied'};
    const first=await tx.current();
    const epoch=first?.epoch;
    const valid=(s:typeof first)=>{
      if(!s||!epoch||s.epoch!==epoch||s.actor!==agent||s.sponsor!==sponsor||s.metadataAccess!==true||
        s.approvedHistory!==true||hash(scope)!==stamp)return false;
      const {inventory:i,activation:a}=s.copy,t=i.target;
      return i.access==='private'&&i.search===false&&t.stage==='test'&&t.destination==='test'&&t.workspace==='main'&&
        t.installation===input.installation&&t.site===input.site&&a.releaseId===input.release&&
        approvedPagesBinding(s.copy)===restrictions;
    };
    if(!first||!valid(first))return {status:'denied'};
    const copy=structuredClone(first.copy);
    let report;
    const positions=new Map<string,number[]>();
    const parsed=new Map<string,Markup>(),markup=new Map<string,Markup>();
    const {manifest,origin}=copy.inventory;
    try{
      report=await buildPages(copy,async html=>{
        const data=await tx.parse(html);
        parsed.set(sha256(html),data);
        return data;
      },(path,index)=>{
        const entries=positions.get(path)??[];
        if(entries.length<12)entries.push(index);
        positions.set(path,entries);
      });
      let images=0;
      for(const {file,path} of manifest.pages){
        const data=parsed.get(file);
        if(!data||!Array.isArray(data.images)||data.images.length>500||(images+=data.images.length)>20000||
          data.images.some(src=>typeof src!=='string'||src.length>2048)||typeof data.language!=='boolean'||
          !Number.isSafeInteger(data.headings)||data.headings<0)throw Error('Incomplete markup');
        markup.set(path,data);
      }
    }catch{report=undefined;}
    if(!valid(await tx.current()))return {status:'denied'};
    if(!report)return {status:'incomplete'};
    const {cursor,...filters}=input;
    const {rows,high,affected,byIssue}=rankPages(report.all,positions,markup,new Set(manifest.media.map(m=>m.path)),origin);
    const matches=rows.filter(r=>(input.priority==='all'||input.priority===r.priority)&&
      (input.issue==='all'||input.issue===r.code)&&r.path.startsWith(input.prefix));
    const key=hash([stamp,epoch,filters,hash(report)]),mark=(n:number)=>hash([key,n]);
    let start=0;
    if(cursor!==null){
      for(start=input.limit;start<matches.length&&mark(start)!==cursor;start+=input.limit){}
      if(start>=matches.length)return {status:'invalid-cursor'};
    }
    const window=matches.slice(start,start+input.limit),end=start+window.length;
    const receipt=randomUUID(),{pages,links,broken,unreachable}=report.counts;
    await tx.record({operation:id,selection:hash([key,cursor]),receipt,count:window.length});
    if(!valid(await tx.current()))throw Error('Discard stale Test audit and receipt');
    return {status:'ok',stage:'test',release:input.release,bundle:copy.activation.bundle,policy:copy.inventory.policy,
      receipt,counts:{pages,affected,findings:rows.length,high,byIssue,links,broken,unreachable,matching:matches.length},
      rows:window,next:end<matches.length?mark(end):null};
  },
  project:(result:AuditResult)=>result,
};
