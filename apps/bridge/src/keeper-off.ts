// Private local Test supervisor. No transport, credentials or client-supplied paths.
import {verify, type KeyObject} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {forms111,testFormsPin} from '../../../internal/bridge/forms-pin.ts';
import {inspectionFingerprint,type Review} from '../../../tools/plugin-sdk/paired-off.mts';
import type {Client} from '../../../tools/plugin-sdk/postgres-off.mts';

const roles=['off_writer','off_decider'] as const;
export type Login=typeof roles[number];
export type TestPlan={
  review: Review; systems:{management:string;test:string;production:string};
};
export type Supervisor={
  plan:TestPlan; signature:string;
  // Supplied independently by the current owner/pairing registry under its read lease.
  trusted:KeyObject; signal:AbortSignal;
  current(fingerprint:string,system:string):Promise<boolean>;
};
function need(ok:unknown):asserts ok { if(!ok) throw Error('Unavailable Test repository'); }
export function testPlanMessage({review:r,systems:s}:TestPlan){
  const ids=[s.management,s.test,s.production];
  need(new Set(ids).size===3 && ids.every(id=>typeof id==='string' && /^[1-9][0-9]{18}$/.test(id)));
  need(testFormsPin(r.pin) && r.pin.digest===forms111 && r.operations.length===1 &&
    r.operations[0]==='forms.read' && r.admin!==r.bridge && r.generation>=1 &&
    r.expires<=Math.floor(Date.now()/1000)+900);
  return Buffer.from(JSON.stringify(['wiblet-test-keeper/v1',...ids,inspectionFingerprint(r)]));
}

export function heldPlan(s:Supervisor){
  const plan=structuredClone(s.plan), message=testPlanMessage(plan), {trusted,signature,signal}=s;
  need(trusted.type==='public' && trusted.asymmetricKeyType==='ed25519' &&
    trusted.export({format:'der',type:'spki'}).toString('base64url')===plan.review.ownerSpki &&
    /^[a-f0-9]{128}$/.test(signature) && verify(null,message,trusted,Buffer.from(signature,'hex')));
  const fingerprint=inspectionFingerprint(plan.review);
  async function current(){
    need(!signal.aborted && await s.current(fingerprint,plan.systems.test)===true &&
      !signal.aborted && s.signal===signal && s.trusted===trusted && s.signature===signature && testPlanMessage(s.plan).equals(message) &&
      testPlanMessage(plan).equals(message));
  }
  return {plan,fingerprint,current};
}

const migrations=['postgres-off','intent-stage','paired-stage','stage-exchange','receiver-claim','dispatch-owner','off-owner'];
function migration(name:string){
  const path=name==='off-owner'?'./off-owner.sql':'../../../tools/plugin-sdk/'+name+'.sql';
  return readFileSync(new URL(path,import.meta.url),'utf8').replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
}
const shape=`current_database()='wiblet_test' AND inet_server_addr() IS NULL
  AND current_setting('listen_addresses')='' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
  AND current_user=session_user AND NOT pg_is_in_recovery()`;
const limited=`rolcanlogin AND NOT (rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
  AND rolconnlimit=5 AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid)
  AND NOT has_schema_privilege(r.oid,'live','USAGE')
  AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
  AND NOT EXISTS (SELECT FROM pg_database d WHERE d.datallowconn AND d.datname<>current_database()
    AND has_database_privilege(r.oid,d.oid,'CONNECT'))`;
async function confirmed(db:Client,sql:string,values:unknown[]=[]){
  const {rows}=await db.query(sql,values);
  need(rows.length===1 && rows[0]?.ok===true);
}

