import {createHash,createPublicKey,randomBytes,verify} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {withPackageLease,type Host,type StageClient,type Witness} from '../../../internal/plugin/stage-host.mts';
import type {PackageStamp} from '../../../internal/plugin/stage-transition.mts';
import type {Host as Management} from '../../../internal/persistence/gateway.ts';
import {forms111,testFormsPin} from '../../../internal/bridge/forms-pin.ts';
import {testFormsReader,type RestrictedStore} from './test-forms-reader.ts';

type Owner=Parameters<typeof testFormsReader>[0];
type Connect=()=>Promise<StageClient>;
const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
function need(ok:unknown):asserts ok{if(!ok)throw Error('Private Test grant unavailable');}
async function transaction<T>(connect:Connect,run:(db:StageClient)=>Promise<T>){
  const db=await connect();
  try{
    need((await db.query('BEGIN')).command==='BEGIN');
    await db.query("SET LOCAL search_path=pg_catalog,pg_temp; SET LOCAL lock_timeout='1s'; SET LOCAL transaction_timeout='8s'; SET LOCAL synchronous_commit=on");
    const result=await run(db);
    need((await db.query('COMMIT')).command==='COMMIT');
    return result;
  }finally{db.release(true);} // destroy on failure, never replay an uncertain commit
}

// The challenge is reviewed outside the transaction. The private supervisor
// supplies the selected stamp, original enrolled session and independently held host.
export function readIntent(owner:Owner,stamp:PackageStamp,witness:Witness,expires:number,nonce:string){
  const {site,installation,database,actor,session,epoch}=owner;
  const {scope,active}=stamp;
  need(active&&testFormsPin(active.pin)&&active.pin.digest===forms111&&scope.stage==='test'&&
    scope.id==='forms'&&scope.publisher==='wiblet-works'&&scope.site===site&&scope.owner===actor&&
    scope.installation===installation&&scope.database===database&&session&&/^[1-9]\d*:[1-9]\d*$/.test(epoch)&&
    ['question','enquiry'].includes(witness.form??'question')&&/^[a-f0-9]{64}$/.test(nonce)&&
    Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+600000&&!owner.signal.aborted);
  const subject={installation,database,actor,site,epoch,binding:hash('wiblet/forms/session/v1\0'+session),
    stage:'test' as const,publisher:'wiblet-works' as const,plugin:'forms' as const,version:'1.1.1' as const,digest:forms111} as const;
  return {purpose:'wiblet/private-test/forms-reader/v1',operation:'forms.read',major:1,
    projections:['menu','records','detail'],subject,stamp,witness,expires,nonce};
}
type Intent=ReturnType<typeof readIntent>;
export function verifyRead(intent:Intent,signature:Buffer){
  const bytes=Buffer.from(intent.stamp.scope.ownerSpki,'base64url');
  const key=createPublicKey({key:bytes,format:'der',type:'spki'});
  need(key.asymmetricKeyType==='ed25519'&&signature.length===64&&
    verify(null,Buffer.from(JSON.stringify(intent)),key,signature));
}

