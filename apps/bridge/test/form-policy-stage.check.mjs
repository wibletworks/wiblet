// Explicit, separately allocated disposable test only. Never accepts a DSN.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { stageFormPolicy } from '../../../internal/plugin/form-policy-stage.mts';

const blob = ref => execFileSync('git',['--no-replace-objects','cat-file','blob',ref],{
  cwd:new URL('../../../',import.meta.url),env:{ ...process.env,GIT_NO_LAZY_FETCH:'1' },encoding:'utf8',
});

test('disposable stage policy CAS, rollback, retirement and receipt continuity', async t => {
  assert.equal(process.env.WIBLET_FORM_POLICY_TRIAL,'allocated-local-test','Disposable slot required');
  assert.ok(!Object.keys(process.env).some(k => /^PG/i.test(k)));
  const { Pool } = await import('pg');
  const guard = blob('90549fb470e817084535cea76ab50e7d608199d9:apps/bridge/test/provider-registry-docker.ts');
  const operations = blob('62505d5557262475558803860c2822d71cfef326:apps/bridge/src/plugin-operations.sql');
  const schema = readFileSync(new URL('../../../internal/plugin/form-policy-stage.sql',import.meta.url),'utf8');
  const folder = mkdtempSync(join(tmpdir(),'form-policy-'));
  t.after(() => rmSync(folder,{ recursive:true,force:true }));
  const file = join(folder,'guard.ts');
  writeFileSync(file,guard,{ flag:'wx' });
  const { disposable,localDocker } = await import(pathToFileURL(file).href);
  const cluster = disposable(localDocker()), password = randomUUID();
  t.after(() => cluster.close());
  const port = cluster.start(password);
  for (let i=0; !cluster.ready(port); i++) {
    assert.ok(i<60);
    await delay(250);
  }
  cluster.verify(port);
  const config = { host:'127.0.0.1',port,user:'postgres',password,ssl:false,max:4,
    connectionTimeoutMillis:5000,statement_timeout:5000 };
  const admin = new Pool({ ...config,database:'postgres' });
  try { await admin.query('CREATE DATABASE wiblet_test'); } finally { await admin.end(); }
  cluster.verify(port);
  const pool = new Pool({ ...config,database:'wiblet_test' });
  async function tx(run) {
    cluster.verify(port);
    const db = await pool.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      await db.query('SET LOCAL ROLE form_trial_writer');
      const result = await run(db);
      assert.equal((await db.query('COMMIT')).command,'COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(true); }
  }
  const database = randomUUID(), actor = randomUUID();
  const release = { site:'example',stage:'test',database,epoch:1,plugin:'forms',generation:1,
    pin:'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341',
    binding:'b'.repeat(64),candidate:'sha256:'+'c'.repeat(64) };
  const a = { form:'question',digest:'a'.repeat(64),fields:['from','message'] };
  const b = { form:'enquiry',digest:'d'.repeat(64),fields:['name','day'] };
  let forms = [a,b], generation = 1, expires = Date.now()+120000;
  const mapping = () => ({ generation,approval:'f'.repeat(64) });
  const host = {
    reviewed:async () => forms,
    reader:async (_,release,form,digest) => ({ actor,release,form,digest,expires }),
    owner:async (_,release,edit) => ({ actor,release,edit,expires,route:mapping() }),
    route:async (_,release,form,digest) => ({ release,form,digest,...mapping() }),
  };
  const api = stageFormPolicy(release,host);
  const edit = { ...a,revision:1,alerts:true };
  try {
    await pool.query(`CREATE SCHEMA live; CREATE SCHEMA job_trial;
      CREATE TABLE live.bridge(stage text,name uuid);
      CREATE TABLE live.attempts(receipt uuid PRIMARY KEY,form text,rush boolean);
      CREATE TABLE job_trial.binding(stage text,name uuid,epoch bigint,restored_from uuid);
      CREATE ROLE form_trial_writer NOLOGIN;`);
    await pool.query(operations);
    await pool.query(schema);
    await pool.query(`GRANT USAGE ON SCHEMA form_policy_trial,plugin_ops,live,job_trial TO form_trial_writer;
      GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA form_policy_trial TO form_trial_writer;
      GRANT SELECT ON ALL TABLES IN SCHEMA plugin_ops,live,job_trial TO form_trial_writer;
      GRANT INSERT ON live.attempts,plugin_ops.journal,plugin_ops.records TO form_trial_writer;
      GRANT UPDATE(high_water,generation,binding,candidate) ON plugin_ops.current_release TO form_trial_writer;
      GRANT UPDATE(stage) ON live.bridge,job_trial.binding TO form_trial_writer;`);
    await pool.query("INSERT INTO live.bridge VALUES ('test',$1)",[database]);
    await pool.query("INSERT INTO job_trial.binding VALUES ('test',$1,1,NULL)",[database]);
    await pool.query(`INSERT INTO plugin_ops.current_release VALUES
      ('forms','example','test',$1,1,$2,$3,'schema','layout',$4,0,true)`,
      [database,release.candidate,release.pin,release.binding]);
    await tx(db => api.migrateIn(db,0));
    await assert.rejects(tx(db => db.query('DELETE FROM form_policy_trial.history')), { code:'42501' });
    expires = 1;
    await assert.rejects(tx(db => api.saveIn(db,edit)),/unavailable/);
    expires = Date.now()+120000;
    const races = await Promise.allSettled([1,2].map(() => tx(db => api.saveIn(db,edit))));
    assert.equal(races.filter(x => x.status==='fulfilled').length,1);
    assert.match(races.find(x => x.status==='rejected').reason.message,/unavailable/);
    assert.deepEqual(await tx(db => api.projectionIn(db,a.form,a.digest,2,['message'])),['message']);
    await assert.rejects(tx(db => api.saveIn(db,{ ...edit,revision:2 })),/unavailable/);
    const event = { receipt:randomUUID(),form:a.form,digest:a.digest,eligible:true };
    const ref = randomUUID(), job = randomUUID();
    await tx(async db => {
      await db.query("INSERT INTO live.attempts VALUES ($1,'question',false)",[event.receipt]);
      const result = await api.admitIn(db,event,async (client,gate) => {
        assert.equal(client,db);
        assert.equal(gate.status,'eligible');
        assert.deepEqual(gate.route,mapping());
        await db.query(`INSERT INTO plugin_ops.records VALUES
          ('forms','enquiry',1,$1,$2,'forms.send','new','match',1)`,[ref,a.digest]);
        await db.query(`INSERT INTO plugin_ops.journal
          (receipt,visitor_receipt,plugin,binding,generation,candidate,authority,actor,operation,ref,notice,job,notice_generation)
          VALUES ($1,$1,'forms',$2,1,$3,'grant','visitor','forms.send',$4,'queued',$5,1)`,
          [event.receipt,release.binding,release.candidate,ref,job]);
      });
      assert.equal(result,'queued');
    });
    assert.ok(await tx(db => api.pendingIn(db,event.receipt,job)));
    await assert.rejects(tx(db => api.admitIn(db,event,async () => assert.fail())),/unavailable/);
    const retained = async () => (await pool.query(`SELECT v.receipt,v.form,r.ref,r.digest,j.job,a.status
      FROM live.attempts v JOIN plugin_ops.journal j USING(receipt) JOIN plugin_ops.records r USING(ref)
      JOIN form_policy_trial.receipts a USING(receipt)`)).rows;
    const before = await retained();
    assert.equal(before.length,1);
    const next = { ...release,generation:2,binding:'e'.repeat(64),candidate:'sha256:'+'2'.repeat(64) };
    const second = stageFormPolicy(next,host);
    const switchTo = async (db,target,adapter) => {
      await db.query('UPDATE plugin_ops.current_release SET generation=$1,binding=$2,candidate=$3',
        [target.generation,target.binding,target.candidate]);
      await adapter.migrateIn(db,target.generation-1);
    };
    forms = [{ ...b,digest:'9'.repeat(64),fields:['day'] }];
    await assert.rejects(tx(async db => { await switchTo(db,next,second); throw Error('interrupt'); }),/interrupt/);
    forms = [a,b];
    assert.ok(await tx(db => api.pendingIn(db,event.receipt,job)));
    forms = [{ ...b,digest:'9'.repeat(64),fields:['day'] }];
    await tx(db => switchTo(db,next,second));
    assert.equal(await tx(db => second.pendingIn(db,event.receipt,job)),false);
    const third = { ...next,generation:3,binding:'3'.repeat(64),candidate:'sha256:'+'3'.repeat(64) };
    const restored = stageFormPolicy(third,host);
    forms = [a,b];
    await tx(db => switchTo(db,third,restored));
    const read = await tx(db => restored.readIn(db,a.form,a.digest));
    assert.deepEqual(read,{ ...edit,revision:4,alerts:false,fields:[] });
    await assert.rejects(tx(db => restored.saveIn(db,{ ...edit,revision:4 })),/unavailable/);
    generation++;
    await tx(db => restored.saveIn(db,{ ...edit,revision:4 }));
    assert.equal(await tx(db => restored.pendingIn(db,event.receipt,job)),false);
    assert.deepEqual(await retained(),before);
  } finally { await pool.end(); }
});
