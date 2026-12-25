// Only for an independently allocated disposable Test slot. No launch or worker entry point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { composed,bindLab } from './forms-composed-kit.mjs';

test('two reviewed placements, per-form policy and one transaction per winning receipt', async t => {
  assert.equal(process.env.WIBLET_FORMS_COMPOSED,'allocated-local-test','Disposable slot required');
  const lab = await composed(t);
  const short = { from:'one@example.invalid',message:'May I visit?' };
  const full = { ...short,name:'Sample',day:'2032-02-29' };
  const a = lab.issue('/enquiry'), b = lab.issue('/question');
  await lab.withStage(t,lab,lab,async ({ pool,ns,inTurn,approve }) => {
    await pool.query(lab.schema);
    await pool.query('INSERT INTO notice_trial.policy(site,generation,external) VALUES ($1,1,true)',[lab.scope.site]);
    const host = bindLab(lab,inTurn);
    await inTurn(db => host.policy.migrateIn(db,0));
    await approve(lab.posted('/enquiry',a,full).decision);
    await approve(lab.posted('/question',b,short).decision);
    await host.configure('enquiry',1,true);
    await assert.rejects(host.submit('/enquiry',b,full),/Invalid or expired/);
    await assert.rejects(host.submit('/question',a,short),/Invalid or expired/);
    assert.equal((await pool.query('SELECT * FROM live.attempts')).rowCount,0);
    const first = await host.submit('/enquiry',a,full);
    const second = await host.submit('/question',b,short);
    assert.equal(first.is,'received');
    assert.equal(second.is,'received');
    assert.notEqual(first.receipt,second.receipt);
    await host.configure('question',1,true);
    assert.deepEqual(await host.submit('/question',b,short),second);
    assert.deepEqual(await host.submit('/enquiry',a,full),first);
    const third = await host.submit('/question',lab.issue('/question'),short);
    assert.equal(third.is,'received');
    assert.equal((await host.submit('/question',b,{ ...short,message:'Changed' })).is,'other');
    const rows = async () => (await pool.query(`SELECT v.receipt,v.form,r.digest,e.more,n.status,n.job,
      j.request,j.state,p.revision FROM live.attempts v
      JOIN plugin_ops.journal l ON l.visitor_receipt=v.receipt AND l.receipt=v.receipt
      JOIN plugin_ops.records r ON r.ref=l.ref AND r.plugin=l.plugin
      JOIN ${ns}.enquiry e ON e._number=r.number AND e.form=v.form
      JOIN notice_trial.decisions n ON n.receipt=v.receipt AND l.notice=n.status
      JOIN form_policy_trial.receipts p ON p.receipt=v.receipt AND p.form=v.form AND p.status=n.status
        AND p.job IS NOT DISTINCT FROM n.job AND p.job IS NOT DISTINCT FROM l.job
      LEFT JOIN job_trial.jobs j ON j.key=p.job ORDER BY e._number`)).rows;
    const records = await rows();
    assert.deepEqual(records.map(r => r.receipt),[first.receipt,second.receipt,third.receipt]);
    assert.deepEqual(records.map(r => r.status),['queued','off','queued']);
    assert.deepEqual(records.map(r => Number(r.revision)),[2,1,2]);
    assert.deepEqual(records[0].more,[{ id:'day',question:'Which day?',value:full.day }]);
    assert.deepEqual(records[1].more,[]);
    assert.equal(records[1].job,null);
    assert.notEqual(records[0].job,records[2].job);
    const pending = row => inTurn(db => host.policy.pendingIn(db,row.receipt,row.job));
    for (const row of [records[0],records[2]]) {
      assert.equal(row.digest,lab.definitions.find(item => item.form===row.form).digest);
      assert.equal(row.state,'waiting');
      assert.deepEqual(JSON.parse(row.request),{ template:'submission.notice.v1',route:host.route(row.form) });
      assert.equal(await pending(row),true);
    }
    host.revoke('enquiry');
    assert.equal(await pending(records[0]),false);
    assert.equal(await pending(records[2]),true);
    const fourth = await host.submit('/enquiry',lab.issue('/enquiry'),full);
    assert.equal(fourth.is,'received');
    const after = await rows();
    assert.deepEqual(after.slice(0,3),records);
    assert.equal(after[3].status,'unavailable');
    assert.equal(after[3].receipt,fourth.receipt);
    assert.equal((await pool.query('SELECT key FROM job_trial.jobs')).rowCount,2);
    assert.equal((await pool.query('SELECT receipt FROM live.attempts')).rowCount,4);
  });
});
