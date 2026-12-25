import test from 'node:test';
import assert from 'node:assert/strict';
import { composed,bindLab } from './forms-composed-kit.mjs';

const short = { from:'one@example.invalid',message:'Can I visit?' };
const full = { ...short,name:'Sample',day:'2032-02-29' };
test('two sealed placements share the package, never the attempt or visitor grant', async t => {
  const lab = await composed(t);
  const a = lab.issue('/enquiry'), b = lab.issue('/question');
  assert.notEqual(a,b);
  const host = bindLab(lab,async () => assert.fail('invalid post reached the database'));
  await assert.rejects(host.submit('/question',a,short),/Invalid or expired/);
  await assert.rejects(host.submit('/enquiry',b,full),/Invalid or expired/);
  await assert.rejects(host.submit('/question',b,full));
  await assert.rejects(host.submit('/enquiry',a,short));
  await assert.rejects(host.submit('/enquiry',a,{ ...full,day:'2031-02-29' }));
  const long = lab.posted('/enquiry',a,full), small = lab.posted('/question',b,short);
  assert.notEqual(lab.adapter.authority(long.decision),lab.adapter.authority(small.decision));
  assert.equal(long.plan.cells.form,'enquiry');
  assert.equal(long.plan.cells.more[0].value,full.day);
  assert.equal(small.plan.cells.form,'question');
  assert.equal(small.plan.cells.more,undefined);
  assert.notEqual(host.route('question'),host.route('enquiry'));
});

// Script only the driver replies. Exercise the actual parser, visits, policy,
// operation writer, notice gate and job planner without a running database.
function replies(lab) {
  const history = new Map(), receipts = new Map(), outcomes = new Map(), jobs = new Map();
  const result = (...rows) => ({ rows,rowCount:rows.length });
  const db = { async query(text,args=[]) {
    const sql = text.trim().replace(/\s+/g,' ');
    if (sql.startsWith('SELECT 1 FROM plugin_ops.current_release') || sql.startsWith('SELECT 1 FROM form_policy_trial.catalogue') ||
        sql.startsWith('INSERT INTO form_policy_trial.catalogue')) return result({});
    if (sql.startsWith('SELECT DISTINCT ON')) return result(...history.values());
    if (sql.startsWith('INSERT INTO form_policy_trial.history')) {
      const [,,form,revision,digest,retired,fields,alerts,route_generation,approval] = args;
      assert.equal(revision,(history.get(form)?.revision ?? 0)+1);
      history.set(form,{ form,revision,digest,retired,fields,alerts,route_generation,approval });
      return result({ revision });
    }
    if (sql.startsWith('SELECT receipt, at, seal')) {
      const prior = receipts.get(args[1]);
      return prior ? result(prior) : result();
    }
    if (sql.startsWith('SELECT count(*)')) return result({ count:0,total:receipts.size });
    if (sql.startsWith('INSERT INTO live.attempts')) {
      const [form,key,receipt,seal,sealed_by] = args;
      const at = new Date();
      receipts.set(key,{ form,receipt,seal,sealed_by,at });
      return result({ at });
    }
    if (sql.startsWith('SELECT rush FROM live.attempts')) return result({ rush:false });
    if (sql.startsWith('SELECT receipt FROM live.attempts')) return result({});
    if (sql.startsWith('SELECT floor(')) return result({ now_ms:Date.now(),high_water:0 });
    if (/^(DELETE FROM plugin_ops.attempts|SELECT proof,issued|SELECT number FROM plugin_ops.records|SET LOCAL ROLE)/.test(sql)) return result();
    if (/^(INSERT INTO plugin_ops.attempts|SELECT oid FROM pg_roles|INSERT INTO plugin_ops.records|UPDATE plugin_ops.current_release)/.test(sql)) return result({});
    if (sql.startsWith('SELECT p.generation,')) return result({ generation:1,external:true });
    if (sql.startsWith('SELECT restored_from')) return result({ restored_from:null });
    if (sql.startsWith('INSERT INTO job_trial.jobs')) {
      assert.equal(args[6],'waiting');
      jobs.set(args[0],JSON.parse(args[2]));
      return result({});
    }
    if (sql.startsWith('INSERT INTO notice_trial.decisions')) {
      outcomes.set(args[0],{ status:args[1],job:args.length===4 ? args[2] : null,generation:1 });
      return result({});
    }
    if (sql.startsWith('SELECT n.status')) return result(outcomes.get(args[0]));
    if (sql.startsWith('INSERT INTO plugin_ops.journal')) {
      assert.equal(args[11],outcomes.get(args[0]).status);
      return result({});
    }
    if (sql.startsWith('INSERT INTO form_policy_trial.receipts')) {
      const status = outcomes.get(args[0]).status;
      assert.equal(status,args[8]==='eligible' ? 'queued' : args[8]);
      return result({ status });
    }
    if (sql.startsWith('INSERT INTO "p_test_')) return result({ _number:receipts.size });
    assert.fail('Unexpected statement '+sql);
  } };
  return { host:bindLab(lab,work => work(db)),db,receipts,outcomes,jobs };
}

test('winning receipts retain their outcomes across independent changes and retries', async t => {
  const lab = await composed(t);
  const { host,db,receipts,outcomes,jobs } = replies(lab);
  await host.policy.migrateIn(db,0);
  await host.configure('enquiry',1,true);
  const a = lab.issue('/enquiry'), b = lab.issue('/question');
  const first = await host.submit('/enquiry',a,full);
  const second = await host.submit('/question',b,short);
  assert.equal(first.is,'received');
  assert.equal(second.is,'received');
  assert.notEqual(first.receipt,second.receipt);
  assert.equal(outcomes.get(second.receipt).status,'off');
  await host.configure('question',1,true);
  assert.deepEqual(await host.submit('/question',b,short),second);
  assert.deepEqual(await host.submit('/enquiry',a,full),first);
  assert.equal(jobs.size,1);
  const third = await host.submit('/question',lab.issue('/question'),short);
  assert.equal(third.is,'received');
  for (const [receipt,form] of [[first.receipt,'enquiry'],[third.receipt,'question']]) {
    const marker = outcomes.get(receipt);
    assert.equal(marker.status,'queued');
    assert.deepEqual(jobs.get(marker.job),{ template:'submission.notice.v1',route:host.route(form) });
  }
  host.revoke('enquiry');
  const missing = await host.submit('/enquiry',lab.issue('/enquiry'),full);
  assert.equal(missing.is,'received');
  assert.equal(outcomes.get(missing.receipt).status,'unavailable');
  assert.equal(receipts.size,4);
  assert.equal(jobs.size,2);
});
