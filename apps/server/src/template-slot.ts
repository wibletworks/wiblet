// One operator-controlled Test selection. Only reader is passed to serve.
// No browser API issues decisions, changes scope or accepts proofs.
import {randomUUID} from 'node:crypto';
import type {Session} from './identity.ts';
import type {templatePage} from '../../admin/src/template-page.ts';
type Props=NonNullable<ReturnType<typeof templatePage>>;
type Subject={site:string;installation:string;session:Pick<Session,'actor'|'id'>};
type Mount=Subject & {plugin:string;pin:string;expires:number;signal:AbortSignal;
  current():Promise<{name:string;guides:{path:string;text:string}[]}>};
type Armed={id:string;run:()=>Promise<Props>;until:number};
function need(ok:unknown):asserts ok {if(!ok)throw Error('Unavailable Test page');}
export function templateSlot(){
  let active:Mount|undefined,armed:Armed|undefined,spent=false,busy=false;
  let pending:ReturnType<Mount['current']>|undefined;
  function current(subject:Subject,m:Mount|undefined):asserts m is Mount {
    need(m&&m===active&&!m.signal.aborted&&Date.now()<m.expires&&
      subject.site===m.site&&subject.installation===m.installation&&
      subject.session.id===m.session.id&&subject.session.actor===m.session.actor);
  }
  const reader={
    async menu(subject:Subject){
      const m=active;
      try{
        current(subject,m);
        pending??=m.current().finally(()=>{pending=undefined;});
        const {name}=await pending;
        current(subject,m);
        return {name,id:m.plugin,pin:m.pin,expires:m.expires,checked:Date.now(),
          ticket:armed&&Date.now()<armed.until?armed.id:null};
      }catch{return undefined;}
    },
    async read(subject:Subject,wire:string){
      const m=active;
      current(subject,m);
      need(!busy);
      const key={stage:'test',id:m.plugin,pin:m.pin};
      const docs=wire===JSON.stringify({...key,action:'guides'});
      const next=armed;
      if(!docs){
        need(next&&Date.now()<next.until&&wire===JSON.stringify({...key,action:'browse',ticket:next.id}));
        armed=undefined;
      }
      busy=true;
      try{
        const result=docs?{guides:(await m.current()).guides}:{props:await next!.run()};
        if(!docs)await m.current();
        current(subject,m);
        if(!docs)need(Date.now()<next!.until);
        return result;
      }finally{busy=false;}
    },
  };
  return {reader:Object.freeze(reader),mount(input:Mount){
    need(!spent&&input.session.id&&input.session.actor&&input.site&&input.installation);
    const m={...input,session:{...input.session}};
    spent=true;active=m;
    const close=()=>{active=undefined;armed=undefined;};
    m.signal.addEventListener('abort',close,{once:true});
    current(m,m);
    return {close,arm(run:Armed['run']){
      current(m,m);
      need(!busy&&(!armed||Date.now()>=armed.until));
      armed={id:randomUUID(),until:Math.min(m.expires,Date.now()+60000),run};
    }};
  }};
}
export type TemplateSlot=ReturnType<typeof templateSlot>;

// The listener has already enforced the host, JSON type and 512-byte limit.
export async function readTemplate(reader:TemplateSlot['reader'],installation:string,site:string,
    current:()=>Promise<Subject['session']|null>,wire:string){
  const session=await current();
  need(session&&site&&installation);
  const result=await reader.read({session,site,installation},wire);
  const same=await current();
  need(same&&same.id===session.id&&same.actor===session.actor);
  return result;
}
