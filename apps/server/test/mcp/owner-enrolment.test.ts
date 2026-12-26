import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool } from 'pg';
import { enrolTestOwner } from '../../src/mcp/generation.ts';
import type { GuideBinding, GuideRegistry } from '../../src/installed-manual.ts';
import { privateTestIssuer, testConnection } from '../../src/mcp/owner-enrolment.ts';
import { PEOPLE_TURN } from '../../src/database.ts';

const target = { installation: 'install', workspace: 'main', site: 'site', stage: 'test' as const };
const client = { origin: 'https://management.test', callback: 'http://localhost/callback', clientId: 'desktop' };
const session = { id: 'session', actor: 'owner', name: 'Owner' };
const grant = '00000000-0000-4000-8000-000000000001';

// Script the restricted pool protocol. No SQL is executed and no credential is retained.
function fixture(failure?: 'client' | 'mfa' | 'epoch' | 'binding' | 'withdrawn' | 'stage' | 'expired' | 'wrong-owner') {
  const state = { approvals: 0, epochs: 0, terms: [] as string[], bound: false, committed: false, discarded: false };
  let checks = 0;
  function answer(sql: string, args: string[]) {
    if (sql === PEOPLE_TURN || sql.includes('set_config')) return '';
    if (sql.includes('identity.hold_session')) return 't';
    if (sql.includes('hold_test_enrolment')) {
      assert.deepEqual(args,['site','owner','session']);
      if (failure === 'stage' || (failure === 'expired' && ++checks > 1)) return null;
      return '11:12';
    }
    if (sql.includes('hold_test_client')) {
      if (failure === 'wrong-owner' && args[4] === 'peer') return 'f';
      assert.deepEqual(args.slice(0,6), ['install','main','site','test','owner','desktop']);
      state.approvals++;
      return failure === 'client' || (failure === 'withdrawn' && state.approvals > 1) ? 'f' : 't';
    }
    if (sql.includes('hold_test_registration')) return 't';
    if (sql.includes('hold_agent_session')) {
      assert.deepEqual(args, ['session','owner']);
      return failure === 'mfa' ? 'f' : 't';
    }
    if (sql.includes('hold_credential_owner')) {
      state.epochs++;
      return failure === 'epoch' && state.epochs > 1 ? '11:13' : '11:12';
    }
    if (sql.includes('held_owner_chain')) return JSON.stringify({ at: 1, owner: '11', credentials: '12',
      links: [{ agent: 'agent', issuer: null, expires: state.terms[0] === '0' ? 'never' : 3600001 }] });
    if (sql.includes('installation.site()')) return 'site';
    if (sql.includes('let_in')) {
      assert.deepEqual(args.slice(0,3), ['site','owner','desktop']);
      assert.equal(JSON.parse(args[3]!).preset, 'owner-v1');
      state.terms.push(args[4]!);
      return 'agent';
    }
    if (sql.includes('claim_issue') || sql.includes('record_credential_event')) return 't';
    if (sql.includes('isfinite(expires_at)')) return state.terms[0] === '0' ? 'never' : '1970-01-01T01:00:00Z';
    if (sql.includes('INSERT INTO installation.owner_enrolments')) {
      assert.deepEqual(args, ['agent','install','main','test','desktop']);
      state.bound = true;
      return grant;
    }
    if (sql.includes('FROM installation.owner_enrolments')) {
      assert.deepEqual(args, [grant,'install','main','test','desktop','site']);
      return JSON.stringify([failure === 'binding' ? 'other' : 'agent',failure === 'wrong-owner' ? 'peer' : 'owner','11','12']);
    }
    assert.fail('Unexpected enrolment statement');
  }
  const pool = { async connect() {
    return { on() {}, off() {}, release(error: Error | false) { state.discarded = !!error; },
      async query(q: string | {text: string; values: string[]}) {
        if (typeof q !== 'string') return { rows: [[answer(q.text,q.values)]] };
        if (q === 'COMMIT') state.committed = true;
        else assert.equal(q, 'BEGIN ISOLATION LEVEL READ COMMITTED');
        return { command: q };
      } };
  } } as unknown as Pool;
  return { state, pool, issue: (hours: number | 'never') =>
    enrolTestOwner(pool,session,target,client,{ operationId: 'example', hours }) };
}

