import {auditBinding,auditSchema,siteAuditService} from './site-audit.ts';
import type {SiteAudit} from '../../../admin/connected/site-audit.ts';
import { isDeepStrictEqual as same } from 'node:util';
import { draftGateway, type Host, type Value } from '../../../../internal/persistence/gateway.ts';
import type { FieldSelection, Selection } from '../../../admin/connected/seo-opportunities.ts';
import { storedPagesTransaction, type PagesHost } from './approved-pages-store.ts';
import { approvedPagesOperation as pages, approvedPagesService as service, type PagesInput } from './approved-pages-contract.ts';
import { fieldBinding,seoContracts,seoOperations,seoAdmin,type MetadataTransaction } from './release-opportunities.ts';
import { defineOperation,type AuthenticatedPrincipal,type OperationHost } from '../mcp/dispatch.ts';
import { catalogue,withInputSchema,type Descriptor } from '../../../../internal/operations/catalogue.mts';
import { registeredService,resourceInventory } from '../../../../internal/operations/registration.mts';

type Mapping = { route:string; draft:string; path:string; field:FieldSelection['field']; column:string; modeColumn:string };
type Input = Selection | PagesInput;
export type SeoApproval = {
  release:string; pin:string; host:Omit<PagesHost,'database'>;
  // Independently locked release ownership. A template-only or ambiguous route has no mapping.
  mapping?:Mapping;
  // Every field with one proven owner in this release. It says nothing about who may edit it.
  fields?():Promise<Mapping[]>;
  current():Promise<boolean>;
};
export type SeoReview = (v:Value,p:AuthenticatedPrincipal,d:Descriptor,input?:Input)=>Promise<SeoApproval|undefined>;

export function draftMetadata(v:Value,p:AuthenticatedPrincipal,map:Mapping|undefined,editing:boolean) {
  const drafts=draftGateway({transact:run=>run(v)},p.agent,p.site);
  const field:MetadataTransaction['field']=async sel=>{
    if (!map || map.path!==sel.path || map.field!==sel.field || map.column===map.modeColumn) return;
    const {draft,route,path,field,column,modeColumn}=map;
    const read=await drafts.read(draft);
    if (read.status!=='ok') return;
    const {body,readOnly,revision}=read.draft;
    if (![column,modeColumn].every(k=>Object.hasOwn(body,k) && (!editing || !readOnly.includes(k)))) return;
    const mode=body[modeColumn], value=body[column];
    if ((mode!=='inherit' && mode!=='override' && mode!=='omit') || (value!==null && typeof value!=='string')) return;
    return {draft,route,path,field,mode,value,revision:String(revision)};
  };
  // seo_edits references a delegation. For a person the immutable edit itself
  // is the receipt. Bind the operation to both scoped key and request digest.
  const person=p.agent===p.sponsor;
  const prefix=(key:string)=>'seo-v1:'+key+':';
  const previous:MetadataTransaction['previous']=async key=>{
    if(person){
      if(!map||!editing)return;
      const raw=await v(`SELECT json_build_object('digest',right(e.operation,64),'revision',e.revision::text)
        FROM drafts.site_drafts m JOIN drafts.edits e ON e.draft=m.draft
        JOIN drafts.edit_requests q ON q.draft=e.draft AND q.revision=e.revision
        WHERE m.site=$1 AND m.name=$2 AND e.actor=$3 AND left(e.operation,length($4))=$4
          AND length(e.operation)=length($4)+64 AND q.fields @> ARRAY[$5,$6]::text[]
        ORDER BY e.revision LIMIT 1`,[p.site,map.draft,p.agent,prefix(key),map.column,map.modeColumn]);
      return raw?JSON.parse(raw):undefined;
    }
    const result=await v("SELECT json_build_object('digest',digest,'revision',revision::text) FROM seo_edits WHERE site=$1 AND actor=$2 AND request=$3",
      [p.site,p.agent,key]);
    return result ? JSON.parse(result) : undefined;
  };
  const save:MetadataTransaction['save']=async ({before,mode,value,key,digest})=>{
    if (!editing || !map || before.draft!==map.draft || before.route!==map.route ||
        before.path!==map.path || before.field!==map.field) throw Error('Metadata owner changed');
    const result=await drafts.setFields({draftId:map.draft,baseRevision:Number(before.revision),operationId:person?prefix(key)+digest:key,
      fields:{[map.column]:value,[map.modeColumn]:mode}});
    if (result.status!=='saved' || !person && await v(
      'INSERT INTO seo_edits(site,actor,sponsor,request,digest,revision) VALUES($1,$2,$3,$4,$5,$6) RETURNING request',
      [p.site,p.agent,p.sponsor,key,digest,String(result.revision)])!==key) throw Error('Metadata edit refused');
  };
  return {field,previous,save};
}

