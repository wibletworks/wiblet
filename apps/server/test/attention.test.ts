import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { Host, Value } from '../../../internal/persistence/gateway.ts';
import { inbox, observe, operator, review, type Access } from '../src/attention/queue.ts';
import { attentionOperations } from '../src/attention/operations.ts';
import { composeOperations, operationTools } from '../src/mcp/dispatch.ts';

const sql = readFileSync(new URL('../src/attention/queue.sql',import.meta.url),'utf8');
const canary = 'body?token=unknown@example.invalid';
function setup(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(sql);
  const target = { installation:randomUUID(),workspace:'local',site:'example',stage:'test' as const,
    destination:'b'.repeat(64),resource:randomUUID() };
  const actor = randomUUID(), sponsor = randomUUID();
  const access: Access = { target,actor,sponsor,epoch:'1',expires:10_000_000,
    rights:['status','request','acknowledge','handled'] };
  const job = { stage:target.stage, name:randomUUID(), key:canary, revision:4, tries:1,
    kind:'external' as const, state:'unknown' as const };
  const source = { receipt:randomUUID(), release:randomUUID(), binding:randomUUID(), handler:1, observed:10, body:canary };
  const state = { now:10, db, lost:false, enabled:true, withdraw:false };
  const value: Value = async (query,params) => {
    const bindings = Object.fromEntries(params.map((v,i) => ['$'+String(i+1),v]));
    const result = state.db.prepare(query).get(bindings);
    if (query.startsWith('INSERT') && state.withdraw) access.epoch = '2';
    return result && Object.values(result)[0] as string | undefined;
  };
  const host: Host = { async transact(run) {
    state.db.exec('BEGIN IMMEDIATE');
    let result;
    try { result = await run(value); state.db.exec('COMMIT'); }
    catch (error) { state.db.exec('ROLLBACK'); throw error; }
    if (state.lost) throw Error(canary);
    return result;
  } };
  const now = () => state.now;
  const current = async () => state.enabled ? access : null;
  const call = operator(host,current,now);
  const command = (version:number) => ({ request:randomUUID(), version,resource:target.resource });
  const seed = () => host.transact(v => observe(v,target,job,source));
  const audit = () => state.db.prepare('SELECT * FROM attention_review ORDER BY version').all();
  return { state,host,access,call,current,now,job,source,command,target,seed,audit };
}

test('offline inbox survives restart, escalates without mail and never rewrites delivery',async () => {
  const root = mkdtempSync(join(tmpdir(),'attention-')), file = join(root,'fixture.sqlite');
  const { state,seed,access,host,now,call,command,audit,job,source,target } = setup(file);
  try {
    const list = inbox(host,async () => [access],now);
    await seed();
    await seed();
    assert.equal(audit().length,1);
    assert.equal((await list())?.[0]?.review,'operations');
    access.rights = ['status','request'];
    assert.equal(await call('handled',command(1)),null);
    const request = command(1);
    const requested = await call('request',request);
    assert.equal(requested?.phase,'requested');
    assert.deepEqual(requested?.next,[]);
    state.db.close();
    state.db = new DatabaseSync(file);
    state.now = 1_800_010;
    const late = (await list())![0]!;
    assert.equal(late.review,'duty-owner');
    assert.equal(late.freshness,'stale');
    assert.equal(late.deadline,requested?.deadline);
    access.rights = ['status','acknowledge','handled'];
    assert.equal(await call('handled',command(2)),null);
    assert.equal((await call('acknowledge',command(2)))?.review,'duty-owner');
    const answer = await call('handled',command(3));
    assert.equal(answer?.phase,'handled');
    assert.equal(answer?.evidence,'unknown');
    assert.equal(answer?.delivery,'unverified');
    assert.equal(job.state,'unknown');
    assert.deepEqual(await list(),[]);
    await seed();
    assert.equal(audit().length,4);
    await host.transact(v => observe(v,target,{...job,state:'done',revision:5},{...source,observed:50}));
    await seed();
    const final = await call('status',{});
    assert.equal(final?.phase,'confirmed');
    assert.equal(final?.delivery,'unverified');
    assert.equal(audit().length,5);
    assert.doesNotMatch(JSON.stringify([audit(),answer,final]),/canary|token|example.invalid/);
  } finally { state.db.close(); unlinkSync(file); rmdirSync(root); }
});

