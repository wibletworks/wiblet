// Private Test only. The signed opening, vault and snapshots are supervised ports.
// Nothing in a request selects the role, destination, relation, expiry or approval.
import {createHmac,randomBytes} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {escapeLiteral,type PoolClient} from 'pg';
import type {Client} from '../../../tools/plugin-sdk/postgres-off.mts';
import type {Host} from '../../../internal/plugin/stage-host.mts';
import {firstIntent,verifyFirst,type Website} from '../../../internal/plugin/first-intake.mts';
import {heldPlan,type Supervisor} from './keeper-off.ts';
import {testLayout,recheckLayout} from './keeper-layout.ts';
import type {InstalledIntake} from './installed-visitor.ts';
import type {FormsLease} from './forms-receipt.ts';
import type {CheckedForm} from '../../../internal/plugin/operations.mts';

type Vault={connect():Promise<Client>;provisionScram(db:Client,login:string):Promise<void>;
  open(login:string):Promise<PoolClient>};
type Input=Pick<InstalledIntake,'binding'|'project'>&{host:Host;website:Website;key:Uint8Array;
  form:'question'|'enquiry';revision:number;forms:readonly CheckedForm[];
  prepared:{area:string;layout:string;physical:string};reopenIn:FormsLease['reopenIn']};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Restricted Test visitor unavailable');}
const shape=`current_database()='wiblet_test' AND inet_server_addr() IS NULL
  AND current_setting('listen_addresses')='' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
  AND current_user=session_user AND NOT pg_is_in_recovery()`;
const limited=`rolcanlogin AND rolconnlimit=1 AND rolvaliduntil=to_timestamp($2::bigint/1000.0)
  AND rolvaliduntil>clock_timestamp() AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=u.oid OR roleid=u.oid)
  AND NOT EXISTS(SELECT FROM pg_database d WHERE d.datallowconn AND d.datname<>current_database()
    AND has_database_privilege(u.oid,d.oid,'CONNECT'))
  AND NOT has_database_privilege(u.oid,current_database(),'CREATE,TEMP')
  AND NOT has_schema_privilege(u.oid,$3::text,'USAGE,CREATE')
  AND NOT has_schema_privilege(u.oid,'job_trial','USAGE,CREATE')
  AND NOT has_schema_privilege(u.oid,'plugin_off','USAGE,CREATE')
  AND NOT has_table_privilege(u.oid,'plugin_control.prepared','SELECT,INSERT,UPDATE,DELETE')
  AND NOT has_any_column_privilege(u.oid,'plugin_ops.current_release','INSERT,UPDATE')
  AND NOT has_any_column_privilege(u.oid,'live.policy','INSERT,UPDATE')`;

export function writerPrivileges(login:string){
  need(/^login_[a-f0-9]{44}$/.test(login));
  return `GRANT CONNECT ON DATABASE wiblet_test TO ${login};
    GRANT USAGE ON SCHEMA plugin_control,form_receipts,live,plugin_ops,notice_trial TO ${login};
    GRANT EXECUTE ON FUNCTION form_receipts.hold,form_receipts.hold_install,
      plugin_control.hold_release,plugin_control.hold_receipt,plugin_control.add_entry,
      plugin_control.advance_clock TO ${login};
    GRANT SELECT ON live.policy,live.attempts,plugin_ops.records,plugin_ops.attempts,plugin_ops.journal TO ${login};
    GRANT SELECT(receipt,status,job,xmin) ON notice_trial.decisions TO ${login};
    GRANT SELECT(receipt,revision,state,xmin) ON notice_trial.journal TO ${login};
    GRANT SELECT(receipt,ref,stage,status,job,writer,registry_generation,xmin) ON notice_trial.forms_received TO ${login};
    GRANT INSERT(form,key,receipt,seal,sealed_by,act,rush) ON live.attempts TO ${login};
    GRANT INSERT(plugin,token,proof,issued,receipt,result) ON plugin_ops.attempts TO ${login};
    GRANT INSERT(plugin,target,number,ref,digest,operation,initial,comparison,created) ON plugin_ops.records TO ${login};
    GRANT INSERT(receipt,visitor_receipt,plugin,binding,generation,candidate,authority,actor,operation,ref,
      previous_version,notice,job,notice_generation) ON plugin_ops.journal TO ${login};
    GRANT INSERT(receipt,status,job,decision) ON notice_trial.decisions TO ${login};
    GRANT INSERT(receipt,ref,installation,site,stage,name,epoch,release,activation,policy,consumer,form,definition,
      form_revision,registry_generation,entry,status,job,expires) ON notice_trial.forms_received TO ${login}`;
}

