import { installedReleaseCommands, type CommandMount } from './installed-release-commands.ts';
import {formsExportOperation} from '../forms-export-operation.ts';
import {installedTestStage,type InstalledStage} from './stage-operations.ts';
import {guideSeal} from '../installed-manual.ts';
import { isDeepStrictEqual as same } from 'node:util';
import type { Pool } from 'pg';
import type { Identity } from '../identity.ts';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { withInputSchema } from '../../../../internal/operations/catalogue.mts';
import { resourceInventory } from '../../../../internal/operations/registration.mts';
import { canonical,sha256 } from '../../../../internal/publishing/delivery.ts';
import { localManual } from '../local-manual.ts';
import { formsGuideReviews } from '../forms-manual-index.ts';
import { formsPin,project,queryOf } from '../installed-forms-read.ts';
import type { GuideBinding,GuideRegistry } from '../installed-manual.ts';
import { installedSeo,type SeoReview } from '../seo/installed-seo.ts';
import { ownerLineage } from '../owner-lineage.ts';
import { composeOperations,defineOperation,type AuthenticatedPrincipal as Principal } from './dispatch.ts';

type Query=ReturnType<typeof queryOf>;
type Projection=Parameters<typeof project>[1];
export type AgentForms = {
  exportHost?(value:Value,binding:GuideBinding):Parameters<typeof formsExportOperation>[0];
  // Inside the caller's held Test lease. Check agent, root, form, row and
  // projection together. Discovery supplies no query or response body.
  hold<T>(value:Value,p:Principal,binding:GuideBinding,query:Query|undefined,
    use:(data:Projection|undefined,current:()=>Promise<boolean>)=>Promise<T>):Promise<T>;
};
export type InstalledOperations={
  stageOperations?:(InstalledStage & {commands?:CommandMount|undefined})|undefined;
  installation:string; origin:string; identity:Pick<Identity,'current'>; drafts:Pool;
  seo?:SeoReview;
  forms?:{store:string;registry:GuideRegistry;agent?:AgentForms|undefined}|undefined;
};
const empty:GuideRegistry={async withCurrent(){return undefined;}};
const denied={status:'denied'} as const;
const signature=(input:unknown)=>sha256(canonical(input));

function pluginOperation(database:Host,forms:NonNullable<InstalledOperations['forms']>,
    current:(v:Value,p:Principal)=>Promise<boolean>,read:boolean) {
  const id=read?'plugin.forms.read':'core.plugin.inspect';
  const inputSchema={type:'object' as const,additionalProperties:false as const,
    properties:read ? {v:{const:1},stage:{const:'test'},action:{enum:['menu','records','detail']},
      page:{const:'one'},thing:{type:'string'},ref:{type:'string'}} : {plugin:{const:'forms'}},
    required:read?['v','stage','action']:['plugin']};
  const revision=signature([id,inputSchema,formsPin]);
  const binding=withInputSchema({owner:'core',id,major:1,revision,kind:'read',target:'stage-record',
    purpose:read?'Read the approved Forms projection in Test.':'Inspect the current approved Forms package in Test.',
    input:id+'.request',output:id+'.reply',errors:'private-read',checks:['creator','current-release','exact-package'],
    preconditions:['test'],retry:'read',retention:'access audit',jobs:'none',preview:null,reverse:null,
    verify:id,guide:'docs/plugins/installation-manual.md'},inputSchema);
  const inventory=resourceInventory([binding]);
  type Tx={binding:GuideBinding;data:Projection|undefined};
  return defineOperation<Tx,Query|true,Record<string,string>>({
    binding,inputSchema:inputSchema as Parameters<typeof defineOperation>[0]['inputSchema'],
    decode(raw){
      if (!read) return same(raw,{plugin:'forms'})?true:undefined;
      try { return queryOf(JSON.stringify(raw)); } catch { return; }
    },
    hold(p,d,target,use){
      return database.transact(async value=>{
        if (p.stage!=='test'||!await current(value,p)) throw Error('No Test grant');
        const result=await forms.registry.withCurrent(value,p.site,p.stage,async held=>{
          const b=structuredClone(held);
          if (b.state!=='active'||b.stage!=='test'||b.site!==p.site||!Number.isSafeInteger(b.generation)||b.generation<1||
              !/^[a-f0-9]{64}$/.test(b.release)||b.guideSeal!==guideSeal(formsGuideReviews[1]!)||!same(b.pin,formsGuideReviews[1]!.pin))
            throw Error('Invalid package selection');
          const scope={...p,destination:p.stage,resource:b.release,restrictions:signature(b),
            source:{kind:'core' as const,revision}};
          const run=(data:Projection|undefined,live:()=>Promise<boolean>)=>use({
            scope,client:p.client,grant:p.grant,transaction:{binding:b,data},now:Date.now,
            saved:inventory.review(scope,'granular',[d],null),
            allowed:async()=>same(b,held)&&await live()&&await current(value,p),
          });
          if (!read) return run(undefined,async()=>true);
          if (!forms.agent) throw Error('Missing Forms reader');
          const q=target.action==='call'&&target.input!==true?target.input:undefined;
          return forms.agent.hold(value,p,structuredClone(b),structuredClone(q),run);
        });
        if (result===undefined) throw Error('Missing current release');
        return result;
      });
    },
    async run({binding:b,data},_scope,q){
      if(q===true)return {...b.pin,release:b.release};
      if(!data)throw Error('Missing authorized projection');
      return JSON.parse(JSON.stringify(project(q,data)));
    },
    project:out=>out,
  });
}