test('Test enrolment binds the approved client and returns only a grant reference and chosen term', async () => {
  for (const hours of ['never', 1] as const) {
    const { state, issue } = fixture();
    assert.deepEqual(await issue(hours), { grant, expiresAt: hours === 'never' ? 'never' : '1970-01-01T01:00:00Z' });
    assert.deepEqual(state, { approvals: 2, epochs: 2, terms: [hours === 'never' ? '0' : '1'],
      bound: true, committed: true, discarded: false });
  }
});

test('Test enrolment discards the transaction on lost approval, MFA, epoch or binding', async () => {
  for (const failure of ['client','mfa','epoch','binding','withdrawn'] as const) {
    const { state, issue } = fixture(failure);
    await assert.rejects(issue('never'), /Client approval unavailable|Owner issuance refused|Owner binding refused/);
    assert.equal(state.committed, false);
    assert.equal(state.discarded, true);
    assert.equal(state.bound, failure === 'binding' || failure === 'withdrawn');
    if (failure === 'client' || failure === 'mfa') assert.deepEqual(state.terms, []);
  }
});

const url = client.origin + '/api/agents/test-connection';
const headers = { origin: client.origin, 'content-type': 'application/json', 'x-wiblet-review': 'test-owner' };
const stamp = { generation: 1, release: 'a'.repeat(64) };
const registry: GuideRegistry = { async withCurrent(_value,site,stage,use) {
  return use({ ...stamp, site,stage,state:'active' } as GuideBinding);
} };
const lease = { registry,signal:new AbortController().signal };
const review = { ...target, ...stamp, clientId: client.clientId, callback: client.callback,
  resource: client.origin + '/mcp', authority: 'test-owner' };
const command = { review, confirm: true, operationId: '00000000-0000-4000-8000-000000000002', hours: 'never' };
const post = (body: unknown, origin = client.origin) =>
  new Request(url,{ method: 'POST', headers: { ...headers, origin }, body: JSON.stringify(body) });
const identity = { current: async () => session };

test('review and explicit creation use the approved Test client and never expose the credential', async () => {
  for (const hours of ['never',1]) {
    const { pool, state } = fixture();
    const handle = testConnection(pool,identity,target,client,client.origin,lease);
    assert.deepEqual(await (await handle(new Request(url,{ headers })))?.json(),review);
    assert.deepEqual(state.terms,[]);
    const response = await handle(post({ ...command,hours }));
    assert.equal(response?.status,201);
    assert.equal(response?.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response?.json(),{ grant,resource: review.resource,
      expiresAt: hours === 'never' ? 'never' : '1970-01-01T01:00:00Z' });
    assert.deepEqual(state.terms,[hours === 'never' ? '0' : '1']);
  }
});

test('reject changed selections, implicit approval, wrong origin and foreign identity before issuance', async () => {
  const { pool,state } = fixture();
  const handle = testConnection(pool,identity,target,client,client.origin,lease);
  for (const change of [{ hours: 0 },{ hours: null },{ confirm: false },{ actor: 'peer' },{ preset: 'owner-v1' },
    { review: { ...review, stage: 'production' } },{ review: { ...review, clientId: 'other' } }])
    assert.equal((await handle(post({ ...command,...change })))?.status,'review' in change ? 403 : 422);
  assert.equal((await handle(post(command,'https://other.test')))?.status,403);
  assert.equal((await testConnection(pool,{ current: async () => null },target,client,client.origin,lease)(post(command)))?.status,401);
  assert.deepEqual(state.terms,[]);
});