export async function restrictedVisitor(s:Supervisor,vault:Vault,input:Input):Promise<Omit<InstalledIntake,'hold'>>{
  const {host,reopenIn}=input;
  const {binding,project,form,forms,prepared,key,website,revision}=structuredClone({
    binding:input.binding,project:input.project,form:input.form,forms:input.forms,prepared:input.prepared,
    key:input.key,website:input.website,revision:input.revision});
  const held=heldPlan(s),r=held.plan.review,plan=structuredClone(host.plan()),release=plan.release;
  const {site,database,generation,candidate,policy,epoch,installation}=binding;
  const approval=structuredClone(await host.current());
  need(approval&&'action' in approval&&approval.action==='open-submissions'&&approval.first&&
    same(binding,{site:r.site,database:r.database,generation:release.generation,candidate:release.candidate,
      policy:r.policy,epoch:r.epoch,installation:r.installation,admin:r.admin,bridge:r.bridge,owner:r.owner,
      stage:'test',build:approval.build,once:approval.once})&&approval.decision.scope.ownerSpki===r.ownerSpki&&
      Number.isSafeInteger(revision)&&revision>0);
  const {expires}=approval,anchor=await host.anchor(),digest=forms.find(f=>f.id===form)?.digest;
  need(digest&&anchor.fingerprint===held.fingerprint&&expires<=r.expires*1000);
  const {message,grant:authority}=firstIntent(approval,plan,anchor,website,form,digest,key);
  const {pin,schema,layout,binding:storage}=release;
  need(storage===createHmac('sha256',key).update(JSON.stringify(['storage',site,'test',database,pin.publisher,
    pin.id,pin.version,pin.digest,schema,forms])).digest('hex'));
  const login='login_'+randomBytes(22).toString('hex'),area=prepared.area;
  const active=()=>!host.signal.aborted&&!s.signal.aborted&&Date.now()<expires;
  async function current(){
    await held.current();
    need(active()&&same(host.plan(),plan)&&same(await host.current(),approval)&&same(await host.anchor(),anchor));
  }
  await current();
  const root=await vault.connect();
  let committing=false;
  try{
    await root.query('BEGIN');
    await root.query("SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='2s'; SET LOCAL transaction_timeout='8s'; SET LOCAL synchronous_commit=on");
    const evidence=await root.query(`SELECT f.approval,f.signature FROM package_trial.first_intake f
      JOIN package_trial.head h ON h.plugin=f.plugin AND h.revision=1 AND h.witness IS NULL
      JOIN form_receipts.intake i ON i.plugin=f.plugin AND i.generation=f.generation
      JOIN plugin_ops.current_release c ON c.plugin=f.plugin AND c.generation=f.generation AND c.enabled
      JOIN plugin_control.prepared p ON p.plugin=c.plugin AND p.layout=c.layout
      JOIN plugin_ops.grants g ON g.plugin=c.plugin AND g.generation=c.generation AND g.enabled
      WHERE ${shape} AND session_user='postgres' AND plugin_off.target($1,$2,$3)
        AND c.database_id=$1 AND c.stage='test' AND c.site=$4 AND c.plugin='forms' AND c.generation=$5
        AND c.binding=$6 AND c.candidate=$7 AND c.layout=$8 AND c.schema_digest=$9 AND c.package=$10
        AND i.decision=$11::jsonb AND i.policy=$12 AND NOT i.closed AND i.expires=$13 AND g.authority=$14
        AND p.physical=$15 AND g.expires>clock_timestamp() AND i.expires>extract(epoch FROM clock_timestamp())*1000
        AND NOT EXISTS(SELECT FROM pg_default_acl WHERE defaclrole='postgres'::regrole)
      FOR SHARE OF f,h,i,c,p,g`,[database,epoch,held.plan.systems.test,site,generation,storage,candidate,layout,
        schema,pin.digest,approval.decision,policy,expires,authority,prepared.physical]);
    const row=evidence.rows[0];
    need(evidence.rowCount===1&&typeof row?.approval==='string'&&typeof row.signature==='string');
    verifyFirst(approval,message,row.approval,row.signature);
    await root.query(`CREATE ROLE ${login} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
      NOBYPASSRLS CONNECTION LIMIT 1 VALID UNTIL ${escapeLiteral(new Date(expires).toISOString())}`);
    await vault.provisionScram(root,login);
    await root.query(writerPrivileges(login));
    need((await root.query(`SELECT 1 FROM pg_authid u WHERE rolname=$1 AND rolpassword LIKE 'SCRAM-SHA-256$%'
      AND ${limited}`,[login,expires,area])).rowCount===1);
    need((await root.query('INSERT INTO plugin_control.writers VALUES($1,$2,$3,$4,$5)',[login,generation,form,authority,expires])).rowCount===1);
    await current();
    committing=true;
    need((await root.query('COMMIT')).command==='COMMIT');
  }catch{
    if(!committing)await root.query('ROLLBACK').catch(()=>{});
    throw Error(committing?'Test login requires reconciliation':'Test login refused');
  }finally{root.release(true);}
  async function fence(db:PoolClient){
    await current();
    need((await db.query(`SELECT 1 FROM pg_roles u WHERE ${shape} AND session_user=$1 AND rolname=session_user
      AND ${limited}`,[login,expires,area])).rowCount===1);
    await recheckLayout(db,area,prepared.physical);
    await current();
  }
  return {binding,project,async connect(){
    await current();
    const db=await vault.open(login);
    try{await fence(db);return db;}catch{db.release(true);throw Error('Visitor role refused');}
  },async authorize(db,attempt,taken){
    await fence(db);
    need(attempt.form===form&&attempt.digest===digest);
    const {stage,management}=await reopenIn(db);
    need(same(stage,management)&&same(testLayout(database,stage),{area,schema,layout}));
    const decision={...release,stage:'test' as const,enabled:true,operation:'forms.send',kind:'visitor' as const,
      key:attempt.key,digest,trapped:taken.rush,issued:Date.parse(taken.at)};
    return {operation:[decision,key,[stage],forms],async review(client){need(client===db);await fence(client);return decision;},
      grant:{login,epoch,approved:{kind:'add',attempt},fence,grant:{site,stage:'test',database,generation,candidate,
        layout,plugin:'forms',operation:'forms.send',digest:pin.digest,authority,numbers:[],metadata:{binding:storage,policy},
        columns:form==='question'?['form','state','from','message']:['form','state','from','message','name','more']},
        async rows(client,p){
          need(client===db&&p.kind==='add'&&p.target==='enquiry'&&p.cells.form===form);
          return (await db.query('SELECT plugin_control.add_entry($1,$2) AS _number',[taken.receipt,p.cells])).rows;
        }},
      receipt:{scope:{installation,site,source:{stage:'test',name:database,epoch}},activation:generation,
        release:candidate,policy,revision,form,digest,expires,reopenIn,current:active,withdrawn:host.signal,
        clock:Date.now,notification:null}};
  }};
}
