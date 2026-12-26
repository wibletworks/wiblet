import {readFileSync} from 'node:fs';
import type {PoolClient} from 'pg';
import {heldPlan,type Supervisor} from './keeper-off.ts';

type Login='notice_settings'|'notice_recorder';
type Keeper={connect():Promise<PoolClient>;provisionScram(db:PoolClient,role:Login):Promise<void>};
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test notice setup unavailable');}

// Fresh private Test only. Do not alter an existing role or grant another database.
export async function provisionNoticeRoles(s:Supervisor,keeper:Keeper){
  const {plan,current}=heldPlan(s),r=plan.review;
  await current();
  const db=await keeper.connect();
  try{
    await db.query("BEGIN; SET LOCAL lock_timeout='2s'; SET LOCAL transaction_timeout='8s'; SET LOCAL search_path=pg_catalog,pg_temp");
    need((await db.query(`SELECT 1 FROM notice_trial.policy p WHERE p.site=$1 AND p.installation=$2
      AND p.name=$3 AND p.epoch=$4 AND p.stage='test' AND NOT p.external
      AND plugin_off.target($3,$4,$5) AND current_database()='wiblet_test' AND current_user='postgres'
      AND session_user=current_user AND NOT pg_is_in_recovery() AND inet_server_addr() IS NULL
      AND current_setting('listen_addresses')='' AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
      AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname IN ('notice_settings','notice_recorder'))
      FOR UPDATE OF p`,[r.site,r.installation,r.database,r.epoch,plan.systems.test])).rowCount===1);
    for(const role of ['notice_settings','notice_recorder'] as const){
      await db.query('CREATE ROLE '+role+' NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5');
      await keeper.provisionScram(db,role);
      await db.query('GRANT CONNECT ON DATABASE wiblet_test TO '+role);
      need((await db.query(`SELECT 1 FROM pg_authid r WHERE rolname=$1 AND rolcanlogin AND rolconnlimit=5
        AND rolpassword LIKE 'SCRAM-SHA-256$%' AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid)
        AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
        AND NOT EXISTS(SELECT FROM pg_database d WHERE d.datallowconn AND d.datname<>current_database()
          AND has_database_privilege(r.oid,d.oid,'CONNECT'))`,[role])).rowCount===1);
    }
    await db.query(readFileSync(new URL('./test-notice-roles.sql',import.meta.url),'utf8'));
    await current();
    need((await db.query('COMMIT')).command==='COMMIT');
  }finally{db.release(true);}
}
