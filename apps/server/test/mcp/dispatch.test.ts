import assert from 'node:assert/strict';
import test from 'node:test';
import { composeOperations, defineOperation, operationTools, type AuthenticatedPrincipal } from '../../src/mcp/dispatch.ts';
import { resourceInventory, type ResourceScope } from '../../../../internal/operations/registration.mts';
import { withInputSchema, type Binding } from '../../../../internal/operations/catalogue.mts';
import { mcpHandler,draftTools } from '../../src/mcp/handler.ts';

const principal: AuthenticatedPrincipal = {
  installation: 'one', workspace: 'work', site: 'gallery', stage: 'test',
  agent: 'helper', sponsor: 'creator', grant: 'grant-1', client: 'example',
};
const scope: ResourceScope = {
  ...principal, destination: 'preview', resource: 'gallery/entry', restrictions: 'b'.repeat(64),
  source: { kind: 'plugin', packageDigest: 'a'.repeat(64), binding: 'example.one' },
};
const write: Binding = {
  id: 'example.record.change', major: 1, owner: 'example', revision: 'c'.repeat(64), target: 'stage-record',
  kind: 'act', purpose: 'Change this example record.', input: 'change-1', output: 'public-1',
  errors: 'record-1', checks: ['creator','site','grant','record'], preconditions: ['current-revision'],
  retry: 'reconcile', retention: 'history', jobs: 'none', preview: null, reverse: null,
  verify: 'example.record.read', guide: 'example/record.md',
};
const read: Binding = { ...write, id: write.verify, purpose: 'Read one record.', kind: 'read', retry: 'read' };
const schema = { type: 'object', additionalProperties: false, properties: {} } as const;
type Output = { label: string; private?: string };

function fixture(expires: number | null = 20) {
  const state = { current: scope, ancestor: true, outage: '' as string, active: true, revokeDuringWrite: false, creator: true, commits: 0, calls: 0, owner: false };
  const active = resourceInventory([read, write].map(b => withInputSchema(b, schema)));
  const make = (binding: Binding) => defineOperation<{ changes: number }, true, Output>({
    binding, inputSchema: schema,
    decode: raw => raw && typeof raw === 'object' && !Array.isArray(raw) && !Object.keys(raw).length ? true : undefined,
    async hold(_principal, descriptor, target, run) {
      if (target.action === 'call' && state.outage === 'before') throw Error('store unavailable');
      const transaction = { changes: 0 };
      const result = await run({
        scope: state.current, grant: principal.grant, client: principal.client, transaction, now: () => 10,
        saved: state.owner ? active.review(state.current, 'granular', [descriptor], expires) : snapshot,
        allowed: async operation => state.active && state.ancestor && state.creator && operation.fingerprint === descriptor.fingerprint &&
          (target.action === 'list' || target.input === true) && operation.effects.every(e => ['record-write','read'].includes(e)),
      });
      state.commits += transaction.changes;
      if (target.action === 'call' && state.outage === 'after') throw Error('lost response');
      return result;
    },
    async run(tx) {
      state.calls++;
      if (binding === write) tx.changes++;
      if (state.revokeDuringWrite) { state.active = false; state.creator = false; }
      return { label: 'public', private: 'hidden' };
    },
    project: ({ label }) => ({ label }),
  });
  const old = make(read), next = make(write);
  const snapshot = resourceInventory([withInputSchema(read,schema)]).review(scope, 'full', [old.descriptor], expires);
  const bind = composeOperations([old, next], []);
  return { old, next, state, bind, make };
}

