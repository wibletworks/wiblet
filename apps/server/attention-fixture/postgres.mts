// Allocation driver supplies a single dedicated, already verified PG client.
// No CLI, connection, password, service start, migration or retry path.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Client } from 'pg';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import type { NoticePin } from '../src/attention-host/bridge.ts';
import { exercise } from './journey.mts';

type Slot = { client:Client; system:string; backend:number; verify():Promise<void> };
export async function rehearse(slot: Slot, pin: NoticePin) {
  const { client,system,backend } = slot;
  assert.match(system,/^[0-9]{15,20}$/);
  assert.ok(Number.isSafeInteger(backend) && backend > 0);
  async function guard(first:boolean) {
    await slot.verify();
    assert.equal(client.getTransactionStatus(),'I');
    const result = await client.query(`SELECT 1 FROM pg_catalog.pg_roles
      WHERE current_database()='wiblet_test' AND current_user='attention_trial_reader'
        AND session_user=current_user AND rolname=current_user AND rolcanlogin
        AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=pg_roles.oid)
        AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND NOT pg_is_in_recovery()
        AND current_setting('transaction_read_only')='off' AND current_setting('default_transaction_read_only')='off'
        AND pg_backend_pid()=$1 AND (SELECT system_identifier::text FROM pg_catalog.pg_control_system())=$2
        AND (NOT $3::boolean OR pg_my_temp_schema()=0)
        AND to_regclass('pg_temp.attention_review') IS NULL
        AND has_database_privilege(current_database(),'TEMP')
        AND NOT has_database_privilege(current_database(),'CREATE')
        AND NOT has_column_privilege('job_trial.jobs','request','SELECT')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid
          WHERE n.nspname IN ('notice_trial','job_trial','live','plugin_ops') AND c.relkind IN ('r','p')
            AND (c.relowner=pg_roles.oid OR has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER')
              OR has_any_column_privilege(c.oid,'INSERT,UPDATE,REFERENCES')))
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_namespace n
          WHERE n.nspname IN ('notice_trial','job_trial','live','plugin_ops','public')
            AND has_schema_privilege(n.oid,'CREATE'))`, [backend,system,first]);
    assert.equal(result.rowCount,1);
    assert.equal(client.getTransactionStatus(),'I');
  }
  await guard(true);
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  let phase = 'temporary schema';
  try {
    await client.query("SET LOCAL statement_timeout = '5s'; SET LOCAL lock_timeout = '1s'; SET LOCAL search_path=pg_catalog,pg_temp");
    const schema = readFileSync(new URL('../src/attention/queue.sql',import.meta.url),'utf8');
    assert.equal(schema.split('CREATE TABLE attention_review').length,2);
    await client.query(schema.replace('CREATE TABLE attention_review','CREATE TEMP TABLE attention_review'));
    const value: Value = async (text,values) => {
      const response = await client.query({ text,values,rowMode:'array' });
      if ((response.rowCount ?? 0)>1) throw Error('Ambiguous fixture result');
      return response.rows[0]?.[0] as string | undefined;
    };
    const host: Host = { async transact(run) {
      await slot.verify();
      assert.equal(client.getTransactionStatus(),'T');
      await client.query('SAVEPOINT attention_step');
      try {
        const result = await run(value);
        await client.query('RELEASE SAVEPOINT attention_step');
        return result;
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT attention_step');
        await client.query('RELEASE SAVEPOINT attention_step');
        throw error;
      }
    } };
    phase='review journey';
    await exercise(host,pin);
    phase='audit count';
    const counts = await client.query(`SELECT count(*)::int AS total FROM pg_temp.attention_review`);
    assert.equal(counts.rows[0].total,4);
    phase='held job';
    const held = await client.query(`SELECT 1 FROM job_trial.jobs j
      JOIN notice_trial.forms_received f ON f.job=j.key WHERE f.receipt=$1 AND j.state='unknown'`,[pin.receipt]);
    assert.equal(held.rowCount,1);
  } catch { throw Error('Private attention fixture failed during '+phase); }
  finally {
    await client.query('ROLLBACK');
    await guard(false);
  }
}
