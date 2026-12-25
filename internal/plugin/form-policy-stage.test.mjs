import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { stageFormPolicy } from './form-policy-stage.mts';

const a = { form: 'question', digest: 'a'.repeat(64), fields: ['from','message'] };
const b = { form: 'enquiry', digest: 'b'.repeat(64), fields: ['from','day'] };
const base = { site: 'example', stage: 'test', database: randomUUID(), epoch: 1, plugin: 'forms',
  generation: 1, pin: 'c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341',
  candidate: 'sha256:' + '1'.repeat(64), binding: '2'.repeat(64) };
const approval = { generation: 5, approval: '3'.repeat(64) };
const edit = { ...a, revision: 1, alerts: true, fields: ['message'] };
const owner = { actor: randomUUID(), expires: 2000, release: base, edit, route: approval };
const host = {
  reviewed: async () => [a,b],
  owner: async () => owner,
  route: async (_,release,form,digest) => ({ release,form,digest,...approval }),
};

// Scripted driver responses only. PostgreSQL syntax, isolation and constraints need the separate fixture.
function script(...steps) {
  return {
    async query(sql,args) {
      const step = steps.shift();
      assert.ok(step, sql);
      const [pattern, rows, inspect] = step;
      assert.match(sql,pattern);
      inspect?.(args,sql);
      return { rows: structuredClone(rows) };
    },
    done() { assert.equal(steps.length,0); },
  };
}
const lock = [/FOR UPDATE OF c FOR SHARE OF l,b/,[{}]];
const match = [/definitions=\$10::jsonb/,[{}]];
const latest = row => [/SELECT DISTINCT ON/,row];
const existing = { ...a, revision:'1', fields:[], alerts:false, retired:false, approval:null, route_generation:'0' };
const enabled = { ...existing, revision:'2', alerts:true, fields:['message'], route_generation:'5', approval:approval.approval };
const current = (row = existing) => [lock,match,latest([row])];
const api = stageFormPolicy(base,host);

test('bind stage release, reject duplicate definitions, stale catalogue and malformed scope', async () => {
  const db = script([lock[0],[], args => assert.deepEqual(args,
    [base.plugin,1,base.site,base.stage,base.database,1,base.pin,base.candidate,base.binding])]);
  await assert.rejects(api.migrateIn(db,0), /unavailable/);
  db.done();
  await assert.rejects(stageFormPolicy(base,{ ...host,reviewed:async () => [a,a] }).migrateIn(script(lock),0), /unavailable/);
  await assert.rejects(api.saveIn(script(lock,[match[0],[]]),edit), /unavailable/);
  assert.throws(() => stageFormPolicy({ ...base,stage:'any' },host));
});

test('owner proof covers scope, digest, exact edit, approval and database-time expiry at CAS', async () => {
  for (const patch of [{ actor:'agent' }, { release:{ ...base,stage:'dev' } }, { edit:{ ...edit,fields:[] } },
    { route:{ ...approval,approval:'0'.repeat(64) } }, { edit:{ ...edit,digest:b.digest } }]) {
    const denied = stageFormPolicy(base,{ ...host,owner:async () => ({ ...owner,...patch }) });
    const db = script(...current());
    await assert.rejects(denied.saveIn(db,edit),/unavailable/);
    db.done();
  }
  const db = script(...current(),[/INSERT INTO form_policy_trial.history/,[],(args,sql) => {
    assert.equal(args[11],owner.expires);
    assert.match(sql,/clock_timestamp/);
    assert.match(sql,/max\(revision\)/);
  }]);
  await assert.rejects(api.saveIn(db,edit),/unavailable/);
  db.done();
  await assert.rejects(api.saveIn(script(...current(enabled)),edit),/unavailable/);
  await assert.rejects(api.saveIn(script(...current({ ...existing,route_generation:5 })),edit),/unavailable/);
  await assert.rejects(api.saveIn(script(),{ ...edit,address:'forbidden' }),/unavailable/);
  const ok = script(...current(),[/INSERT INTO form_policy_trial.history/,[{ revision:2 }]]);
  assert.deepEqual(await api.saveIn(ok,edit),{ ...edit,revision:2 });
  assert.deepEqual(await api.projectionIn(script(...current(enabled)),a.form,a.digest,2,['from']),[]);
});

test('retire, change and add without deleting history or carrying stale approvals', async () => {
  const changed = { ...a,digest:'4'.repeat(64),fields:['name'] };
  const added = { ...b,form:'other',digest:'5'.repeat(64) };
  const migrate = stageFormPolicy({ ...base,generation:2 },{ ...host,reviewed:async () => [changed,added] });
  const append = (form,rev,retired,generation) => [/INSERT INTO form_policy_trial.history/,[{}],
    args => assert.deepEqual([args[2],args[3],...args.slice(5,10)],[form,rev,retired,[],false,generation,null])];
  const db = script(lock,latest([enabled,{ ...existing,form:b.form,digest:b.digest }]),
    [/SELECT definitions/,[{ definitions:[a,b] }]], [/INSERT INTO form_policy_trial.catalogue/,[{}]],
    append('question',3,false,5),append('other',1,false,0),append('enquiry',2,true,0));
  await migrate.migrateIn(db,1);
  db.done();
});

test('only a fresh receipt can reach the writer, a different route holds pending work', async () => {
  const event = { receipt:randomUUID(),form:a.form,digest:a.digest,eligible:true };
  const stale = script(...current(enabled),[/xmin=pg_current_xact_id/,[]]);
  await assert.rejects(api.admitIn(stale,event,async () => assert.fail()),/unavailable/);
  stale.done();
  const changed = stageFormPolicy(base,{ ...host,route:async () => undefined });
  for (const [handler,item,rush,status] of [[api,enabled,false,'eligible'],[api,existing,false,'off'],
    [changed,enabled,false,'unavailable'],[api,enabled,true,'off']]) {
    const result = status==='eligible' ? 'queued' : status;
    const db = script(...current(item),[/SELECT rush/,[{ rush }]],
      [/j.writer=pg_current_xact_id/,[{ status:result }],args => assert.equal(args[8],status)]);
    assert.equal(await handler.admitIn(db,event,async (client,gate) => {
      assert.equal(db,client);
      assert.equal(gate.status,status);
      assert.deepEqual(gate.route,status==='eligible' ? approval : undefined);
    }),result);
    db.done();
  }
  const pending = [/SELECT h.form/,[{ ...a,revision:'2' }]];
  assert.ok(await api.pendingIn(script(pending,...current(enabled)),event.receipt,'job'));
  assert.equal(await changed.pendingIn(script(pending,...current(enabled)),event.receipt,'job'),false);
  assert.equal(await api.pendingIn(script(pending,...current({ ...enabled,revision:3 })),event.receipt,'job'),false);
});

test('owner read requires exact form and nonexpired database evidence, no route details returned', async () => {
  const grant = { actor:owner.actor,release:base,form:a.form,digest:a.digest,expires:owner.expires };
  const reader = patch => stageFormPolicy(base,{ ...host,reader:async () => ({ ...grant,...patch }) });
  await assert.rejects(reader({ form:b.form }).readIn(script(...current(enabled)),a.form,a.digest),/unavailable/);
  await assert.rejects(reader({}).readIn(script(...current(enabled),[/clock_timestamp/,[]]),a.form,a.digest),/unavailable/);
  assert.deepEqual(await reader({}).readIn(script(...current(enabled),[/clock_timestamp/,[{}]]),a.form,a.digest),
    { ...edit,revision:2 });
});