test('composition rejects collisions, legacy name reuse and descriptors without registered services', async () => {
  const { old } = fixture();
  const shadow = fixture().make({ ...read, id: 'core.site.read' });
  assert.throws(() => composeOperations([shadow], []), /collision/);
  assert.throws(() => composeOperations([old, old], []), /collision/);
  assert.throws(() => composeOperations([old], [old.descriptor.name]), /collision/);
  assert.throws(() => composeOperations([{ ...old }], []), /Unknown operation/);
  assert.deepEqual(await composeOperations([], [])(principal).list(), []);
  const response = await mcpHandler(undefined,undefined,async()=>({status:200,said:{status:'ok',tools:[...draftTools(),...draftTools(),{name:old.descriptor.name}]}}))(JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'tools/list' }));
  const names = JSON.parse(response!).result.tools.map((t: { name: string }) => t.name);
  for (const name of ['core_site_read_v1', 'core_entries_find_v1', 'core_entry_read_v1', 'core_entry_save_v1',
    'core_entry_create_v1', 'core_schema_read_v1', 'core_entry_set_field_v1'])
    assert.equal(names.filter((n: string) => n === name).length, 1);
  assert.ok(!names.includes(old.descriptor.name));
});

test('a scoped snapshot stays frozen across mounts, list and direct calls', async () => {
  const { bind, old, next, state } = fixture();
  const api = bind(principal);
  const tools = await api.list();
  assert.deepEqual(tools.map(t => t.name), [old.descriptor.name]);
  assert.equal(tools[0]!.annotations.readOnlyHint, true);
  for (const name of ['unknown', 'constructor', next.descriptor.name])
    assert.deepEqual(await api.call(name, {}), { status: 'denied' });
  assert.deepEqual(await api.call(old.descriptor.name, { sponsor: 'other' }), { status: 'invalid' });
  assert.equal(state.calls, 0);
  assert.deepEqual(await api.call(old.descriptor.name, {}), { status: 'ok', output: { label: 'public' } });
  state.current = { ...scope, source: { kind: 'plugin', packageDigest: 'd'.repeat(64), binding: 'example.one' } };
  assert.deepEqual(await api.list(), []);
  assert.deepEqual(await api.call(old.descriptor.name, {}), { status: 'denied' });
});

test('each trusted identity and grant must match the held resource on both paths', async () => {
  const { bind, old, state } = fixture();
  for (const field of Object.keys(principal)) {
    const api = bind({ ...principal, [field]: field === 'stage' ? 'dev' : 'other' });
    assert.deepEqual(await api.list(), []);
    assert.deepEqual(await api.call(old.descriptor.name, {}), { status: 'denied' });
  }
  assert.equal(state.calls, 0);
});

test('a live owner can see newly mounted effects and creator loss rolls back the transaction', async () => {
  const { bind, next, state } = fixture();
  state.owner = true;
  const api = bind(principal);
  assert.equal((await api.list()).length, 2);
  assert.equal((await api.call(next.descriptor.name, {})).status, 'ok');
  state.revokeDuringWrite = true;
  assert.equal((await api.call(next.descriptor.name, {})).status, 'denied');
  assert.equal(state.commits, 1);
  state.creator = true;
  assert.deepEqual(await api.list(), []);
  assert.equal((await api.call(next.descriptor.name, {})).status, 'denied');
  assert.equal(state.calls, 2);
});

test('the shared transport adapter checks verified client, grant and creator on every resolution', async () => {
  const { bind, state, old } = fixture();
  const binding = { creatorId: principal.sponsor, clientId: principal.client, grantId: principal.grant };
  const tools = operationTools(bind, async () => state.active ? principal : null);
  for (const part of Object.keys(binding)) assert.equal(await tools.resolve({ ...binding, [part]: 'wrong' }), null);
  const api = await tools.resolve(binding);
  assert.ok(api);
  assert.equal((await tools.list(api))[0]?.name, old.descriptor.name);
  const answer = await tools.call(api, old.descriptor.name, {});
  assert.equal(answer.isError, false);
  assert.ok(!JSON.stringify(answer).includes('hidden'));
  state.active = false;
  assert.equal(await tools.resolve(binding), null);
  assert.deepEqual(await tools.list(api), []);
  assert.equal((await tools.call(api, old.descriptor.name, {})).isError, true);
});

