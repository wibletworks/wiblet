// Local desktop OAuth client. No installer, database, token files or implicit grants.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { auth,Client,StreamableHTTPClientTransport,validateAuthorizationResponseIssuer,type OAuthClientProvider } from '@modelcontextprotocol/client';
import { Server } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { draftByName } from './draft-routes.ts';
import { testDesktop } from './test-desktop.ts';

const scope='mcp offline_access';
type Config=ReturnType<typeof testDesktop>;
function need(value:unknown):asserts value { if(!value)throw Error('Private Test connection refused'); }

export function returned(raw:string,callback:string,state:string,issuer:string){
  need(raw.startsWith('/callback?')&&!raw.includes('#'));
  const url=new URL(raw,callback),q=url.searchParams;
  need(url.origin+url.pathname===callback&&q.size===3&&q.get('state')===state&&q.get('code')&&q.get('iss')===issuer);
  validateAuthorizationResponseIssuer({iss:issuer,expectedIssuer:issuer,issParameterSupported:true});
  return q;
}

export function privateFetch(plan:Config,send:(r:Request)=>Promise<Response>){
  return async(url:URL|string,init?:RequestInit)=>{
    const r=new Request(url,{...init,redirect:'error',credentials:'omit',signal:AbortSignal.any([
      AbortSignal.timeout(30000),...(init?.signal?[init.signal]:[])])});
    const metadata=r.url===plan.metadata||r.url===plan.issuer.origin+'/.well-known/oauth-authorization-server/api/auth';
    need(!r.headers.has('cookie')&&!r.headers.has('host')&&
      ((metadata&&r.method==='GET')||(r.url===plan.authorizationServer+'/oauth2/token'&&r.method==='POST')||
       (r.url===plan.resource&&['GET','POST'].includes(r.method))));
    const response=await send(r);
    need(!response.redirected&&!response.headers.has('location')&&(response.status<300||response.status>=400));
    return response;
  };
}