const {inputSchema,outputSchema,...definition}=pages;
const binding=withInputSchema(definition,inputSchema);
const inventory=resourceInventory([binding,auditBinding,...Object.values(seoContracts).map(s=>s.binding)]);
type Check=(v:Value,p:AuthenticatedPrincipal)=>Promise<boolean>;
function seoHost(database:Host,review:SeoReview,current:Check,kind:'agent'|'person') {
  const host:OperationHost<MetadataTransaction,Input>={
    hold(p,d,target,use) {
      return database.transact(async v=>{
        const input=target.action==='call'?target.input:undefined;
        if (p.stage!=='test'||p.workspace!=='main'||(kind==='person')!==(p.agent===p.sponsor))throw Error('Invalid Test identity');
        if (kind==='person' && await v('SELECT releases.owns($1,$2)',[p.site,p.agent])!=='t')throw Error('Owner required');
        if (!await current(v,p)) throw Error('No owner grant');
        const held=await review(v,p,d,structuredClone(input));
        if (!held || !await held.current()) throw Error('No approved release');
        const mapping=structuredClone(held.mapping);
        const editing=d.id===seoContracts.edit.binding.id;
        const needsField=editing || d.id===seoContracts.inspect.binding.id;
        if (needsField && !mapping) throw Error('Missing field mapping');
        const restrictions=needsField ? fieldBinding(held.pin,mapping!) : held.pin;
        const scope={...p,destination:p.stage,resource:held.release,restrictions,
          source:{kind:'core' as const,revision:d.revision}};
        const tx=await storedPagesTransaction({...held.host,database},v,
          {kind,actor:p.agent,sponsor:p.sponsor},scope,held.pin);
        if (!await tx.current()) throw Error('Release unavailable');
        const allowed=async()=>same(mapping,held.mapping) && await held.current() &&
          (kind==='agent'||await v('SELECT releases.owns($1,$2)',[p.site,p.agent])==='t') && await current(v,p);
        const transaction={...tx,...draftMetadata(v,p,mapping,editing)};
        return use({transaction,scope,client:p.client,grant:p.grant,now:Date.now,allowed,
          saved:inventory.review(scope,'granular',[d],null)});
      });
    },
  };
  return host;
}

// Server-only person binding. current must lock and recheck the authenticated session.
export function testOwnerSeo(database:Host,review:SeoReview,current:Check,session:AuthenticatedPrincipal){
  const p=Object.freeze({...session});
  const host=seoHost(database,review,current,'person');
  const actions=seoAdmin((operation,input)=>run=>host.hold(p,catalogue([operation])[0]!,{action:'call',input},run));
  const reader=registeredService(binding,service);
  const audit=registeredService(auditBinding,siteAuditService);
  const siteAudit:SiteAudit=async raw=>{
    const input=siteAuditService.decode(raw);
    if(!input)return {status:'invalid'};
    const answer=await audit.call(run=>host.hold(p,audit.descriptor,{action:'call',input},run),input);
    return answer.status==='ok'?answer.output:{status:answer.status};
  };
  return {...actions,siteAudit,async pages(raw:unknown){
    const input=service.decode(raw);
    if(!input)return {status:'invalid' as const};
    const answer=await reader.call(run=>host.hold(p,reader.descriptor,{action:'call',input},run),input);
    return answer.status==='ok'?answer.output:{status:answer.status};
  }};
}

export function installedSeo(database:Host,review:SeoReview,current:Check) {
  const host=seoHost(database,review,current,'agent');
  const audit=defineOperation({...siteAuditService,binding:auditBinding,inputSchema:auditSchema,hold:host.hold});
  return [audit,defineOperation({binding,inputSchema:inputSchema as Parameters<typeof defineOperation>[0]['inputSchema'],
    decode:service.decode,hold:host.hold,run:async(tx:MetadataTransaction,scope,raw:PagesInput)=>
      JSON.parse(JSON.stringify(await service.run(tx,{...scope,destination:scope.stage},raw))),project:result=>result}),...seoOperations(host)];
}
