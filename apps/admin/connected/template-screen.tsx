import {useEffect,useRef,useState} from 'react';
import {PluginScreen,type PageProps} from '../src/ui/PluginPage.tsx';
import {PageHead} from '../src/ui/parts.tsx';
import type {Installation} from './connection.ts';

type Menu=NonNullable<Installation['template']>;
type View={guides:{path:string;text:string}[]}|{props:Omit<PageProps,'retry'>};

export function TemplateScreen({menu,site,person}:{menu:Menu;site:string;person:string}){
  const [view,set]=useState<View>();
  const [error,fail]=useState(false);
  const [busy,wait]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const used=useRef('');
  useEffect(()=>{
    function clear(){pending.current?.abort();pending.current=null;set(undefined);wait(false);}
    const hide=()=>{if(document.hidden)clear();};
    const end=setTimeout(clear,Math.max(0,Math.min(900000,menu.expires-Date.now())));
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',clear);
    return ()=>{clearTimeout(end);document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',clear);clear();};
  },[menu.expires]);
  useEffect(()=>{
    // The installation poll normally renews this every four seconds.
    const stale=setTimeout(()=>{
      pending.current?.abort();set(undefined);fail(true);
    },Math.max(0,Math.min(8500,menu.checked+8500-Date.now())));
    return ()=>clearTimeout(stale);
  },[menu.checked]);
  async function open(action:'guides'|'browse'){
    if(pending.current||document.hidden||Date.now()>=menu.expires)return;
    const key={stage:'test',id:menu.id,pin:menu.pin,action};
    if(action==='browse'){
      if(!menu.ticket||used.current===menu.ticket)return;
      used.current=menu.ticket;
    }
    const controller=new AbortController();
    pending.current=controller;
    set(undefined);wait(true);fail(false);
    try{
      const response=await fetch('/api/plugins/template/read',{method:'POST',credentials:'same-origin',
        mode:'same-origin',cache:'no-store',redirect:'error',headers:{'content-type':'application/json'},
        body:JSON.stringify(action==='browse'?{...key,ticket:menu.ticket}:key),
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
      if(!response.ok||!response.headers.get('cache-control')?.includes('no-store'))throw Error();
      const value:View=await response.json();
      if(action==='browse'){
        if(!('props' in value))throw Error();
        const {access,catalogue,pageId}=value.props;
        if(access.person!==person||access.site!==site||access.stage!=='test'||catalogue.reg.pin!==menu.pin||
          catalogue.reg.plugin!==menu.id||pageId!==menu.id+'.all')throw Error();
      }else if(!('guides' in value)||value.guides.length!==2)throw Error();
      if(!controller.signal.aborted&&!document.hidden&&Date.now()<menu.expires)set(value);
    }catch{if(!controller.signal.aborted)fail(true);}
    finally{if(pending.current===controller){pending.current=null;wait(false);}}
  }
  const ready=!!menu.ticket&&menu.ticket!==used.current;
  return <>
    {(!view||'guides' in view)&&<PageHead title={menu.name}/>}
    <div className="wb-body">
      <p>Private Test · {ready?'One approved read is available.':'A new read needs operator approval.'}</p>
      <button className="wb-button" type="button" disabled={busy||!ready} onClick={()=>void open('browse')}>Read entries</button>{' '}
      <button className="wb-button" type="button" disabled={busy} onClick={()=>void open('guides')}>Plugin guides</button>
      {error&&<p role="alert">This Test view is unavailable. Check the current approval.</p>}
      {view&&'guides' in view&&view.guides.map(g=><section key={g.path}>
        <h2>{g.path==='guides/use.md'?'Using the plugin':'Developer guide'}</h2>
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{g.text}</pre>
      </section>)}
    </div>
    {view&&'props' in view&&<PluginScreen {...view.props} retry={()=>void open('browse')}/>}
  </>;
}
