// Private operator composition. No credential, callback or host hook from argv.
import {installedHttps} from './mcp/installed-https.ts';
import {privateTestIssuer} from './mcp/owner-enrolment.ts';
import {registeredIssuer} from './mcp/generation.ts';
import {createServer} from 'node:https';
import {X509Certificate,createPrivateKey} from 'node:crypto';
import {once} from 'node:events';
import {heldPlan} from '../../bridge/src/keeper-off.ts';
import {installedTestRuntime} from './installed-test.ts';
import {registration,type Registration} from './mcp/registered-client.ts';

const ip='127.0.0.1';
type Runtime=Parameters<typeof installedTestRuntime>;
export type TestTLS={cert:Buffer;key:Buffer};
function need(v:unknown):asserts v{if(!v)throw Error('Private Test operator unavailable');}

export function localRegistration(input:Registration){
  const client=registration(input),url=new URL(client.origin);
  need(url.hostname===ip && Number(url.port)>=1024 && url.host===ip+':'+url.port);
  const callback=new URL(client.callback);
  need(callback.hostname===ip||callback.hostname==='localhost'||callback.hostname==='[::1]');
  return client;
}

export function operatorRequest(origin:string,method:string,path:string,raw:string[],body:Buffer,signal:AbortSignal){
  signal.throwIfAborted();
  const url=new URL(path,origin);
  need((method==='GET'||method==='POST') && path.startsWith('/')&&!path.startsWith('//')&&
    url.origin===origin && url.pathname+url.search===path && !path.includes('\\') && !path.includes('#') &&
    body.length<=131072 && !(method==='GET'&&body.length) && raw.length%2===0);
  const headers=new Headers(),seen=new Set<string>();
  for(let i=0;i<raw.length;i+=2){
    const key=raw[i]!.toLowerCase(),value=raw[i+1]!;
    need(!seen.has(key) && !/^(forwarded$|x-forwarded-|x-real-|x-wiblet-|proxy-|upgrade$|expect$|trailer$|transfer-encoding$)/.test(key));
    seen.add(key);
    if(key==='host')need(value===url.host);
    else if(key==='content-length')need(value===String(body.length));
    else if(key==='connection')need(/^(keep-alive|close)$/i.test(value));
    else if(['accept','authorization','content-type','cookie','origin','mcp-protocol-version','mcp-method','mcp-name','mcp-session-id','last-event-id','user-agent'].includes(key))
      headers.set(key,value);
  }
  need(seen.has('host') && (!body.length||seen.has('content-length')) &&
    (!headers.has('origin')||headers.get('origin')===origin));
  if(body.length)headers.set('content-length',String(body.length));
  return new Request(url,{method,headers,signal,...(body.length?{body:new Uint8Array(body)}:{})});
}

// The signed plan and actual MFA admission must already be live. TLS material is
// supplied from operator custody. This function never registers or approves a client.
export async function listenTestOwner(installation:Runtime[0],source:Runtime[1]&{issuer:Registration},tls:TestTLS){
  const issuer=Object.freeze({...source.issuer});
  const held=heldPlan(source.supervisor);
  await held.current();
  return bindOwner(issuer,tls,()=>installedTestRuntime(installation,{...source,issuer,ownerConnections:true}),held.current);
}

type App=Pick<Awaited<ReturnType<typeof installedTestRuntime>>,'handleHttps'|'signal'|'stop'>;
export async function startResumed(ticket:object,database:Parameters<typeof installedHttps>[0],tls:TestTLS){
  const {takeResume}=await import('./test-owner-signer.ts');
  const {review,stage,controller,signal,secret}=takeResume(ticket);
  const {installation,site,owner}=review.retained.stamp.scope;
  const source=privateTestIssuer(registeredIssuer({installation,workspace:'main',site,stage:'test'},review.issuer),
    {registry:stage.registry,signal});
  const verify=async()=>{
    try{await stage.verify();}catch(error){controller.abort();throw error;}
  };
  await verify();
  const remote=await installedHttps(database,secret,site,{...source,async readIssued(v,g){
    const row=await source.readIssued(v,g);
    return row?.principal.sponsor===owner?row:null;
  }},{installation},signal);
  try{
    const listener=await bindOwner(review.issuer,tls,async()=>({signal,handleHttps:remote.handle,
      async stop(){controller.abort();await remote.close();}}),verify);
    // Detect external revocation even when the desktop is idle.
    const poll=async()=>{
      if(signal.aborted)return;
      try{await verify();}catch{return;}
      if(!signal.aborted)timer=setTimeout(poll,10000).unref();
    };
    let timer=setTimeout(poll,10000).unref();
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    signal.throwIfAborted();
    return listener;
  }catch(e){controller.abort();await remote.close();throw e;}
}


