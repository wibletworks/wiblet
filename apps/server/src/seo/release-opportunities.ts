import { randomUUID } from 'node:crypto';
import { canonical,sha256 } from '../../../../internal/publishing/delivery.ts';
import { withInputSchema,type Binding } from '../../../../internal/operations/catalogue.mts';
import { registeredService,type ResourceScope,type HeldResource } from '../../../../internal/operations/registration.mts';
import { defineOperation,type OperationHost } from '../mcp/dispatch.ts';
import { advice } from '../../../admin/connected/seo-page-window.ts';
import type { Selection,FieldSelection,Edit,FieldState,Opportunity,SeoActions,Outcome } from '../../../admin/connected/seo-opportunities.ts';
import { approvedPagesService,type PagesTransaction } from './approved-pages-contract.ts';
import { approvedPagesBinding,buildPages,type Page } from './approved-pages.ts';

type Owner = {draft:string;route:string;path:string;field:FieldSelection['field']};
type Current = Owner & FieldState;
type Change = {key:string;digest:string;before:Current;mode:Edit['mode'];value:string|null};
// Map stable route ownership from the approved release to the current editable draft under the same hold.
// A missing mapping, inherited template-only field or ambiguous owner must fail closed.
export interface MetadataTransaction extends PagesTransaction {
  field(selector:FieldSelection):Promise<Current|undefined>;
  previous(key:string):Promise<{digest:string;revision:string}|undefined>;
  // Atomic expected revision check, scoped deduplication, edit, revision and receipt. Throw on races.
  save(change:Change):Promise<void>;
}
const hash=(value:unknown)=>sha256(canonical(value));
export const fieldBinding=(releasePin:string,{draft,route,path,field}:Owner)=>
  hash(['seo-field-1',releasePin,draft,route,path,field]);
const same=(a:Selection,b:ResourceScope)=>a.installation===b.installation && a.site===b.site &&
  a.workspace===b.workspace && a.stage===b.stage && a.destination===b.destination && a.release===b.resource;
const identifier=(v:unknown)=>typeof v==='string' && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const pathPattern='^/[A-Za-z0-9_~./-]{0,511}$';
const base=approvedPagesService.decode;
const word={type:'string',pattern:'^[A-Za-z0-9._:-]{1,128}$'};
const stage={enum:['dev','test','production']};
const common={installation:word,site:word,workspace:{const:'main'},stage,destination:stage,
  release:{type:'string',pattern:'^[dtp]-[1-9][0-9]{0,15}$'},path:{type:'string',pattern:pathPattern}};
const field={...common,field:{enum:['title','description']}};
const edit={...field,expected:word,operationId:word,mode:{enum:['inherit','override','omit']},
  value:{anyOf:[{type:'null'},{type:'string',minLength:1,maxLength:8192}]}};
function validValue(v:FieldState|Edit) {
  return v.mode==='override'?typeof v.value==='string' && !!v.value.trim() && v.value.length<=8192 &&
    !/[\p{Cc}\p{Cs}]/u.test(v.value):(v.mode==='inherit'||v.mode==='omit' && v.field==='description') && v.value===null;
}
function decode(raw:unknown,keys:typeof common):Selection|undefined {
  if (!raw || typeof raw!=='object' || Object.getPrototypeOf(raw)!==Object.prototype ||
      Reflect.ownKeys(raw).length!==Object.keys(keys).length || Object.keys(keys).some(k=>{
        const d=Object.getOwnPropertyDescriptor(raw,k);
        return !d?.enumerable || !('value' in d);
      })) return;
  const v={...raw} as Edit;
  const {installation,site,workspace,stage,destination,release,path}=v;
  if (!base({installation,site,workspace,stage,destination,release,cursor:null,limit:1}) ||
      typeof path!=='string' || !new RegExp(pathPattern).test(path) || path.includes('//') || path.startsWith('/-/') ||
      new URL(path,'https://local.invalid').pathname!==path) return;
  if (keys!==common && v.field!=='title' && v.field!=='description') return;
  if (keys===edit && (!identifier(v.expected)||!identifier(v.operationId)||!validValue(v))) return;
  return Object.freeze(v);
}

