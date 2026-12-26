// No credentials are accepted here. The caller supplies the live credential
// host (local) or the current issuer transaction (registered HTTPS).
import type {CallToolResult,Tool} from '@modelcontextprotocol/server';
import type {Host,Value} from '../../../../internal/persistence/gateway.ts';
import {agentDraftHost} from '../agent-draft-host.ts';
import {agentDrafts,recordDraftRefusal} from '../agents.ts';
import {draftByName,draftName} from './draft-routes.ts';
import {draftTools,presentDraft,type SchemaResult,type SetFieldResult} from './handler.ts';
import type {AuthenticatedPrincipal} from './dispatch.ts';
import {installedCall,type InstalledOperations} from './installed-routes.ts';

type Action=NonNullable<ReturnType<typeof draftByName>>;
const tools=draftTools();
// Reach flags alone do not prove the sponsor still has a writable field.
// EXISTS only asks whether any authorized target remains. Never return counts.
async function visible(v:Value,site:string,actor:string,issued?:AuthenticatedPrincipal){
  // A valid local proof may have waited past its deadline in the request queue.
  // Return only an audit marker for that exact independent non-owner delegation.
  const raw=await v(`SELECT CASE WHEN d.expires_at>clock_timestamp() THEN json_build_object(
    'sponsor',d.sponsor,'owner',coalesce(r.owner_v1,false),'reach',r.actor IS NOT NULL,
    'pins',r.permissions->'operations',
    'independent',d.issuer IS NULL AND r.permissions IS NULL,
    'add',coalesce(r.adds AND EXISTS(SELECT FROM jsonb_array_elements(agent_site($1,$2)->'collections') c
          WHERE c->>'mayAdd'='true'),false),
    'read',EXISTS(SELECT FROM site_drafts s WHERE s.site=$1
          AND cardinality(granted_fields($1,s.name,$2,'read'))>0),
    'save',EXISTS(SELECT FROM site_drafts s WHERE s.site=$1
          AND granted_fields($1,s.name,$2,'save') && granted_fields($1,s.name,$2,'read')))
    WHEN d.issuer IS NULL AND NOT coalesce(r.owner_v1,false)
      THEN json_build_object('expiredIndependent',true) END
    FROM delegations d LEFT JOIN agent_reaches r USING(actor)
    WHERE d.site=$1 AND d.actor=$2`,[site,actor]);
  if(!raw)return;
  const row=JSON.parse(raw);
  if(!issued && row?.expiredIndependent===true)return {selected:[],ordinary:false,restricted:true};
  if(!row?.sponsor || issued && (row.sponsor!==issued.sponsor || row.owner!==true))return;
  const allowed:Record<Action,boolean>={
    readSite:row.reach===true,find:row.reach===true,
    readEntry:row.reach===true&&row.read===true,
    readSchema:row.reach===true?row.read===true:row.save===true,
    setField:row.save===true,saveFields:row.reach===true&&row.save===true,
    create:row.reach===true&&row.add===true,
  };
  const selected=tools.filter(t=>allowed[draftByName(t.name)!] &&
    (row.pins===null || Array.isArray(row.pins)&&row.pins.includes(t.name)));
  return {
    selected,
    ordinary:!issued && row.owner===false && row.independent===true && row.pins===null,
    restricted:!!issued || row.owner===true || row.independent===false || row.pins!==null,
  };
}

class Outside extends Error {}
export function unifiedDrafts(pool:InstalledOperations['drafts'],database:Host,site:string,agent:string,
    installed?:InstalledOperations,issued?:AuthenticatedPrincipal){
  const bound=!issued || (!!installed && issued.installation===installed.installation &&
    issued.workspace==='main' && issued.stage==='test' && issued.site===site && issued.agent===agent &&
    !!issued.client && !!issued.grant && !!issued.sponsor && issued.sponsor!==agent);
  const held=agentDraftHost(database,agent,site);
  const offered=()=>held.transact(v=>visible(v,site,agent,issued));
  async function list():Promise<Tool[]>{
    if(!bound)return [];
    const extra=installed && await installedCall(installed,database,site,agent,'list',{},issued);
    const current=(await offered())?.selected??[];
    return [...structuredClone(current),...(extra && 'tools' in extra?extra.tools:[])] as Tool[];
  }
  async function raw(action:Action,input:unknown){
    if(!bound)return {status:'denied'} as const;
    const name=draftName(action);
    // Re-authorize inside each actual gateway transaction. The existing gateway
    // checks the specific draft, collection, fields, revision and replay key.
    // Expiry while reading optional guidance must not add a second outcome.
    let advice=true,decided=false;
    const guarded:Host={transact:async run=>{
      const result=await held.transact(async v=>{
        const grant=await visible(v,site,agent,issued);
        if(!grant)return new Outside();
        // Discovery is not the legacy refusal protocol. The original gateway
        // enforces field loans and read-only reaches and records their refusals.
        if(grant.ordinary)return run(v);
        if(!grant.selected.some(t=>t.name===name)){
          if(!decided && grant.restricted && (action==='setField'||action==='saveFields'||action==='create')){
            const given=Object(input);
            await recordDraftRefusal(v,agent,site,action==='create'?null:given.draftId,given.operationId,'denied');
          }
          return new Outside();
        }
        if(!grant.selected.some(t=>t.name==='core_entry_read_v1'))advice=false;
        return run(v);
      });
      // Let the held transaction commit its refusal before stopping dispatch.
      if(result instanceof Outside)throw result;
      return result;
    }};
    try{
      const result=await agentDrafts(pool,agent,site,guarded,()=>{decided=true;})[action](input);
      // A write pin does not authorize field guidance or revision history.
      if(!advice && (action==='saveFields'||action==='create')){
        if(result.status==='saved')return {status:result.status,revision:result.revision};
        if(result.status==='created')return {status:result.status,revision:result.revision,draftId:result.draftId};
        return {status:result.status};
      }
      return result;
    }
    catch(error){if(error instanceof Outside)return {status:'denied'} as const;throw error;}
  }
  async function call(name:string,input:Record<string,unknown>):Promise<CallToolResult>{
    const action=draftByName(name);
    if(!bound||name==='list')return {isError:true,content:[{type:'text',text:'Denied'}]};
    if(!action){
      const result=installed?await installedCall(installed,database,site,agent,name,input,issued):{status:'denied'};
      return {isError:result.status!=='ok',content:[{type:'text',text:JSON.stringify(result)}]};
    }
    // Format through the stdio validation and presentation code. Do not let
    // its transport-error handling commit a failed outer issuer transaction.
    let failed=false;
    const send=async(args:unknown)=>{
      try{return await raw(action,args);}
      catch(error){failed=true;throw error;}
    };
    const result=await presentDraft(name,input,
      async x=>await send(x) as SetFieldResult,async x=>await send(x) as SchemaResult,
      async (_path,x)=>({status:200,said:await send(x)}));
    if(failed || !result)throw Error('Draft transaction failed');
    return result as CallToolResult;
  }
  return {list,raw,call};
}