test('stale commands, replay after lost response, rebinding and contradictory evidence',async t => {
  const { state,seed,access,host,job,source,target,call,command,audit } = setup();
  t.after(() => state.db.close());
  await seed();
  const req = command(1);
  for (const input of [{...req,body:canary},{...req,resource:randomUUID()},{...req,version:0}])
    assert.equal(await call('request',input),null);
  state.lost = true;
  assert.equal(await call('request',req),null);
  state.lost = false;
  assert.equal((await call('request',req))?.version,2);
  assert.equal(await call('acknowledge',req),null);
  assert.equal(await call('acknowledge',command(1)),null);
  access.actor = randomUUID();
  assert.equal(await call('request',req),null);
  for (const changed of [{...job,name:randomUUID()},{...job,state:'done' as const},{...job,kind:'local' as const}])
    await assert.rejects(host.transact(v => observe(v,target,changed,source)));
  await assert.rejects(host.transact(v => observe(v,target,job,{...source,handler:2})));
  await assert.rejects(host.transact(v => observe(v,{...target,stage:'production' as 'test'},job,source)));
  assert.equal(audit().length,2);
});

test('inbox filters before aggregation and discards the page on grant drift',async t => {
  const { state,seed,host,now,access,target,job,source } = setup();
  t.after(() => state.db.close());
  const list = inbox(host,async () => [access],now);
  await seed();
  const visible = await list();
  const other = {...target,resource:randomUUID()};
  await host.transact(v => observe(v,other,{...job,key:'hidden'},source));
  assert.deepEqual(await list(),visible);
  assert.deepEqual(await inbox(host,async () => [],now)(),[]);
  let i=0;
  assert.equal(await inbox(host,async () => [{...access,epoch:String(++i)}],now)(),null);
  assert.equal(await inbox(host,async () => Array(33).fill(access),now)(),null);
  state.now = 9;
  assert.equal(await list(),null);
});

test('withdrawal and audit failure roll back the entire decision',async t => {
  const { state,seed,call,command,audit } = setup();
  t.after(() => state.db.close());
  await seed();
  state.withdraw = true;
  assert.equal(await call('request',command(1)),null);
  state.withdraw = false;
  state.db.exec("CREATE TRIGGER refuse BEFORE INSERT ON attention_review BEGIN SELECT RAISE(ABORT,'private'); END");
  assert.equal(await call('acknowledge',command(1)),null);
  assert.equal((await call('status',{}))?.phase,'open');
  assert.equal(audit().length,1);
});

test('registered tools use the same review, exact pins and current authority at commit',async t => {
  const { state,seed,host,now,access,target,current,call,command,audit } = setup();
  t.after(() => state.db.close());
  await seed();
  const principal = { ...target, agent:access.actor,sponsor:access.sponsor,grant:'grant',client:'client' };
  const revision = 'c'.repeat(64);
  const scope = { ...principal, source:{ kind:'core' as const,revision }, restrictions:'d'.repeat(64) };
  const family = attentionOperations(revision,{ hold(p,d,target,use) {
    return host.transact(value => use({ transaction:{ value,current }, scope, saved, now,
      allowed:async () => true, grant:p.grant,client:p.client }));
  } });
  const descriptors = family.modules.map(m => m.descriptor);
  let saved = family.inventory.review(scope,'granular',descriptors.filter(d => /status|request/.test(d.id)),500);
  const tools = operationTools(composeOperations(family.modules,[]),async () => principal);
  const api = (await tools.resolve({ creatorId:access.sponsor,clientId:principal.client,grantId:principal.grant }))!;
  const name = (action:string) => 'core_attention_'+action+'_v1';
  assert.deepEqual((await api.list()).map(t => t.name),[name('status'),name('request')]);
  const status = await api.call(name('status'),{});
  assert.equal(status.status,'ok');
  assert.doesNotMatch(JSON.stringify(status),/acknowledge|handled|token/);
  assert.deepEqual(await api.call(name('handled'),{body:canary}),await api.call('unknown',{}));
  assert.equal((await api.call(name('request'),command(1))).status,'ok');
  assert.equal((await call('status',{}))?.phase,'requested');
  saved = family.inventory.review(scope,'full',descriptors,500);
  state.withdraw = true;
  assert.notEqual((await api.call(name('acknowledge'),command(2))).status,'ok');
  assert.equal(audit().length,2);
  state.now = 500;
  assert.deepEqual(await api.list(),[]);
});