test('connection creation rolls back when authority is lost before or after binding', async () => {
  for (const failure of ['client','wrong-owner','stage','expired','epoch','mfa','binding','withdrawn'] as const) {
    const { pool,state } = fixture(failure);
    const result = await testConnection(pool,identity,target,client,client.origin,lease)(post(command));
    assert.equal(result?.status,403,failure);
    assert.equal(state.committed,false);
    assert.equal(state.discarded,true);
    if (failure === 'expired') assert.equal(state.bound,true);
  }
});

test('a stale selection, unavailable lease or cancelled supervisor cannot create a connection', async () => {
  const { pool,state } = fixture();
  const missing: GuideRegistry = { async withCurrent() { return undefined; } };
  for (const changed of [{ ...lease, registry: missing }, { registry,signal:AbortSignal.abort() }]) {
    const handle = testConnection(pool,identity,target,client,client.origin,changed);
    assert.equal((await handle(post(command)))?.status,403);
  }
  const handle = testConnection(pool,identity,target,client,client.origin,lease);
  assert.equal((await handle(post({ ...command,review:{ ...review,generation:2 } })))?.status,403);
  assert.throws(() => testConnection(pool,identity,{ ...target,stage:'production' as never },client,client.origin,lease));
  assert.deepEqual(state.terms,[]);
});

test('Test dispatcher rechecks private stage access and the active release for every reference read', async () => {
  const { registeredIssuer } = await import('../../src/mcp/generation.ts');
  const controller = new AbortController();
  const source = privateTestIssuer(registeredIssuer(target,client), { registry,signal:controller.signal });
  let visible = true;
  const read = () => source.readIssued(async (sql,args) => {
    if (sql.includes('FROM installation.owner_enrolments')) return JSON.stringify(['agent','owner','11','12']);
    if (sql.includes('hold_test_client') || sql.includes('hold_test_registration')) return 't';
    assert.match(sql,/hold_private_test/);
    assert.deepEqual(args,['site','owner']);
    return visible ? 't' : 'f';
  },grant);
  assert.equal((await read())?.principal.agent,'agent');
  visible = false;
  assert.equal(await read(),null);
  visible = true;
  controller.abort();
  assert.equal(await read(),null);
});

test('a changed lease after the write discards the entire transaction', async () => {
  const { pool,state } = fixture();
  const withdrawn: GuideRegistry = { async withCurrent(value,site,stage,use) {
    await registry.withCurrent(value,site,stage,use);
    return undefined;
  } };
  const handle = testConnection(pool,identity,target,client,client.origin,{ ...lease,registry:withdrawn });
  assert.equal((await handle(post(command)))?.status,403);
  assert.ok(state.bound && state.discarded && !state.committed);
});

test('Agents and consent distinguish Test enrolments from installation-wide owners and scoped agents', async () => {
  const { installedAgentAccess } = await import('../../src/installed-agent-access.ts');
  const { consentPage } = await import('../../src/mcp/consent-page.ts');
  const host: import('../../../../internal/persistence/gateway.ts').Host = { transact: run => run(async sql => {
    if (sql.includes('lent_agents')) return JSON.stringify({ owner:true, agents:[
      { id:'bound',preset:'owner-v1' },{ id:'ordinary',preset:'owner-v1' },{ id:'scoped' }] });
    if (sql.includes('to_regclass')) return 'installation.owner_enrolments';
    if (sql.includes('json_agg')) return '["bound"]';
    if (sql.includes('installation.site')) return 'site';
    if (sql.includes('hold_agent_session')) return 't';
    if (sql.includes('hold_credential_owner')) return '11:12';
    assert.fail('Unexpected list statement');
  }) };
  assert.deepEqual((await installedAgentAccess(host,session,'site',host).list()).agents,
    [{ id:'bound',preset:'test-owner' },{ id:'ordinary',preset:'owner-v1' },{ id:'scoped' }]);
  const page = await consentPage(target)({page:'consent',creatorId:'owner',clientId:'desktop',redirectUri:client.callback,
    loopback:true,resource:review.resource,scopes:['mcp']},[{id:grant,label:'Example',expires:'never',preset:'Full Owner'}]);
  assert.match(page,/Test-only owner access/);
  assert.doesNotMatch(page,/Full Owner/);
});