test('malformed hidden and missing calls are indistinguishable, visible arguments still validate', async () => {
  const { bind, old, next, state } = fixture();
  const api = bind(principal);
  const tools = operationTools(bind, async () => principal);
  const malformed = { unexpected: true };
  const missing = await tools.call(api, 'missing', malformed);
  assert.deepEqual(missing.structuredContent, { status: 'denied' });
  assert.deepEqual(await tools.call(api, next.descriptor.name, malformed), missing);
  assert.deepEqual(await api.call(old.descriptor.name, malformed), { status: 'invalid' });
  state.active = false;
  assert.deepEqual(await tools.call(api, old.descriptor.name, malformed), missing);
  assert.equal(state.calls, 0);
  assert.equal(state.commits, 0);
});

test('executable pins cover schema changes even when the input name and revision stay fixed', () => {
  const { old } = fixture();
  const reviewed = withInputSchema(read,schema);
  const saved = resourceInventory([reviewed]).review(scope,'granular',[old.descriptor],null);
  assert.ok(saved);
  const reordered = withInputSchema(read,{ properties: {}, additionalProperties: false, type: 'object' });
  assert.deepEqual(resourceInventory([reordered]).visible(scope,saved,10),[old.descriptor]);
  const changed = { ...schema, properties: { target: { type: 'string' } }, required: ['target'] };
  assert.deepEqual(resourceInventory([withInputSchema(read,changed)]).visible(scope,saved,10),[]);
  assert.throws(() => withInputSchema(reviewed,changed));
  assert.deepEqual(resourceInventory([read]).visible(scope,saved,10),[]);
});

test('permanent snapshots still stop on creator or ancestor withdrawal', async () => {
  for (const field of ['creator','ancestor'] as const) {
    const { bind, old, state } = fixture(null);
    const api = bind(principal);
    assert.equal((await api.list()).length,1);
    state[field] = false;
    assert.deepEqual(await api.list(),[]);
    assert.deepEqual(await api.call(old.descriptor.name,{}),{ status: 'denied' });
    assert.equal(state.calls,0);
  }
});

test('an outage before execution is unavailable, losing a write response is unknown', async () => {
  const { bind, old, next, state } = fixture(null);
  state.owner = true;
  const api = bind(principal);
  state.outage = 'before';
  assert.deepEqual(await api.call(next.descriptor.name,{}),{ status: 'unavailable' });
  assert.equal(state.calls,0);
  state.outage = 'after';
  assert.deepEqual(await api.call(old.descriptor.name,{}),{ status: 'unavailable' });
  assert.deepEqual(await api.call(next.descriptor.name,{}),{ status: 'unknown' });
  assert.equal(state.commits,1);
});

test('a connection cannot follow a grant into another stage during list or before call', async () => {
  const { bind, old, state } = fixture(null);
  let stage = principal.stage, reads = 0;
  const tools = operationTools(bind, async () => {
    if (++reads === 3) stage = 'production';
    return { ...principal, stage };
  });
  const api = await tools.resolve({ creatorId:principal.sponsor, clientId:principal.client, grantId:principal.grant });
  assert.ok(api);
  assert.deepEqual(await tools.list(api),[]);
  stage = principal.stage;
  assert.deepEqual((await tools.call(api, old.descriptor.name,{})).structuredContent,{ status:'denied' });
  assert.equal(state.calls,0);
});

test('issuer outage before a call exposes no operation metadata and cannot reach the service', async () => {
  const { bind, old, state } = fixture();
  let down = false;
  const tools = operationTools(bind, async () => {
    if (down) throw Error('issuer is offline');
    return principal;
  });
  const api = await tools.resolve({ creatorId: principal.sponsor, clientId: principal.client, grantId: principal.grant });
  assert.ok(api);
  down = true;
  const refusal = await tools.call(api, old.descriptor.name, {});
  assert.deepEqual(refusal.structuredContent, { status: 'unavailable' });
  assert.deepEqual(await tools.call(api, 'missing', {}), refusal);
  assert.equal(state.calls, 0);
});
