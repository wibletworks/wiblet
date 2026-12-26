import { isDeepStrictEqual as same } from 'node:util';
import { draftGateway, type Host, type Value } from '../../../../internal/persistence/gateway.ts';
import type { FieldSelection, Selection } from '../../../admin/connected/seo-opportunities.ts';
import { storedPagesTransaction, type PagesHost } from './approved-pages-store.ts';
import { approvedPagesOperation as pages, approvedPagesService as service, type PagesInput } from './approved-pages-contract.ts';
import { fieldBinding,seoContracts,seoOperations,type MetadataTransaction } from './release-opportunities.ts';
import { defineOperation,type AuthenticatedPrincipal,type OperationHost } from '../mcp/dispatch.ts';
import { withInputSchema,type Descriptor } from '../../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';

type Mapping = { route:string; draft:string; path:string; field:FieldSelection['field']; column:string; modeColumn:string };
type Input = Selection | PagesInput;
export type SeoApproval = {
  release:string; pin:string; host:Omit<PagesHost,'database'>;
  // Independently locked release ownership. A template-only or ambiguous route has no mapping.
  mapping?:Mapping;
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
  const previous:MetadataTransaction['previous']=async key=>{
    const result=await v("SELECT json_build_object('digest',digest,'revision',revision::text) FROM seo_edits WHERE site=$1 AND actor=$2 AND request=$3",
      [p.site,p.agent,key]);
    return result ? JSON.parse(result) : undefined;
  };
  const save:MetadataTransaction['save']=async ({before,mode,value,key,digest})=>{
    if (!editing || !map || before.draft!==map.draft || before.route!==map.route ||
        before.path!==map.path || before.field!==map.field) throw Error('Metadata owner changed');
    const result=await drafts.setFields({draftId:map.draft,baseRevision:Number(before.revision),operationId:key,
      fields:{[map.column]:value,[map.modeColumn]:mode}});
    if (result.status!=='saved' || await v(
      'INSERT INTO seo_edits(site,actor,sponsor,request,digest,revision) VALUES($1,$2,$3,$4,$5,$6) RETURNING request',
      [p.site,p.agent,p.sponsor,key,digest,String(result.revision)])!==key) throw Error('Metadata edit refused');
  };
  return {field,previous,save};
}

const {inputSchema,outputSchema,...definition}=pages;
const binding=withInputSchema(definition,inputSchema);
const inventory=resourceInventory([binding,...Object.values(seoContracts).map(s=>s.binding)]);
export function installedSeo(database:Host,review:SeoReview,current:(v:Value,p:AuthenticatedPrincipal)=>Promise<boolean>) {
  const host:OperationHost<MetadataTransaction,Input>={
    hold(p,d,target,use) {
      return database.transact(async v=>{
        const input=target.action==='call'?target.input:undefined;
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
          {kind:'agent',actor:p.agent,sponsor:p.sponsor},scope,held.pin);
        if (!await tx.current()) throw Error('Release unavailable');
        const allowed=async()=>same(mapping,held.mapping) && await held.current() && await current(v,p);
        const transaction={...tx,...draftMetadata(v,p,mapping,editing)};
        return use({transaction,scope,client:p.client,grant:p.grant,now:Date.now,allowed,
          saved:inventory.review(scope,'granular',[d],null)});
      });
    },
  };
  return [defineOperation({binding,inputSchema:inputSchema as Parameters<typeof defineOperation>[0]['inputSchema'],
    decode:service.decode,hold:host.hold,run:async(tx:MetadataTransaction,scope,raw:PagesInput)=>
      JSON.parse(JSON.stringify(await service.run(tx,{...scope,destination:scope.stage},raw))),project:result=>result}),...seoOperations(host)];
}
