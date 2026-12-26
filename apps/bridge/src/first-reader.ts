// First isolated Test grant only. Existing or uncertain installs require reconciliation.
import {readFileSync} from 'node:fs';
import type {StageClient} from '../../../internal/plugin/stage-host.mts';
import {prepareTestRead} from './test-read-store.ts';

const role='wb_forms_test_reader';
type Input=Parameters<typeof prepareTestRead>[0];
export type ReadVault={
  provisionScram(db:StageClient,name:typeof role):Promise<void>;
  open(name:typeof role):Promise<StageClient>;
  close():Promise<void>;
};
const shared=`current_database()='wiblet_test' AND inet_server_addr() IS NULL
 AND current_setting('listen_addresses')='' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
 AND current_user=session_user AND NOT pg_is_in_recovery()`;
const limited=`rolcanlogin AND rolconnlimit=1 AND rolvaliduntil=to_timestamp($1::bigint/1000.0)
 AND rolvaliduntil>clock_timestamp() AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=u.oid OR roleid=u.oid)
 AND NOT EXISTS(SELECT FROM pg_database d WHERE d.datallowconn AND d.datname<>current_database()
   AND has_database_privilege(u.oid,d.oid,'CONNECT'))
 AND NOT has_database_privilege(u.oid,current_database(),'CREATE,TEMP')
 AND NOT EXISTS(SELECT FROM pg_namespace n WHERE n.nspname NOT IN ('pg_catalog','information_schema','forms_access')
   AND n.nspname NOT LIKE 'pg_%' AND has_schema_privilege(u.oid,n.oid,'USAGE,CREATE'))
 AND NOT has_schema_privilege(u.oid,'forms_access','CREATE')
 AND NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='forms_access' AND c.relkind='r' AND
    (has_any_column_privilege(u.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(u.oid,c.oid,'DELETE,TRUNCATE,TRIGGER')))
 AND has_function_privilege(u.oid,'forms_access.step(bytea,text,uuid,bigint)','EXECUTE')`;
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test read login unavailable');}
export function firstReader(input:Omit<Input,'reader'|'login'>,system:string,vault:ReadVault){
  return prepareTestRead({...input,...readerCustody(input,system,vault)});
}
export function readerCustody(input:Pick<Input,'owner'|'expires'|'keeper'>,system:string,vault:ReadVault){
  const {owner,expires}=input;
  need(Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+600000&&/^[1-9][0-9]{0,19}$/.test(system));
  async function check(db:StageClient){
    const result=await db.query(`SELECT 1 WHERE ${shared} AND session_user='postgres'
      AND (pg_control_system()).system_identifier::text=$1 AND EXISTS
      (SELECT FROM live.bridge WHERE stage='test' AND name=$2)`,[system,owner.database]);
    need(result.rowCount===1);
  }
  return {login:{
    async install(db:StageClient){
      owner.signal.throwIfAborted();
      await check(db);
      need((await db.query("SELECT 1 WHERE NOT EXISTS(SELECT FROM pg_default_acl WHERE defaclrole='postgres'::regrole)")).rowCount===1);
      await db.query(readFileSync(new URL('./test-read-store.sql',import.meta.url),'utf8'));
      await db.query(`ALTER ROLE wb_forms_test_reader CONNECTION LIMIT 1 VALID UNTIL '${new Date(expires).toISOString()}';
        GRANT CONNECT ON DATABASE wiblet_test TO wb_forms_test_reader`);
      await vault.provisionScram(db,role);
      need((await db.query(`SELECT 1 FROM pg_authid u WHERE rolname='wb_forms_test_reader'
        AND rolpassword LIKE 'SCRAM-SHA-256$%' AND ${limited}`,[expires])).rowCount===1);
    },
    async retire(db:StageClient){
      await check(db);
      await db.query('ALTER ROLE wb_forms_test_reader NOLOGIN PASSWORD NULL');
    }
  },async reader(){
    owner.signal.throwIfAborted();
    const db=await vault.open(role);
    try{
      const probe=await db.query(`SELECT pg_backend_pid() AS pid FROM pg_roles u WHERE ${shared}
        AND session_user='wb_forms_test_reader' AND rolname=session_user AND ${limited}`,[expires]);
      need(probe.rowCount===1&&Number.isSafeInteger(probe.rows[0]?.pid));
      // Match the actual login on the independently measured Keeper connection
      // before passing a grant token to the restricted connection.
      const root=await input.keeper();
      try{
        await check(root);
        need((await root.query(`SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND datname=current_database()
          AND usename='wb_forms_test_reader' AND client_addr IS NULL AND backend_type='client backend'`,
          [probe.rows[0].pid])).rowCount===1);
      }finally{root.release(true);}
      owner.signal.throwIfAborted();
      return db;
    }catch(e){db.release(true);throw e;}
  }};
}
