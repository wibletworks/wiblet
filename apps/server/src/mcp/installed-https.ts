import {issuedWindow} from './access-instance.ts';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as same} from 'node:util';
import {identityPool,draftsPool,type ServingSettings} from '../database.ts';
import {signingIn} from '../account.ts';
import {strictSessions,CLIENT_ADDRESS} from '../identity.ts';
import {ownerLineage} from '../owner-lineage.ts';
import {unifiedDrafts} from './unified-drafts.ts';
import type {InstalledOperations} from './installed-routes.ts';
import {ownerHost,type OwnerRuntime} from './owner-host.ts';
import {endpoints,type Binding} from './network.ts';
import type {AuthenticatedPrincipal as Principal} from './dispatch.ts';
import type {Value,Host} from '../../../../internal/persistence/gateway.ts';

type Issued={
  principal:Principal;ownerEpoch:bigint;credentialsEpoch:bigint;mode:'owner-v1';
};
export type ApprovedIssuer={
  origin:string;callback:string;clientId:string;
  render:OwnerRuntime['render'];candidates:OwnerRuntime['candidates'];
  // The durable issuer must hold the current client approval, grant and
  // deployment until commit. The selected ID alone never confers authority.
  readIssued(value:Value,grantId:string):Promise<Issued|null>;
};

export async function currentIssued(value:Value,source:ApprovedIssuer,target:Binding,
    installation:string,site:string){
  const row=structuredClone(await source.readIssued(value,target.grantId));
  if(!row||row.mode!=='owner-v1')return null;
  const p=row.principal;
  if(p.installation!==installation||p.workspace!=='main'||p.site!==site||p.stage!=='test'||
    p.grant!==target.grantId||p.client!==target.clientId||p.sponsor!==target.creatorId||
    !p.agent||p.agent===p.sponsor)return null;
  const held=await ownerLineage(value,site,p.sponsor,p.agent);
  if(!held||held.ownerEpoch!==row.ownerEpoch||held.credentialsEpoch!==row.credentialsEpoch)return null;
  return row;
}

// One instance per HTTPS origin. The local listener never forwards arbitrary
// browser requests to this handler and no client can supply a principal.
export async function installedHttps(database:ServingSettings,secret:string,site:string,
    source:ApprovedIssuer,operations:Omit<InstalledOperations,'identity'|'drafts'|'origin'>,signal:AbortSignal){
  const {origin}=source;
  endpoints(origin);
  signal.throwIfAborted();
  const accounts=identityPool(database),drafts=draftsPool(database);

  let closing:Promise<void>|undefined;
  function close(){
    signal.removeEventListener('abort',lost);
    return closing??=Promise.all([accounts.end(),drafts.end()]).then(()=>{});
  }
  function lost(){void close().catch(()=>{});}
  signal.addEventListener('abort',lost,{once:true});
  try{
    await strictSessions(accounts,true);
    const {identity,handle:router}=ownerHost({identity:accounts,drafts},secret,
      {installation:operations.installation,workspace:'main',stage:'test',site},source,
      issuedRuntime(site,source,()=>({...operations,origin,drafts,identity}),signal,()=>!!closing));
    signal.throwIfAborted();
    return {close,async handle(request:Request,peer?:string){
      if(closing||signal.aborted||new URL(request.url).origin!==origin)return new Response(null,{status:403});
      const url=new URL(request.url);
      if(request.method==='GET' && url.pathname==='/mcp/consent.js' && !url.search)
        return new Response(readFileSync(new URL('./owner-screen.js',import.meta.url),'utf8'),{headers:{
          'content-type':'text/javascript; charset=utf-8','x-content-type-options':'nosniff',
          'cache-control':'no-store','cross-origin-resource-policy':'same-origin'}});
      if(url.pathname==='/api/auth/sign-in/email'||url.pathname==='/api/auth/sign-out'){
        const refused=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
        if(request.method!=='POST'||url.search||request.headers.get('origin')!==origin||
          request.headers.has('authorization')||!peer||request.headers.get('content-type')?.split(';')[0]!=='application/json')
          return refused(403);
        const length=Number(request.headers.get('content-length'));
        if(!Number.isSafeInteger(length)||length<=0||length>8192)return refused(413);
        try{
          const wire=await request.arrayBuffer();
          if(wire.byteLength!==length)return refused(400);
          const {email,password,authenticator}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(wire));
          const login=url.pathname.endsWith('/email');
          const current=login?await signingIn(accounts,email):null;
          const headers=new Headers({origin,'content-type':'application/json',[CLIENT_ADDRESS]:peer});
          if(!login)headers.set('cookie',request.headers.get('cookie')??'');
          const result=await identity.handle(new Request(url,{method:'POST',headers,
            body:JSON.stringify(login?{email,password}:{})}),authenticator);
          if(!result.ok)return refused(result.status===429?429:401);
          if(current){
            const {token}=await result.json() as {token?:unknown};
            if(typeof token!=='string'||!await current(token))return refused(401);
          }
          if(signal.aborted||closing)return refused(403);
          const out=new Headers({'cache-control':'no-store'});
          for(const cookie of result.headers.getSetCookie())out.append('set-cookie',cookie);
          return Response.json({ok:true},{headers:out});
        }catch{return refused(400);}
      }
      return router(request);
    }};
  }catch(error){await close();throw error;}
}

// Construct only inside the trusted management host. No caller-supplied
// principal or raw bearer enters the operation dispatcher.
export function issuedRuntime(site:string,source:ApprovedIssuer,settings:()=>InstalledOperations,
    signal:AbortSignal,closed:()=>boolean):OwnerRuntime{
  const issued=new WeakMap<Value,{binding:Binding;row:Issued}>();
  function dispatch<T>(v:Value,actor:string,runTool:(api:ReturnType<typeof unifiedDrafts>)=>Promise<T>){
    const operations=settings();
    const selected=issued.get(v);
    if(!selected||selected.row.principal.agent!==actor)throw Error('Unbound grant');
    const check=async()=>{
      if(closed()||signal.aborted||!same(await currentIssued(v,source,selected.binding,operations.installation,site),selected.row)
        ||signal.aborted||closed())throw Error('Issued authority unavailable');
    };
    const proof:Host={transact:async run=>{
      await check();
      // The enclosing issuer transaction outlives each catalogue hold.
      // Roll back a failed hold even when discovery catches the refusal.
      await v('SAVEPOINT installed_operation',[]);
      try{
        const result=await run(v);
        await check();
        await v('RELEASE SAVEPOINT installed_operation',[]);
        return result;
      }catch(error){
        await v('ROLLBACK TO SAVEPOINT installed_operation',[]);
        await v('RELEASE SAVEPOINT installed_operation',[]);
        throw error;
      }
    }};
    const p=selected.row.principal;
    return issuedWindow(v,p,check,()=>runTool(unifiedDrafts(operations.drafts,proof,site,actor,operations,p)));
  }
  return {
    candidates:(...a)=>source.candidates(...a),render:(...a)=>source.render(...a),
    async read(v,target,binding){
      const row=await currentIssued(v,source,binding,target.installation,target.site);
      if(!row||signal.aborted||closed())return null;
      issued.set(v,{row,binding});
      return {actor:row.principal.agent,label:row.principal.agent};
    },
    async list(v,_target,actor){
      return dispatch(v,actor,api=>api.list());
    },
    async call(v,_target,actor,name,input){
      return dispatch(v,actor,api=>api.call(name,input));
    },
  };
}