function opportunity(all:Page[],page:Page,input:Selection,bundle:string,policy:number):Opportunity {
  const sample=(paths:string[])=>({total:paths.length,paths:paths.slice(0,12)});
  const others=all.filter(p=>p!==page);
  const alike=(key:'title'|'description')=>sample(others.filter(p=>page[key] &&
    p[key]?.toLowerCase()===page[key]?.toLowerCase()).map(p=>p.path));
  const {path,address,listing,title,description,preferred,depth,broken,structured,invalidJson,imagesWithoutAlt}=page;
  const actions:Opportunity['actions']=page.findings.map(code=>{
    const [reason,action]=advice[code];
    const field=code.startsWith('title-')?'head/title':code.startsWith('description-')?'head/meta[name=description]':
      code.startsWith('canonical-')?'head/link[rel~=canonical]':code==='image-alt'?'img[alt]':
      code==='jsonld-invalid'?'script[type="application/ld+json"]':code==='unreachable'?'navigation':'a[href], area[href]';
    return {code,field,reason,action,priority:['broken-link','title-missing','canonical-invalid','canonical-multiple'].includes(code)?'high':'review'};
  });
  actions.sort((a,b)=>a.priority===b.priority?0:a.priority==='high'?-1:1);
  return {path,address,title,description,preferred,listing,bundle,policy,stage:input.stage,release:input.release,
    sitemap:input.stage!=='production'||listing!=='no-block-observed'||preferred!==null && preferred!==address?'excluded':
      preferred===null?'check-canonical':'verify-delivery',
    graph:{depth,broken,incoming:sample(others.filter(p=>p.outgoing.includes(path)).map(p=>p.path)),outgoing:sample(page.outgoing)},
    sameTitle:alike('title'),sameDescription:alike('description'),structured:{scripts:structured,invalidJson},imagesWithoutAlt,actions};
}

type Kind='audit'|'inspect'|'edit';
const ids={audit:'seo.release.opportunities',inspect:'seo.metadata.inspect',edit:'seo.metadata.edit'};
const purposes={audit:'Inspect approved link, canonical, sitemap and metadata evidence for one release page.',
  inspect:'Read one authorized metadata override and its current draft revision.',
  edit:'Change one draft metadata override under its expected revision. No publishing.'};
