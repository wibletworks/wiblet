import type {Client} from '../../../tools/plugin-sdk/postgres-off.mts';
// Compare the operation's backend with an independent Keeper connection on
// the approved system. Neither the login nor the caller receives Keeper SQL.
import type {PoolClient} from 'pg';
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test writer unavailable');}
export async function visitorWriter(db:PoolClient,open:()=>Promise<Client>,
    target:{system:string;database:string;epoch:number;area:string},expires:number){
  need(Number.isSafeInteger(expires)&&expires>Date.now()&&/^p_test_[a-f0-9]{40}$/.test(target.area));
  const sample=await db.query(`SELECT pid,usename AS login,backend_start::text AS started,
    pg_catalog.pg_current_xact_id()::xid::text AS xid FROM pg_catalog.pg_stat_activity
    WHERE pid=pg_catalog.pg_backend_pid() AND current_user=session_user AND usename=session_user
    AND datname='wiblet_test' AND pg_catalog.inet_server_addr() IS NULL`);
  const row=sample.rows[0];
  need(sample.rowCount===1&&typeof row?.login==='string'&&/^login_[a-f0-9]{44}$/.test(row.login));
  const keeper=await open();
  try{
    need(db!==keeper);
    const result=await keeper.query(`SELECT true AS ok FROM pg_catalog.pg_stat_activity a
      JOIN pg_catalog.pg_authid r ON r.oid=a.usesysid
      JOIN job_trial.binding b ON b.single AND b.stage='test' AND b.name=$5 AND b.epoch=$6 AND b.restored_from IS NULL
      WHERE current_user=session_user AND session_user='postgres' AND current_database()='wiblet_test'
      AND inet_server_addr() IS NULL AND current_setting('listen_addresses')='' AND NOT pg_is_in_recovery()
      AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
      AND b.system_id::text=$7 AND (pg_catalog.pg_control_system()).system_identifier=b.system_id
      AND a.datname=current_database() AND a.pid=$1 AND a.backend_start=$2::timestamptz
      AND a.backend_xid=$3::xid AND a.client_port=-1 AND a.backend_type='client backend'
      AND r.rolname=$4 AND r.rolcanlogin AND r.rolconnlimit=1 AND r.rolpassword LIKE 'SCRAM-SHA-256$%'
      AND r.rolvaliduntil>clock_timestamp() AND r.rolvaliduntil<=to_timestamp($8::bigint/1000.0)
      AND NOT (r.rolsuper OR r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
      AND NOT EXISTS(SELECT FROM pg_catalog.pg_auth_members WHERE member=r.oid OR roleid=r.oid)
      AND NOT has_database_privilege(r.oid,current_database(),'CREATE,TEMP')
      AND NOT has_schema_privilege(r.oid,$9::text,'CREATE,USAGE')`,
      [row.pid,row.started,row.xid,row.login,target.database,target.epoch,target.system,expires,target.area]);
    need(result.rowCount===1&&result.rows[0]?.ok===true);
    return row.login as string;
  }finally{keeper.release(true);}
}