// Fresh repository only. The Keeper vault provisions SCRAM on this transaction,
// never via caller-supplied credentials. An existing or uncertain setup must be reconciled.
export async function provisionTestOff(s:Supervisor,keeper:{
  connect():Promise<Client>; provisionScram(db:Client,role:Login):Promise<void>;
}){
  const {plan,current}=heldPlan(s), r=plan.review;
  await current();
  const db=await keeper.connect();
  let committing=false;
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL synchronous_commit=on');
    await db.query("SET LOCAL search_path=pg_catalog; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='5s'");
    await confirmed(db,`SELECT true AS ok FROM live.bridge b WHERE b.single AND b.stage='test' AND b.name=$1
      AND ${shape} AND current_user='postgres' AND (pg_control_system()).system_identifier::text=$2
      AND to_regnamespace('plugin_off') IS NULL AND NOT EXISTS
      (SELECT FROM pg_roles WHERE rolname IN ('off_writer','off_decider')) FOR SHARE OF b`,[r.database,plan.systems.test]);
    for(const role of roles){
      await db.query('CREATE ROLE '+role+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5');
      await keeper.provisionScram(db,role);
      await db.query('GRANT CONNECT ON DATABASE wiblet_test TO '+role);
    }
    // Check each login separately. A NULL verifier must fail even if the other login is valid.
    const {rows}=await db.query(`SELECT rolname, (rolpassword LIKE 'SCRAM-SHA-256$%' AND ${limited}) IS TRUE AS ok
      FROM pg_authid r WHERE rolname IN ('off_writer','off_decider')`);
    need(rows.length===roles.length && roles.every(role=>rows.some(row=>row.rolname===role && row.ok===true)));
    await db.query(migration(migrations[0]!));
    await db.query(`CREATE SCHEMA job_trial; REVOKE ALL ON SCHEMA job_trial FROM PUBLIC;
      CREATE TABLE job_trial.binding(single boolean PRIMARY KEY DEFAULT true CHECK(single),
      stage text NOT NULL CHECK(stage='test'), name uuid NOT NULL,epoch bigint NOT NULL,system_id bigint NOT NULL,
      restored_from uuid CHECK(restored_from<>name));
      REVOKE ALL ON job_trial.binding FROM PUBLIC,off_writer,off_decider`);
    await db.query("INSERT INTO job_trial.binding(stage,name,epoch,system_id) VALUES('test',$1,$2,$3)",
      [r.database,r.epoch,plan.systems.test]);
    await db.query(`INSERT INTO plugin_off.stage(site,stage,database_id,epoch,generation,owner_id,owner_spki,active,source_pins)
      VALUES($1,'test',$2,$3,$7,$4,$5,true,$6)`,[r.site,r.database,r.epoch,r.owner,Buffer.from(r.ownerSpki,'base64url'),{forms:r.sourcePin},r.generation-1]);
    for(const name of migrations.slice(1)) await db.query(migration(name));
    await db.query(`GRANT USAGE ON SCHEMA plugin_off TO off_writer;
      GRANT SELECT ON plugin_off.stage,plugin_off.job,plugin_off.receipt TO off_writer;
      GRANT SELECT(record,id,version) ON plugin_off.package TO off_writer;
      GRANT UPDATE(generation) ON plugin_off.stage TO off_writer;
      GRANT UPDATE(state) ON plugin_off.job TO off_writer;
      GRANT INSERT ON plugin_off.receipt,plugin_off.package TO off_writer;
      CREATE FUNCTION plugin_off.target(db uuid,pairing bigint,physical text) RETURNS boolean
        LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
        SELECT EXISTS(SELECT FROM job_trial.binding t JOIN live.bridge b USING(stage,name)
          WHERE t.single AND t.restored_from IS NULL AND b.single AND t.name=db AND t.epoch=pairing AND t.system_id::text=physical
            AND t.system_id=(pg_control_system()).system_identifier)
      $fn$;
      REVOKE ALL ON FUNCTION plugin_off.target FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION plugin_off.target TO off_writer,off_decider`);
    await current();
    committing=true;
    need((await db.query('COMMIT')).command==='COMMIT');
  } catch {
    if(!committing) await db.query('ROLLBACK').catch(()=>{});
    throw Error(committing?'Test setup requires reconciliation':'Test setup unavailable');
  } finally { db.release(true); }
}

export async function testLogin(s:Supervisor,role:Login,open:(role:Login)=>Promise<Client>){
  const {plan,current}=heldPlan(s);
  need(roles.includes(role));
  await current();
  const db=await open(role);
  try{
    await confirmed(db,`SELECT true AS ok FROM pg_catalog.pg_roles r WHERE ${shape}
      AND session_user=$1 AND r.rolname=session_user AND ${limited}
      AND plugin_off.target($2,$3,$4)`,[role,plan.review.database,plan.review.epoch,plan.systems.test]);
    await current();
    return db;
  }catch{ db.release(true); throw Error('Test login unavailable'); }
}