type Reply={status:'ok';result:Opportunity|FieldState}|{status:'denied'|'conflict'};
const deny=():Reply=>({status:'denied'});
const clean=({field,revision,mode,value}:FieldState):FieldState=>({field,revision,mode,value});
function contract(kind:Kind) {
  const keys=kind==='audit'?common:kind==='inspect'?field:edit;
  const schema={type:'object' as const,additionalProperties:false as const,properties:keys,required:Object.keys(keys)};
  const id=ids[kind],write=kind==='edit';
  const revision=hash(['release-opportunities-1',id,schema,advice]);
  const binding:Binding=withInputSchema({owner:'core',id,major:1,revision,kind:write?'draft':'read',
    target:kind==='audit'?'stage':'draft',purpose:purposes[kind],input:id+'.input.v1',output:id+'.output.v1',
    errors:id+'.errors.v1',checks:['current-authority','complete-release',...(kind==='audit'?[]:['field-owner','draft-read']),
      ...(write?['draft-write','expected-revision']:[])],preconditions:['approved-history','same-stage'],
    retry:write?'same-key':'read',retention:'scoped receipt',jobs:'none',preview:null,verify:write?ids.inspect:id,
    reverse:write?id:null,guide:'docs/architecture/12-release-opportunities.md'},schema);

  async function run(tx:MetadataTransaction,scope:ResourceScope,input:Selection):Promise<Reply> {
    if (!same(input,scope)||scope.source.kind!=='core'||scope.source.revision!==revision) return deny();
    const target=structuredClone(scope);
    const first=await tx.current();
    if (!first || !identifier(first.epoch)) return deny();
    const epoch=first.epoch;
    const verified=(now:typeof first|undefined)=>{
      if (!now || now.epoch!==epoch || now.actor!==target.agent || now.sponsor!==target.sponsor ||
          now.metadataAccess!==true || now.approvedHistory!==true || canonical(scope)!==canonical(target)) return;
      const {copy}=now;
      if (!same({...copy.inventory.target,path:input.path,release:copy.activation.releaseId},target) ||
          copy.inventory.manifest.pages.filter(p=>p.path===input.path).length!==1) return;
      return approvedPagesBinding(copy);
    };
    const pin=verified(first);
    if (!pin) return deny();
    const {installation,site,stage,destination,workspace,release,path}=input;
    const selector={installation,site,stage,destination,workspace,release,path,field:(input as FieldSelection).field};
    const read=async()=>{
      const row=structuredClone(await tx.field({...selector}));
      if (!row || ![row.draft,row.route,row.revision].every(identifier) || row.path!==path ||
          row.field!==selector.field || !validValue(row) || fieldBinding(pin,row)!==target.restrictions) return;
      return row;
    };
    const check=async()=>verified(await tx.current())===pin;
    let result:Opportunity|FieldState;
    if (kind==='audit') {
      if (pin!==target.restrictions) return deny();
      const copy=structuredClone(first.copy);
      const {all}=await buildPages(copy,html=>tx.parse(html));
      const page=all.find(p=>p.path===path);
      if (!page || !await check()) return deny();
      result=opportunity(all,page,input,copy.activation.bundle,copy.inventory.policy);
    } else {
      const row=await read();
      if (!row || !await check()) return deny();
      result=clean(row);
      if (write) {
        const {operationId,expected,mode,value}=input as Edit;
        const key=hash([revision,target,operationId]),digest=hash(input);
        const prior=await tx.previous(key);
        if (prior) {
          if (prior.digest!==digest || prior.revision!==row.revision || row.mode!==mode || row.value!==value)
            return await check()?{status:'conflict'}:deny();
        } else {
          if (row.revision!==expected) return await check()?{status:'conflict'}:deny();
          if (!await check()) return deny();
          await tx.save({key,digest,before:row,mode,value});
          const saved=await read(), receipt=await tx.previous(key);
          if (!saved || saved.revision===expected || saved.mode!==mode || saved.value!==value ||
              receipt?.digest!==digest || receipt.revision!==saved.revision) throw Error('Discard draft edit');
          result=clean(saved);
        }
      }
    }
    if (!write) await tx.record({receipt:randomUUID(),operation:id,selection:hash([target,input]),count:1});
    if (kind!=='audit') {
      const final=await read();
      if (!final || canonical(clean(final))!==canonical(result)) throw Error('Discard stale metadata');
    }
    if (!await check()) throw Error('Discard changed release');
    return {status:'ok',result};
  }
  return {binding,inputSchema:schema,decode:(raw:unknown)=>decode(raw,keys),run,project:(reply:Reply)=>reply};
}
export const seoContracts={audit:contract('audit'),inspect:contract('inspect'),edit:contract('edit')};
export function seoOperations(host:OperationHost<MetadataTransaction,Selection>) {
  return Object.values(seoContracts).map(service=>defineOperation({...service,hold:host.hold}));
}
type Hold=<R>(run:(context:HeldResource<MetadataTransaction>)=>Promise<R>)=>Promise<R>;
export function seoAdmin(hold:(binding:Binding,input:Selection)=>Hold):SeoActions {
  const invoke=async<T extends Opportunity|FieldState>(kind:Kind,input:Selection):Promise<Outcome<T>>=>{
    const s=seoContracts[kind],decoded=s.decode(input);
    if (!decoded) return {status:'invalid'};
    const answer=await registeredService(s.binding,s).call(hold(s.binding,decoded),decoded);
    if (answer.status!=='ok') return {status:answer.status};
    return answer.output as Outcome<T>;
  };
  return {audit:i=>invoke<Opportunity>('audit',i),inspect:i=>invoke<FieldState>('inspect',i),edit:i=>invoke<FieldState>('edit',i)};
}
