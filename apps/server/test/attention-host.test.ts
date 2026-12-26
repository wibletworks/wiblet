import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { Client } from 'pg';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import { exercise } from '../attention-fixture/journey.mts';
import { rehearse } from '../attention-fixture/postgres.mts';
import { importNotice, type NoticePin } from '../src/attention-host/bridge.ts';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../src/attention/queue.sql',import.meta.url),'utf8'));
  const target = { installation:randomUUID(),workspace:'local',site:'gallery',stage:'test' as const,
    destination:'e'.repeat(64),resource:randomUUID() };
  const pin: NoticePin = { target,receipt:randomUUID(),name:randomUUID(),ref:randomUUID(),
    releaseAlias:randomUUID(),bindingAlias:randomUUID(),epoch:'1',authorityEpoch:'1',handler:1,
    releaseDigest:'a'.repeat(64),bindingDigest:'c'.repeat(64),providerDigest:'d'.repeat(64),expires:1000000 };
  const state = { row:{ key:'b'.repeat(64),revision:4,tries:1,state:'unknown',observed:10 }, present:true };
  const value: Value = async (sql,params) => {
    if (sql.startsWith('SELECT jsonb_build_object(')) {
      assert.deepEqual(params,[target.installation,target.site,pin.receipt,pin.ref,pin.name,pin.epoch,
        pin.releaseDigest,pin.bindingDigest,pin.providerDigest]);
      for (const part of ['plugin_ops.journal','notice_trial.admissions',"prev.state='sending'",
        'notice_trial.evidence','live.bridge','b.restored_from IS NULL','pg_current_xact_id_if_assigned'])
        assert.ok(sql.includes(part));
      return state.present ? JSON.stringify(state.row) : undefined;
    }
    const row = db.prepare(sql).get(Object.fromEntries(params.map((v,i)=>['$'+(i+1),v])));
    return row && Object.values(row)[0] as string | undefined;
  };
  const host: Host = { async transact(run) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = await run(value); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  } };
  return { host,pin,state,db };
}

test('private MCP and native session share a single review, never resend',async t => {
  const { host,pin,db } = fixture();
  t.after(()=>db.close());
  await exercise(host,pin,()=>100);
  const records = db.prepare('SELECT * FROM attention_review').all();
  assert.equal(records.length,4);
  for (const forbidden of [pin.ref,pin.providerDigest,pin.releaseDigest])
    assert.ok(!JSON.stringify(records).includes(forbidden));
});

test('missing, unfinished, future, stale or revoked evidence cannot create a review',async t => {
  const { host,pin,state,db } = fixture();
  t.after(()=>db.close());
  const attempt = () => importNotice(host,async()=>pin,()=>100);
  state.present=false;
  assert.equal(await attempt(),false);
  state.present=true;
  state.row.state='sending';
  assert.equal(await attempt(),false);
  state.row.state='unknown';
  state.row.observed=101;
  assert.equal(await attempt(),false);
  state.row.observed=10;
  let calls=0;
  assert.equal(await importNotice(host,async()=>++calls===1 ? pin : {...pin,authorityEpoch:'2'},()=>100),false);
  assert.equal(calls,2);
  let time=100;
  assert.equal(await importNotice(host,async()=>pin,()=>{const now=time; time=pin.expires; return now;}),false);
  assert.equal(db.prepare('SELECT * FROM attention_review').all().length,0);
  assert.equal(await attempt(),true);
});

test('unverified, occupied or wrong PG slot refuses before BEGIN',async t => {
  const { pin,db }=fixture();
  t.after(()=>db.close());
  const queries:string[]=[];
  let idle=false,verified=false;
  const client={ getTransactionStatus:()=>idle?'I':'T',
    async query(sql:string){ queries.push(sql); return {rowCount:0}; } } as unknown as Client;
  const check=()=>rehearse({ client,backend:42,system:'1234567890123456789',
    async verify(){ if(!verified) throw Error('No allocation'); } },pin);
  await assert.rejects(check);
  verified=true;
  await assert.rejects(check);
  assert.equal(queries.length,0);
  idle=true;
  await assert.rejects(check);
  assert.equal(queries.length,1);
  assert.match(queries[0]!,/^SELECT 1 FROM pg_catalog.pg_roles/);
});

test('simulated failed temporary setup rolls back and verifies the slot again',async t => {
  const { pin,db }=fixture();
  t.after(()=>db.close());
  const events:string[]=[];
  let status='I';
  const client={ getTransactionStatus:()=>status,
    async query(sql:string) {
      if(sql.startsWith('SELECT')) {
        assert.match(sql,/NOT has_column_privilege\('job_trial.jobs','request','SELECT'\)/);
        assert.match(sql,/pg_control_system/);
        events.push('guard');
      } else if(sql.startsWith('BEGIN')) { status='T'; events.push('begin'); }
      else if(sql.startsWith('SET LOCAL')) events.push('limits');
      else if(sql==='ROLLBACK') { status='I'; events.push('rollback'); }
      else {
        assert.match(sql,/CREATE TEMP TABLE attention_review/);
        events.push('schema');
        throw Error('private-canary');
      }
      return { rowCount:1 };
    } } as unknown as Client;
  await assert.rejects(rehearse({ client,backend:42,system:'1234567890123456789',
    async verify(){ events.push('verify'); } },pin),/^Error: Private attention fixture failed during temporary schema$/);
  assert.deepEqual(events,['verify','guard','begin','limits','schema','rollback','verify','guard']);
});