export async function connectDesktop(plan:Config,callback:string,send:(r:Request)=>Promise<Response>,
    consent:(url:URL,state:string)=>Promise<URLSearchParams>){
  const {clientId}=plan.issuer,resource=new URL(plan.resource);
  const fetchFn=privateFetch(plan,send);
  const challenge=await fetchFn(resource);
  need(challenge.status===401&&challenge.headers.get('www-authenticate')?.includes('resource_metadata="'+plan.metadata+'"'));
  const state=randomUUID();
  let tokens:Parameters<OAuthClientProvider['saveTokens']>[0]|undefined;
  let verifier='',authorization:URL|undefined;
  const provider:OAuthClientProvider={
    redirectUrl:callback,clientMetadata:{redirect_uris:[plan.issuer.callback],client_name:clientId,scope,
      token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']},
    clientInformation:()=>({client_id:clientId}),tokens:()=>tokens,saveTokens(t){tokens=t;},
    state:()=>state,redirectToAuthorization(url){authorization=url;},
    saveCodeVerifier(v){verifier=v;},codeVerifier:()=>verifier,sdkLogger:{},
  };
  need(await auth(provider,{serverUrl:resource,resourceMetadataUrl:new URL(plan.metadata),scope,fetchFn})==='REDIRECT'&&authorization&&verifier);
  const q=authorization.searchParams;
  need(authorization.origin+authorization.pathname===plan.authorizationServer+'/oauth2/authorize'&&
    !authorization.username&&!authorization.password&&!authorization.hash&&new Set(q.keys()).size===q.size&&
    q.get('state')===state&&q.get('client_id')===clientId&&q.get('resource')===plan.resource&&q.get('scope')===scope&&
    q.get('redirect_uri')===callback&&q.get('code_challenge_method')==='S256'&&q.get('code_challenge'));
  const params=await consent(authorization,state);
  const transport=()=>new StreamableHTTPClientTransport(resource,{authProvider:provider,fetch:fetchFn});
  await transport().finishAuth(returned('/callback?'+params.toString(),callback,state,plan.authorizationServer));
  need(tokens?.access_token&&tokens.refresh_token);
  const client=new Client({name:'wiblet-test',version:'1'},{versionNegotiation:{mode:{pin:'2026-07-28'}}});
  try{await client.connect(transport());return client;}
  catch{await client.close();throw Error('MCP connection failed');}
}

async function signIn(plan:Config){
  need(process.platform==='darwin'&&process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0');
  const listener=createServer({requestTimeout:10000,headersTimeout:8000,maxHeaderSize:8192});
  listener.listen(0,'127.0.0.1');
  try{
    await once(listener,'listening');
    const address=listener.address();
    need(address&&typeof address==='object'&&address.address==='127.0.0.1');
    const host='127.0.0.1:'+address.port,callback='http://'+host+'/callback';
    return await connectDesktop(plan,callback,r=>fetch(r),async(url,state)=>{
      let resolve!:(params:URLSearchParams)=>void,reject!:(error:Error)=>void;
      const answer=new Promise<URLSearchParams>((yes,no)=>{resolve=yes;reject=no;});
      listener.on('request',(request,response)=>{
        response.setHeader('cache-control','no-store');
        response.setHeader('referrer-policy','no-referrer');
        response.setHeader('content-type','text/plain; charset=utf-8');
        try{
          need(request.method==='GET'&&request.socket.remoteAddress==='127.0.0.1'&&request.headers.host===host);
          const raw=request.url??'';
          if(raw.startsWith('/callback?')){
            const q=new URL(raw,callback).searchParams;
            if(q.get('state')===state&&q.get('error'))reject(Error('Access declined'));
          }
          const params=returned(raw,callback,state,plan.authorizationServer);
          response.end('Return to your MCP client to check the connection.');
          resolve(params);
        }catch{response.writeHead(400).end('Connection not completed.');}
      });
      const timer=setTimeout(()=>reject(Error('Sign-in timed out')),120000);
      try{
        void promisify(execFile)('/usr/bin/open',[url.href],{timeout:10000}).catch(()=>reject(Error('Browser unavailable')));
        return await answer;
      }finally{clearTimeout(timer);}
    });
  }finally{listener.close();listener.closeAllConnections();}
}

export function draftAccess(client:Pick<Client,'listTools'|'callTool'>){
  const visible=async()=> (await client.listTools()).tools.filter(t=>draftByName(t.name));
  return {visible,async call(name:string,args:Record<string,unknown>){
    need(draftByName(name)&&(await visible()).some(t=>t.name===name));
    return client.callTool({name,arguments:args});
  }};
}

async function main(){
  const [mode,origin,id,...extra]=process.argv.slice(2);
  need((mode==='--check'||mode==='--stdio')&&origin&&id&&!extra.length);
  const plan=testDesktop(origin,id);
  const client=await signIn(plan);
  const access=draftAccess(client);
  if(mode==='--check'){
    try{
      const site=await access.call('core_site_read_v1',{});
      need(!site.isError&&(site.structuredContent as {status?:string}|undefined)?.status==='ok');
      console.log('Private Test site read succeeded.');
    }finally{await client.close();}
    return;
  }
  const handle=serveStdio(()=>{
    const server=new Server({name:'wiblet-test-drafts',version:'1'},{capabilities:{tools:{}}});
    server.setRequestHandler('tools/list',async()=>{
      try{return {tools:await access.visible()};}catch{throw Error('Reconnect to private Test.');}
    });
    server.setRequestHandler('tools/call',async({params})=>{
      try{return await access.call(params.name,params.arguments??{});}
      catch{throw Error('Check the draft before retrying. Reconnect if necessary.');}
    });
    return server;
  });
  process.stdin.once('end',()=>{void handle.close().finally(()=>client.close());});
}
if(import.meta.main)main().catch(()=>{
  console.error('Private Test unavailable. Check the trusted origin, client registration, MFA and active grant. Start again to reconnect.');
  process.exitCode=1;
});