async function bindOwner<T extends App>(issuer:Registration,tls:TestTLS,start:()=>Promise<T>,current:()=>Promise<void>){
  const {origin}=localRegistration(issuer),port=Number(new URL(origin).port);
  const cert=Buffer.from(tls.cert),key=Buffer.from(tls.key),leaf=new X509Certificate(cert);
  const expires=leaf.validToDate.getTime();
  need(leaf.checkIP(ip)===ip && leaf.validFromDate.getTime()<=Date.now() && Date.now()<expires &&
    leaf.checkPrivateKey(createPrivateKey(key)));
  const app=await start();
  const check=async()=>{
    app.signal.throwIfAborted();
    await current();
    need(Date.now()<expires && !app.signal.aborted);
  };
  let closing:Promise<void>|undefined;
  try{
    const handle=app.handleHttps;
    need(handle);
    const server=createServer({cert,key,minVersion:'TLSv1.2',maxHeaderSize:16384,requestTimeout:15000,
      headersTimeout:10000,handshakeTimeout:10000},async(req,res)=>{
      const abort=new AbortController();
      res.once('close',()=>{if(!res.writableFinished)abort.abort();});
      const signal=AbortSignal.any([app.signal,abort.signal,AbortSignal.timeout(15000)]);
      try{
        need(!closing && req.socket.remoteAddress===ip && req.socket.localAddress===ip && req.socket.localPort===port);
        const parts:Buffer[]=[];let size=0;
        for await(const part of req){need((size+=part.length)<=131072);parts.push(part);}
        const request=operatorRequest(origin,req.method??'',req.url??'',req.rawHeaders,Buffer.concat(parts),signal);
        await check();
        const response=await handle(request,ip);
        if(!response){res.writeHead(404,{'cache-control':'no-store'});res.end();return;}
        const bytes=Buffer.from(await response.arrayBuffer());
        need(bytes.length<=1048576);
        await check();signal.throwIfAborted();need(!closing);
        response.headers.forEach((v,k)=>{
          if(!['set-cookie','connection','transfer-encoding','content-length'].includes(k))res.setHeader(k,v);
        });
        const cookies=response.headers.getSetCookie();
        if(cookies.length)res.setHeader('set-cookie',cookies);
        res.setHeader('cache-control','no-store');
        res.writeHead(response.status);res.end(bytes);
      }catch{res.destroy();}
    });
    server.on('checkContinue',(_request,response)=>{response.writeHead(417);response.end();});
    server.maxConnections=16;
    server.setTimeout(15000,s=>s.destroy());
    function stop(){
      app.signal.removeEventListener('abort',lost);
      return closing??=(async()=>{
        const done=new Promise<void>(resolve=>server.close(()=>resolve()));
        server.closeAllConnections();
        await Promise.all([done,app.stop()]);
      })();
    }
    function lost(){void stop().catch(()=>{});}
    try{
      await check();
      const ready=once(server,'listening');
      server.listen({host:ip,port,exclusive:true});
      await ready;
      server.on('error',lost);
      app.signal.addEventListener('abort',lost,{once:true});
      await check();
      const {handleHttps:_,...local}=app;
      return {...local,https:origin,stop};
    }catch(error){await stop();throw error;}
  }catch(error){await app.stop();throw error;}
}