// No bearer fields, stage, identity or policy are taken from tool arguments.
// A raw connection here is Test only. Existing granular grants keep their
// original draft surface and never acquire a new registration implicitly.
export async function installedCall(settings:InstalledOperations,database:Host,site:string,
    agent:string,name:string,input:unknown,issued?:Principal) {
  const {installation,forms,seo}=settings;
  const resolve=(value:Value)=>value(`SELECT d.sponsor FROM delegations d JOIN agent_reaches r USING(actor)
    WHERE d.actor=$1 AND d.site=$2 AND r.owner_v1 AND installation.site()=$2`,[agent,site]);
  const authority=await database.transact(async v=>{
    const sponsor=await resolve(v);
    if(!sponsor)return;
    const chain=await ownerLineage(v,site,sponsor,agent);
    return chain&&{sponsor,chain};
  });
  if(!authority)return name==='list'?{status:'ok',tools:[]}:denied;
  const {chain,sponsor}=authority;
  const principal={installation,workspace:'main',site,stage:'test' as const,agent,sponsor,
    grant:issued?.grant??agent,client:issued?.client??'installed-local'};
  if(issued && !same(issued,principal))return denied;
  const current=async(v:Value,p:Principal)=>{
    if(!same(p,principal)||await resolve(v)!==sponsor)return false;
    const live=await ownerLineage(v,site,sponsor,agent);
    return !!live && live.ownerEpoch===chain.ownerEpoch && live.credentialsEpoch===chain.credentialsEpoch;
  };
  const manual=localManual({...settings,store:forms?.store??'',reviews:formsGuideReviews,registry:forms?.registry??empty,
    operations:{hold(p,d,_target,use){
      return database.transact(async value=>{
        if(!await current(value,p))throw Error('No owner grant');
        const scope={...p,destination:p.stage,resource:'core/docs',restrictions:signature([p,d.revision]),
          source:{kind:'core' as const,revision:d.revision}};
        const review={...p,access:'read' as const,authenticated:true as const,current:true as const,
          expires:Math.min(Date.now()+5000,...chain.links.map(l=>l.expires==='never'?Infinity:l.expires))};
        let approval:GuideBinding|undefined;
        if(forms)approval=await forms.registry.withCurrent(value,site,p.stage,async b=>structuredClone(b));
        return use({scope,client:p.client,grant:p.grant,transaction:{value,review,
          ...(approval?{approval:{agent,access:review.access,binding:approval}}:{})},
          saved:manual.pins.review(scope,'full',manual.modules.map(m=>m.descriptor),null),
          now:Date.now,allowed:async()=>current(value,p)});
      });
    }}});
  const modules=[...manual.modules];
  if(settings.stageOperations) {
    const registered = installedTestStage(database,settings.stageOperations,current);
    modules.push(...registered.modules);
    const mount = settings.stageOperations.commands;
    if (mount && mount.site === site && mount.installation === installation)
      modules.push(installedReleaseCommands(database, settings.stageOperations, registered.inventory, mount, current,
        signature([String(chain.ownerEpoch), String(chain.credentialsEpoch)])));
  }
  if(forms) {
    modules.push(pluginOperation(database,forms,current,false));
    if(forms.agent)modules.push(pluginOperation(database,forms,current,true));
    const exportsFor=forms.agent?.exportHost?.bind(forms.agent);
    if(exportsFor)modules.push(formsExportOperation({
      hold(p,d,target,use){
        return database.transact(async value=>{
          if(p.stage!=='test'||!await current(value,p))throw Error('Unavailable');
          const result=await forms.registry.withCurrent(value,p.site,p.stage,async held=>{
            const b=structuredClone(held);
            if(b.state!=='active'||b.stage!=='test'||b.site!==p.site||!Number.isSafeInteger(b.generation)||
              b.generation<1||!/^[a-f0-9]{64}$/.test(b.release)||b.guideSeal!==guideSeal(formsGuideReviews[1]!)||
              !same(b.pin,formsGuideReviews[1]!.pin))throw Error('Unavailable');
            return exportsFor(value,structuredClone(b)).hold(p,d,target,resource=>{
              if(resource.scope.resource!==b.release)throw Error('Unavailable');
              return use({...resource,allowed:async descriptor=>
                await resource.allowed(descriptor)&&await current(value,p)&&same(b,held)});
            });
          });
          if(result===undefined)throw Error('Unavailable');
          return result;
        });
      },
    }));
  }
  if(seo)modules.push(...installedSeo(database,seo,current));
  const api=composeOperations(modules,[])(principal);
  if(name!=='list')return api.call(name,input);
  const tools=await api.list();
  return {status:'ok',tools:await database.transact(v=>current(v,principal))?tools:[]};
}
