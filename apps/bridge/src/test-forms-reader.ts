// Mount only inside installedTestRuntime's stageReader. Its registry holds
// the current signed release, physical witness and package lease throughout.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import type {InstalledFormsAuthority} from '../../server/src/installed-forms-read.ts';
import {forms111} from '../../../internal/bridge/forms-pin.ts';

type Offer=Parameters<NonNullable<InstalledFormsAuthority['offer']>>;
type Value=Offer[0];
type Applicant=Offer[1];
type Query=Parameters<InstalledFormsAuthority['hold']>[2];
type Result=Parameters<Parameters<InstalledFormsAuthority['hold']>[3]>[0];
type Menu=Extract<Result,{action:'menu'}>;
type Owner={installation:string;database:string;site:string;actor:string;session:string;epoch:string;signal:AbortSignal};
type Scope=Applicant & Pick<Owner,'installation'|'database'|'epoch'>;
type ReadQuery=Exclude<Query,{action:'menu'}>;

// Only the independently approved restricted reader may implement this port.
// Hold the grant and row mappings until use settles. Each new decision,
// including reinstatement, has a new generation. Never derive it from a pin.
export type RestrictedStore={
  withGrant(scope:Scope,use:(held:{
    scope:Scope;operation:'forms.read';major:1;generation:number;expires:number;
    enabled:true;withdrawn:AbortSignal;menu:Menu;
    current():Promise<boolean>;
    // Resolve the authorized opaque mapping before fetching a detail.
    mapping(thing:string,ref:string):Promise<{thing:string;ref:string;version:number}|undefined>;
    read(query:ReadQuery):Promise<Exclude<Result,Menu>>;
    audit(query:Query):Promise<void>;
  })=>Promise<void>):Promise<void>;
};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test reader unavailable');}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');

export function testFormsReader(owner:Owner,store:RestrictedStore):InstalledFormsAuthority {
  const {installation,database,site,actor,session,epoch,signal}=owner;
  need(installation&&database&&site&&actor&&session&&/^[1-9]\d*:[1-9]\d*$/.test(epoch));
  const applicant=Object.freeze({site,actor,stage:'test',binding:hash('wiblet/forms/session/v1\0'+session),
    publisher:'wiblet-works',plugin:'forms',version:'1.1.1',digest:forms111} as const);
  const scope=Object.freeze({...applicant,installation,database,epoch});
  type Held=Parameters<Parameters<RestrictedStore['withGrant']>[1]>[0];
  async function turn(value:Value,input:Applicant,use:(grant:Held,menu:Menu,revision:string,
      withdrawn:AbortSignal,current:()=>Promise<boolean>)=>Promise<void>){
    need(same(input,applicant)&&!signal.aborted);
    async function check(){
      need(!signal.aborted&&await value('SELECT installation.hold_test_enrolment($1,$2,$3)',
        [site,actor,session])===epoch&&!signal.aborted);
    }
    await check();
    let used=false,done=false,open=true;
    try{
      await store.withGrant(scope,async grant=>{
        need(open&&!used);
        used=true;
        const {generation,expires,withdrawn}=grant;
        const menu=structuredClone(grant.menu);
        need(Number.isSafeInteger(generation)&&generation>0&&Number.isSafeInteger(expires)&&
          expires>Date.now()&&expires-Date.now()<=600000&&withdrawn instanceof AbortSignal&&
          menu.action==='menu'&&Array.isArray(menu.items)&&menu.items.length>0&&menu.items.length<=128);
        const ids=menu.items.map(item=>item.thing);
        need(new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&/^[a-z][a-z0-9-]{0,60}$/.test(id)));
        const stop=AbortSignal.any([signal,withdrawn,AbortSignal.timeout(Math.max(0,expires-Date.now()))]);
        const revision=hash(JSON.stringify(['test-forms-read-v1',scope,generation,expires,menu]));
        const valid=()=>open&&!stop.aborted&&Date.now()<expires&&same(grant.scope,scope)&&
          grant.enabled===true&&grant.operation==='forms.read'&&grant.major===1&&
          grant.generation===generation&&grant.expires===expires&&grant.withdrawn===withdrawn&&same(grant.menu,menu);
        async function current(){
          need(valid());
          await check();
          return valid()&&await grant.current()===true&&valid();
        }
        need(await current());
        await use(grant,menu,revision,stop,current);
        need(await current());
        done=true;
      });
      need(done);
    }finally{open=false;}
  }
  return {
    async offer(value,input){
      let result:string|undefined;
      try{await turn(value,input,async(_grant,_menu,revision)=>{result=revision;});}
      catch{return;}
      return result;
    },
    async hold(value,subject,query,accept){
      const {revision,...input}=subject;
      const q=Object.freeze(structuredClone(query));
      await turn(value,input,async(grant,menu,actual,withdrawn,current)=>{
        need(revision===actual);
        const forms=menu.items.map(item=>item.thing);
        if(q.action!=='menu')need((q.action==='records'||q.action==='detail')&&q.page==='one'&&forms.includes(q.thing));
        const detail=q.action==='detail'?structuredClone(await grant.mapping(q.thing,q.ref)):undefined;
        if(q.action==='detail')need(detail&&detail.thing===q.thing&&detail.ref===q.ref&&
          Number.isSafeInteger(detail.version)&&detail.version>0&&await current());
        const data=q.action==='menu'?structuredClone(menu):structuredClone(await grant.read(q));
        need(data.action===q.action);
        if(data.action!=='menu')need(q.action!=='menu'&&data.thing===q.thing);
        if(data.action==='detail')need(q.action==='detail'&&detail&&detail.version===data.row.version&&data.row.ref===q.ref&&data.selected.ref===q.ref&&
          data.selected.version===data.row.version&&data.selected.state===data.row.state);
        need(await current());
        let auditing=false,audited=false;
        await accept(data,{...applicant,revision,operation:'forms.read',major:1,enabled:true,forms,withdrawn,
          ...(detail?{detail}:{})},
          current,async()=>{
            need(!auditing);
            auditing=true;
            need(await current());
            await grant.audit(q); audited=true;
          });
        // formsOffer performs a non-delivering menu check. Delivered menus
        // are audited by installedFormsRead after the response finishes.
        need((q.action==='menu'&&!auditing)||audited);
      });
    }
  };
}