export function prepareTestRead(input:{owner:Owner;management:Management;host:Host;stamp:PackageStamp;
    witness:Witness;expires:number;keeper:Connect;reader:Connect;login?:{install(db:StageClient):Promise<void>;retire(db:StageClient):Promise<void>}}){
  const {host,management,keeper,reader,expires}=input;
  const stop=new AbortController();
  const owner={...input.owner,signal:AbortSignal.any([input.owner.signal,host.signal,stop.signal])};
  const {stamp,witness}=structuredClone({stamp:input.stamp,witness:input.witness});
  const intent=readIntent(owner,stamp,witness,expires,randomBytes(32).toString('hex'));
  const message=JSON.stringify(intent);
  const token=randomBytes(32),digest=Buffer.from(hash(token),'hex');
  let used=false;
  return {message,async approve(proof:Buffer){
    const signature=Buffer.from(proof);
    need(!used&&!owner.signal.aborted&&Date.now()<expires);
    verifyRead(intent,signature);
    used=true;
    await management.transact(async value=>{
      async function current(){
        need(await value('SELECT installation.hold_test_enrolment($1,$2,$3)',
          [owner.site,owner.actor,owner.session])===owner.epoch&&
          same(await host.current(),{stamp,witness})&&!owner.signal.aborted&&Date.now()<expires);
      }
      await current();
      await withPackageLease(host,stamp,()=>transaction(keeper,async db=>{
        await current();
        await input.login?.install(db);
        const saved=await db.query(`INSERT INTO forms_access.approval(token_hash,intent,signature)
          SELECT $1,$2,$3 FROM package_trial.head h JOIN plugin_off.stage s ON s.singleton AND s.active
            AND s.database_id=$4 AND s.owner_spki=$5 AND s.owner_id=$6 AND s.stage='test'
          WHERE current_database()='wiblet_test' AND h.plugin='forms' AND h.stamp=$7 AND h.witness=$8
          AND $9::bigint>extract(epoch FROM clock_timestamp())*1000 FOR SHARE OF h,s`,
          [digest,message,signature,owner.database,Buffer.from(stamp.scope.ownerSpki,'base64url'),owner.actor,stamp,witness,expires]);
        need(saved.rowCount===1);
        await current();
      }));
      await current();
    });
    return testFormsReader(owner,restrictedReadStore(reader,token,intent,owner.signal));
  },async revoke(){
    stop.abort();
    token.fill(0);
    await transaction(keeper,async db=>{
      await input.login?.retire(db);
      need((await db.query('UPDATE forms_access.approval SET closed=true WHERE token_hash=$1',[digest])).rowCount===1);
    });
  }};
}

// Internal port. A token is created in memory by the private Keeper ceremony.
// This object retains neither a Keeper connection nor the management host.
export function restrictedReadStore(connect:Connect,token:Buffer,approval:Intent,signal:AbortSignal):RestrictedStore{
  const intent=structuredClone(approval);
  const thing=intent.witness.form??'question';
  return {async withGrant(scope,use){
    need(same(intent.subject,scope)&&token.length===32);
    await transaction(connect,async db=>{
      const role=await db.query(`SELECT 1 FROM pg_roles WHERE rolname=session_user
        AND current_user=session_user AND session_user='wb_forms_test_reader'
        AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit)
        AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=pg_roles.oid)`);
      need(role.rowCount===1);
      let open=true;
      async function step(op:string,ref?:string,version?:number){
        need(open&&!signal.aborted&&Date.now()<intent.expires);
        const result=await db.query('SELECT forms_access.step($1,$2,$3,$4) AS data',[token,op,ref??null,version??null]);
        need(result.rowCount===1&&open&&!signal.aborted&&Date.now()<intent.expires);
        return result.rows[0].data;
      }
      const first=await step('check');
      need(same(first.intent,intent)&&Number.isSafeInteger(first.generation)&&first.generation>0);
      const current=async()=>same(first,await step('check'));
      let mapping:{thing:string;ref:string;version:number}|undefined;
      let action='menu',audited=false;
      try{
        await use({scope,operation:'forms.read',major:1,enabled:true,generation:first.generation,
          expires:intent.expires,withdrawn:signal,current,
          menu:{action:'menu',items:[{thing,label:thing==='question'?'Questions':'Enquiries',
            tabs:['new','open','handled','spam'].map(id=>({id,label:id,tone:'none'}))}]},
          async mapping(form,ref){
            need(form===thing&&!mapping&&action==='menu');
            const row=await step('mapping',ref);
            need(row.ref===ref&&Number.isSafeInteger(row.version)&&row.version>0);
            mapping={thing,ref,version:row.version};
            return {...mapping};
          },
          async read(q){
            need(q.thing===thing&&q.page==='one'&&action==='menu');
            action=q.action;
            if(q.action==='records'){
              need(!mapping);
              const rows=await step('records');
              need(Array.isArray(rows)&&rows.length<=25);
              return {action:'records',thing,complete:true,rows};
            }
            need(q.action==='detail'&&mapping&&mapping.ref===q.ref);
            const row=await step('detail',q.ref,mapping.version);
            need(row.ref===mapping.ref&&row.version===mapping.version);
            return {action:'detail',thing,selected:{ref:q.ref,state:row.state,version:row.version},row};
          },
          async audit(q){
            need(!audited&&action===q.action&&(q.action!=='detail'||q.ref===mapping?.ref));
            need(await step('audit-'+action,mapping?.ref,mapping?.version)===true);
            audited=true;
          }});
        need((action==='menu'||audited)&&await current());
      }finally{open=false;}
    });
  }};
}