test('only an agent may have access without an end, and a missing end is not one',async t => {
  const { state,host,seed,access,call,command,audit } = setup();
  t.after(() => state.db.close());
  await seed();
  state.now = 1_000_000_000_000;
  // operations.ts takes this path for an agent, inside the hold on its saved grant.
  const agent = (action:'status'|'request',input:unknown) => host.transact(v => review(v,access,action,input,state.now));
  access.expires = null;
  assert.equal((await agent('request',command(1))).phase,'requested');
  assert.equal(await call('status',{}),null);
  assert.equal(await call('acknowledge',command(2)),null);
  assert.equal(await inbox(host,async () => [access],() => state.now)(),null);
  for (const wrong of [undefined,0,Number.NaN,'never']) {
    access.expires = wrong as never;
    await assert.rejects(agent('status',{}),String(wrong));
    assert.equal(await call('status',{}),null,String(wrong));
  }
  access.expires = state.now+1;
  assert.equal((await call('status',{}))?.phase,'requested');
  assert.equal(audit().length,2);
});

test('a late timeout cannot reopen confirmation or bind one external job to a second resource',async t => {
  const { state,seed,host,job,target,source,call,audit } = setup();
  t.after(() => state.db.close());
  await host.transact(v => observe(v,target,{...job,state:'done',revision:6},source));
  await seed();
  assert.equal((await call('status',{}))?.phase,'confirmed');
  await assert.rejects(host.transact(v => observe(v,{...target,resource:randomUUID()},job,source)));
  await assert.rejects(host.transact(v => observe(v,target,{...job,revision:7},source)));
  assert.equal(audit().length,1);
});

test('new uncertainty reopens a handled case but does not extend a running deadline',async t => {
  const { state,seed,host,job,target,source,call,command } = setup();
  t.after(() => state.db.close());
  await seed();
  const first = await call('status',{});
  state.now += 100;
  await host.transact(v => observe(v,target,{...job,revision:5},{...source,observed:state.now}));
  assert.equal((await call('status',{}))?.deadline,first?.deadline);
  await call('acknowledge',command(2));
  await call('handled',command(3));
  state.now += 100;
  await host.transact(v => observe(v,target,{...job,revision:6},{...source,observed:state.now}));
  const current = await call('status',{});
  assert.equal(current?.phase,'open');
  assert.equal(current?.deadline,state.now + 1_800_000);
});

test('clock crossing a deadline during authority recheck escalates even with no notification worker',async t => {
  const { state,host,access,seed } = setup();
  t.after(() => state.db.close());
  await seed();
  const layer = operator(host,async () => access,() => {
    const before = state.now;
    state.now = 1_800_010;
    return before;
  });
  const result = await layer('status',{});
  assert.equal(result?.review,'duty-owner');
  assert.equal(result?.freshness,'stale');
});

test('MCP refreshes the projected review after the last permission wait, as the human view does',async t => {
  const { state,seed,host,now,access,target,current,call } = setup();
  t.after(() => state.db.close());
  await seed();
  const principal = { ...target,agent:access.actor,sponsor:access.sponsor,grant:'grant',client:'client' };
  const revision = 'c'.repeat(64);
  const scope = { ...principal,source:{ kind:'core' as const,revision },restrictions:'d'.repeat(64) };
  let checks = 0;
  const family = attentionOperations(revision,{ hold(p,d,selection,use) {
    return host.transact(value => use({ transaction:{ value,current },scope,saved,now,
      async allowed(check) {
        if (selection.action === 'call' && check === d && ++checks === 2) state.now = 1_800_010;
        return true;
      }, grant:p.grant,client:p.client }));
  } });
  const saved = family.inventory.review(scope,'full',family.modules.map(m => m.descriptor),access.expires);
  const api = composeOperations(family.modules,[])(principal);
  const result = await api.call('core_attention_status_v1',{});
  assert.equal(checks,2);
  const human = await call('status',{});
  assert.equal(human?.review,'duty-owner');
  assert.equal(human?.freshness,'stale');
  assert.deepEqual(result,{ status:'ok',output:human });
});
