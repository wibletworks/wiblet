import {heldPlan,type Supervisor} from './keeper-off.ts';
import type {testVisitorVault} from './test-visitor-vault.ts';
type Vault=Awaited<ReturnType<typeof testVisitorVault>>;
function need(ok:unknown):asserts ok{if(!ok)throw Error('Test stage role unavailable');}
const role='wiblet_test_keeper';
// PostgreSQL requires an UPDATE privilege for a sharing row lock. Only
// metadata outside the physical layout uses this statement-level deny.
const locks=['live.policy','live.bridge','plugin_off.stage','plugin_off.job','plugin_off.receipt',
  'plugin_off.package','plugin_off.install_exchange','plugin_off.install_decision','plugin_off.owner_event'];
export async function testStageRole(s:Supervisor,vault:Vault){
  const held=heldPlan(s),r=held.plan.review;
  const values=[r.database,r.epoch,held.plan.systems.test];
  const shape=`current_database()='wiblet_test' AND current_user=session_user
    AND current_setting('listen_addresses')='' AND inet_server_addr() IS NULL
    AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
    AND NOT pg_is_in_recovery() AND plugin_off.target($1,$2,$3)`;
  const limited=`rolname='wiblet_test_keeper' AND rolcanlogin AND rolconnlimit=5
    AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=u.oid OR roleid=u.oid)
    AND NOT has_database_privilege(u.oid,current_database(),'CREATE,TEMP')
    AND NOT EXISTS(SELECT FROM pg_database d WHERE d.datallowconn AND d.datname<>current_database()
      AND has_database_privilege(u.oid,d.oid,'CONNECT'))`;
  await held.current();
  const db=await vault.connect();
  let committing=false;
  try{
    await db.query("BEGIN; SET LOCAL search_path=pg_catalog,pg_temp; SET LOCAL transaction_timeout='8s'; SET LOCAL lock_timeout='2s'; SET LOCAL synchronous_commit=on");
    need((await db.query(`SELECT 1 WHERE ${shape} AND session_user='postgres'
      AND NOT EXISTS(SELECT FROM pg_default_acl WHERE defaclrole='postgres'::regrole)
      AND NOT EXISTS(SELECT FROM package_trial.head)`,values)).rowCount===1);
    await db.query(`CREATE ROLE wiblet_test_keeper NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5`);
    await vault.provisionScram(db,role);
    await db.query(`GRANT CONNECT ON DATABASE wiblet_test TO wiblet_test_keeper;
      GRANT USAGE ON SCHEMA live,plugin_off,plugin_ops,package_trial,form_receipts,notice_trial TO wiblet_test_keeper;
      GRANT EXECUTE ON FUNCTION plugin_off.target TO wiblet_test_keeper;
      GRANT SELECT ON live.attempts,form_receipts.pending,notice_trial.forms_received,
        plugin_ops.journal,package_trial.abandoned TO wiblet_test_keeper;
      GRANT SELECT,INSERT ON package_trial.head,package_trial.changes,package_trial.first_intake,
        plugin_ops.current_release,plugin_ops.grants,form_receipts.intake TO wiblet_test_keeper;
      GRANT UPDATE(closed) ON form_receipts.intake TO wiblet_test_keeper;
      GRANT UPDATE(revision,stamp,witness) ON package_trial.head TO wiblet_test_keeper;
      GRANT UPDATE(generation,candidate,schema_digest,layout,binding,high_water,enabled)
        ON plugin_ops.current_release TO wiblet_test_keeper;
      CREATE FUNCTION package_trial.lock_only() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
        BEGIN IF session_user='wiblet_test_keeper' THEN RAISE EXCEPTION 'Lock only'; END IF; RETURN NULL; END $fn$;
      REVOKE ALL ON FUNCTION package_trial.lock_only FROM PUBLIC`);
    for(const table of locks){
      const column=table==='plugin_off.stage'?'singleton':table.startsWith('live.')?'single':'job';
      await db.query(`CREATE TRIGGER keeper_lock BEFORE UPDATE ON ${table}
        FOR EACH STATEMENT EXECUTE FUNCTION package_trial.lock_only();
        GRANT SELECT,UPDATE(${column}) ON ${table} TO wiblet_test_keeper`);
    }
    need((await db.query(`SELECT 1 FROM pg_authid u WHERE ${limited} AND rolpassword LIKE 'SCRAM-SHA-256$%'`)).rowCount===1);
    await held.current();
    committing=true;
    need((await db.query('COMMIT')).command==='COMMIT');
  }catch{
    if(!committing)await db.query('ROLLBACK').catch(()=>{});
    throw Error(committing?'Keeper login requires reconciliation':'Keeper role refused');
  }finally{db.release(true);}
  return {signal:s.signal,async connect(){
    await held.current();
    const client=await vault.open(role);
    try{
      need((await client.query(`SELECT 1 FROM pg_roles u WHERE ${shape} AND ${limited} AND rolname=session_user`,values)).rowCount===1);
      await held.current();
      return client;
    }catch{client.release(true);throw Error('Restricted stage unavailable');}
  }};
}
