import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { inventory, resourceInventory, type ResourceScope } from '../../../internal/operations/registration.mts';
import { contactObligations, reviewBindings, type ReviewPolicy } from '../src/contact-obligations.ts';
import { composeOperations, operationTools } from '../src/mcp/dispatch.ts';
import { network } from '../src/mcp/network.ts';

const place = { installation: 'testkit', site: 'north', stage: 'test' as const, workspace: 'main' };
const target = { ...place, instance: 'orders', digest: 'a'.repeat(64) };
const principal = { ...place, agent: 'reviewer', sponsor: 'owner', grant: 'specific', client: 'fixture' };
const scope: ResourceScope = { ...principal, destination: 'test', resource: 'contact-review', restrictions: '1'.repeat(64),
  source: { kind: 'plugin', binding: target.instance, packageDigest: target.digest } };
const fact = { event: 'evt1', record: 'order1', slot: 'guest', generation: 1 };
const rule = { rule: 'review', version: 1, owner: 'manager', grant: 'workload', recipient: principal.agent };
const origin = 'https://test.invalid';
const name = (action: string) => 'core_contact_review_' + action + '_v1';

function kit(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(),'review-'));
  const file = join(dir,'db');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(dir,{ recursive: true }); });
  const state = { active: true, visible: true, version: 1, grant: rule.grant, recipient: rule.recipient,
    credential: principal.grant, revoke: false, proof: false, loseOnReceipt: false, expires: Date.now() + 60_000 };
  const registry = resourceInventory(reviewBindings);
  let saved = registry.review(scope,'granular',inventory(reviewBindings).descriptors,state.expires);
  const policy: ReviewPolicy = {
    activation: () => state.active ? { ...rule, version: state.version, grant: state.grant, recipient: state.recipient } : null,
    access: (_,p) => !state.revoke && p.grant === state.credential && p.client === principal.client
      ? { scope, saved, expires: state.expires, grant: state.credential, client: principal.client } : null,
    visible: () => state.visible,
    receipt: (_,item,claim) => {
      if (state.loseOnReceipt) state.visible = false;
      return state.proof && item.event === fact.event && claim.request === 'same' ? 'linked' : null;
    },
  };
  const make = () => contactObligations(db,target,policy);
  let service = make();
  db.exec('CREATE TABLE orders (event TEXT PRIMARY KEY) STRICT');
  function commit(event = fact, rollback = false) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT OR IGNORE INTO orders VALUES (?)').run(event.event);
      service.record(event);
      if (!rollback) db.exec('COMMIT');
    } finally { if (db.isTransaction) db.exec('ROLLBACK'); }
  }
  const call = (action: Parameters<typeof service.call>[1], input = {}) => service.call(principal,action,input);
  async function rpc(action?: string, args: object = {}) {
    const tools = operationTools(composeOperations(service.operations,[]), async () => principal);
    const handle = network(origin,async () => ({ active: true, iss: origin + '/api/auth', aud: origin + '/mcp',
      sub: principal.sponsor, client_id: principal.client, token_type: 'Bearer', grant: principal.grant,
      exp: Math.floor(Date.now()/1000)+60, scope: 'mcp' }),tools);
    const method = action ? 'tools/call' : 'tools/list';
    const params = action ? { name: name(action), arguments: args } : {};
    const response = await handle(new Request(origin + '/mcp',{ method: 'POST', headers: {
      authorization: 'Bearer synthetic', 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25', 'mcp-method': method, ...(action ? { 'mcp-name': name(action) } : {}),
    }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
    assert.equal(response?.status,200);
    const body = await response!.text();
    const data = body.split('\n').find(line => line.startsWith('data:'))?.slice(5) ?? body;
    return JSON.parse(data).result;
  }
  return { state, call, commit, rpc, policy, db, service,
    narrow() { saved = registry.review(scope,'granular',inventory(reviewBindings).descriptors.slice(0,1),state.expires); },
    restart() { db.close(); db = new DatabaseSync(file); service = make(); } };
}

test('source transaction, duplicate events, generation changes and inactive boundaries', async t => {
  const k = kit(t);
  assert.throws(() => k.service.record(fact));
  k.commit(fact,true);
  assert.equal(k.db.prepare('SELECT count(*) n FROM orders').get()?.n,0);
  k.state.active = false;
  k.commit();
  k.state.active = true;
  k.commit();
  k.commit({ ...fact, event: 'same_generation' });
  assert.deepEqual((await k.rpc('inbox')).structuredContent.output.items,[]);
  assert.throws(() => k.commit({ ...fact, slot: 'different' }));
  k.commit({ ...fact, event: 'new', generation: 3 });
  const { ref } = (await k.rpc('inbox')).structuredContent.output.items[0];
  const read = (await k.rpc('read',{ ref })).structuredContent;
  assert.deepEqual(await k.call('inspect',{ ref }),read);
  assert.deepEqual((await k.rpc('inspect',{ ref })).structuredContent,read);
  k.commit({ ...fact, event: 'late', generation: 2 });
  assert.deepEqual((await k.rpc('inbox')).structuredContent.output.items,[{ ref, read: true, state: 'pending' }]);
  k.commit({ ...fact, event: 'replace', generation: 4 });
  const items = (await k.rpc('inbox')).structuredContent.output.items;
  assert.equal(items.length,1);
  assert.notEqual(items[0].ref,ref);
  assert.equal(items[0].read,false);
  assert.deepEqual(await k.call('claim',{ ref, request: 'old' }),{ status: 'ok', output: { status: 'unavailable' } });
});

test('native MCP and direct operations use the same claim, receipt and projection across restart', async t => {
  const k = kit(t);
  k.commit(); k.commit();
  const list = await k.rpc();
  assert.deepEqual(list.tools.map((v:{name:string}) => v.name),['inbox','inspect','read','claim','reconcile'].map(name));
  const inbox = (await k.rpc('inbox')).structuredContent;
  assert.deepEqual(await k.call('inbox'),inbox);
  assert.doesNotMatch(JSON.stringify(inbox),/order1|guest|manager|workload|evt1/);
  const { ref } = inbox.output.items[0];
  const input = { ref, request: 'same' };
  const claimed = (await k.rpc('claim',input)).structuredContent;
  assert.equal(claimed.output.items[0].state,'unknown');
  k.restart();
  assert.deepEqual(await k.call('claim',input),claimed);
  assert.deepEqual((await k.rpc('reconcile',{ ref })).structuredContent,claimed);
  assert.equal((await k.rpc('claim',{ ref, request: 'new' })).structuredContent.output.status,'unavailable');
  assert.equal((await k.rpc('reconcile',{ ref, outcome: 'linked' })).structuredContent.status,'invalid');
  k.state.proof = true;
  k.state.loseOnReceipt = true;
  assert.notEqual((await k.call('reconcile',{ ref })).status,'ok');
  k.state.visible = true; k.state.loseOnReceipt = false;
  assert.deepEqual(await k.call('inspect',{ ref }),claimed);
  const done = (await k.rpc('reconcile',{ ref })).structuredContent;
  assert.equal(done.output.items[0].state,'linked');
  k.commit();
  assert.deepEqual(await k.call('inspect',{ ref }),done);
  assert.deepEqual((await k.rpc('inbox')).structuredContent.output.items,[]);
});

test('source visibility, grant replacement, reassignment, revocation and narrowed discovery fail closed', async t => {
  const k = kit(t);
  k.commit();
  const ref = (await k.rpc('inbox')).structuredContent.output.items[0].ref;
  for (const change of [{ visible: false },{ grant: 'replacement' },{ version: 2 },{ active: false },{ recipient: 'other' }]) {
    const before = { ...k.state };
    Object.assign(k.state,change);
    assert.deepEqual((await k.rpc('inbox')).structuredContent.output.items,[]);
    assert.deepEqual(await k.call('inspect',{ ref }),await k.call('inspect',{ ref: 'absent' }));
    Object.assign(k.state,before);
  }
  for (const change of [{site:'south'},{agent:'other'},{sponsor:'other'},{stage:'production' as const}])
    assert.notEqual((await k.service.call({ ...principal,...change },'inbox',{})).status,'ok');
  assert.throws(() => contactObligations(k.db,{ ...target,stage:'production' as 'test' },k.policy));
  k.narrow();
  assert.equal((await k.rpc()).tools.length,1);
  assert.equal((await k.rpc('claim',{ ref, request: 'same' })).isError,true);
  assert.notEqual((await k.call('claim',{ ref, request: 'same' })).status,'ok');
  k.state.revoke = true;
  assert.deepEqual((await k.rpc()).tools,[]);
});

test('a request cannot be reused across participants or reconciled by a replacement credential', async t => {
  const k = kit(t);
  k.commit();
  k.commit({ ...fact, slot: 'purchaser', event: 'evt2' });
  const [other, original] = (await k.rpc('inbox')).structuredContent.output.items;
  const input = { ref: original.ref, request: 'same' };
  const claim = await k.call('claim',input);
  assert.deepEqual(claim,{ status: 'ok', output: { status: 'ok', items: [{ ...original, state: 'unknown' }] } });
  const unavailable = { status: 'ok', output: { status: 'unavailable' } };
  assert.deepEqual(await k.call('claim',{ ...input, ref: other.ref }),unavailable);
  k.state.credential = 'new';
  k.state.proof = true;
  const next = { ...principal, grant: 'new' };
  assert.deepEqual(await k.service.call(next,'claim',input),unavailable);
  assert.deepEqual(await k.service.call(next,'reconcile',{ ref: original.ref }),unavailable);
  assert.equal(k.db.prepare('SELECT count(*) n FROM review_claims').get()?.n,1);
  k.state.credential = principal.grant;
  k.state.expires = Date.now();
  assert.deepEqual((await k.rpc()).tools,[]);
});

test('a second source cannot resolve the first instance’s reference or inherit its approval', async t => {
  const k = kit(t);
  k.commit();
  const { ref } = (await k.rpc('inbox')).structuredContent.output.items[0];
  const second = contactObligations(k.db,{ ...target, instance: 'second' },k.policy);
  assert.notEqual((await second.call(principal,'inspect',{ ref })).status,'ok');
  assert.equal((await k.rpc('claim',{ ref, request: 'same', recipient: 'other' })).structuredContent.status,'invalid');
  assert.equal(k.db.prepare('SELECT count(*) n FROM review_claims').get()?.n,0);
});
