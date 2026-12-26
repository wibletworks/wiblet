import test from 'node:test';
import assert from 'node:assert/strict';
import { declaration, mock, type Scope } from './reference.mts';
import { register } from '../../tools/analytics-fixture/mock.mts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const scope: Scope = { installation: id(1), site: id(2), instance: id(3), stage: 'test' };
const page = { page: id(4), release: id(5), contentRevision: id(6), templateVersion: id(7) };
const all = ['inspect', 'plan', 'configure'] as const;
const inspect = { operation: 'inspect' } as const;
const enable = { mode: 'capture', expected: 1 } as const;
type Client = ReturnType<ReturnType<typeof mock>['grant']>;
function rpc(c: Client, method: string, params = {}) {
  const response = JSON.parse(c.mcp(JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }))!);
  assert.equal(response.id, 1);
  return response;
}
function invoke(c: Client, op: string, args = {}) {
  const response = rpc(c, 'tools/call', { name: 'plugin_posthog_' + op + '_v1', arguments: args });
  if (response.error) return response.error;
  assert.deepEqual(JSON.parse(response.result.content[0].text), response.result.structuredContent);
  return response.result.structuredContent;
}

test('offline provider registration is closed, versioned, portable and detached', () => {
  for (const invalid of [{ endpoint: 'https://example.invalid' }, { status: 'live' },
    { provides: [{ service: 'analytics.events', major: 2 }] }, { operations: {} }]) {
    assert.throws(() => register({ ...declaration, ...invalid } as typeof declaration, scope, page));
  }
  const another = JSON.parse(JSON.stringify(declaration).replaceAll('posthog', 'example'));
  const stage = register(another, scope, page);
  another.operations.inspect.id = 'other';
  const reader = stage.grant('reader', ['inspect'], 20);
  assert.equal(rpc(reader, 'tools/list').result.tools[0].name, 'plugin_example_inspect_v1');
  assert.throws(() => mock({ ...scope, stage: 'production' as never }, page));
});

test('MCP configures capture, admin reads and changes it, all surfaces see the same full report', () => {
  const stage = mock(scope, page);
  const c = stage.grant('editor', all, 100);
  assert.equal(rpc(c, 'initialize').result.capabilities.tools instanceof Object, true);
  const tools = rpc(c, 'tools/list').result.tools;
  assert.deepEqual(tools.map((d: {name: string}) => d.name), all.map(op => 'plugin_posthog_' + op + '_v1'));
  assert.deepEqual(tools[2].inputSchema.required, ['expected', 'mode']);
  assert.equal(invoke(c, 'inspect').data.mode, 'off');
  const { ticket } = stage.consent();
  const before = stage.navigation(id(9), ticket);
  assert.equal(invoke(c, 'plan', enable).data.generation, 1);
  assert.equal(invoke(c, 'configure', enable).data.mode, 'capture');
  assert.equal(before(), 'off');
  assert.equal(stage.navigation(id(10), ticket)(), 'captured');
  const receipt = stage.committedAcceptance(id(11), ticket);
  assert.equal(receipt(), 'captured');
  assert.equal(stage.committedAcceptance(id(11), ticket)(), 'duplicate');
  const admin = c.admin(inspect);
  assert.deepEqual(admin.model?.metrics, { pageviews: 1, conversions: 1, asOf: 0 });
  assert.deepEqual(admin.model?.controls, ['plan', 'configure']);
  assert.deepEqual(invoke(c, 'inspect'), admin.result);
  assert.deepEqual(JSON.parse(c.cli(JSON.stringify(inspect))), c.api(inspect));
  assert.deepEqual(c.api(inspect), admin.result);
  assert.equal(invoke(c, 'inspect').data.captures.length, 2);
  stage.reportHealth('offline');
  assert.match(c.admin(inspect).model!.status, /stale/);
  const body = 'mode=off&expected=2&operation=';
  assert.deepEqual(c.submit(body + 'plan').result, invoke(c, 'plan', { expected: 2, mode: 'off' }));
  assert.equal(c.submit(body + 'configure&mode=capture').result.status, 'invalid');
  assert.equal(c.submit(body + 'configure').result.status, 'ok');
  assert.equal(invoke(c, 'inspect').data.mode, 'off');
  assert.equal(invoke(c, 'configure', enable).status, 'conflict');
  assert.equal(receipt(), 'off');
});

test('no replay after withdrawal, consent replacement, generation change or across stage instances', () => {
  const a = mock(scope, page);
  const b = mock({ ...scope, stage: 'dev', instance: id(19) }, page);
  const other = mock({ ...scope, instance: id(20) }, page);
  const ca = a.grant('editor', all, 100);
  invoke(ca, 'configure', enable);
  const consent = a.consent();
  const pending = a.committedAcceptance(id(30), consent.ticket);
  consent.withdraw();
  const next = a.consent();
  assert.equal(pending(), 'off');
  assert.equal(a.committedAcceptance(id(30), next.ticket)(), 'off');
  const late = a.navigation(id(31), next.ticket);
  invoke(ca, 'configure', { expected: 2, mode: 'off' });
  invoke(ca, 'configure', { expected: 3, mode: 'capture' });
  assert.equal(late(), 'off');
  for (const stage of [b, other]) {
    const c = stage.grant('editor', all, 100);
    assert.equal(invoke(c, 'inspect').data.mode, 'off');
    invoke(c, 'configure', enable);
    assert.equal(stage.navigation(id(32), next.ticket)(), 'off');
    assert.equal(stage.navigation(id(33), stage.consent().ticket)(), 'captured');
  }
  assert.deepEqual(invoke(ca, 'inspect').data.captures, []);
  assert.throws(() => a.navigation('?email=test@example.invalid', next.ticket));
});

test('replacement, revocation and expiry close all surfaces including previously discovered tools', () => {
  const stage = mock(scope, page);
  const old = stage.grant('agent', all, 50);
  assert.equal(rpc(old, 'tools/list').result.tools.length, 3);
  const reader = stage.grant('agent', ['inspect'], 100);
  assert.equal(rpc(reader, 'tools/list').result.tools.length, 1);
  assert.deepEqual(reader.admin(inspect).model?.controls, []);
  assert.equal(invoke(reader, 'configure', enable).code, -32602);
  const revoked = stage.grant('revoked', all, 100);
  stage.revoke('revoked');
  const expired = stage.grant('expired', all, 5);
  stage.advance(5);
  for (const c of [old, revoked, expired, stage.grant('blind', ['configure'], 100)]) {
    assert.deepEqual(rpc(c, 'tools/list').result.tools, []);
    assert.equal(invoke(c, 'inspect').code, -32602);
    assert.equal(invoke(c, 'configure', enable).code, -32602);
    assert.deepEqual(c.api(inspect), { status: 'denied' });
    assert.equal(c.admin(inspect).model, null);
    assert.equal(c.submit('operation=configure&mode=capture&expected=1').result.status, 'denied');
  }
  assert.equal(invoke(reader, 'inspect').data.generation, 1);
});

test('notifications and extra actor, scope or credential fields cannot write', () => {
  const c = mock(scope, page).grant('editor', all, 10);
  assert.equal(c.mcp(JSON.stringify({ jsonrpc: '2.0', method: 'tools/call',
    params: { name: 'plugin_posthog_configure_v1', arguments: enable } })), undefined);
  for (const extra of [{ actor: 'other' }, { stage: 'dev' }, { key: 'old' }, { site: id(42) }]) {
    assert.equal(invoke(c, 'configure', { ...enable, ...extra }).code, -32602);
  }
  assert.equal(invoke(c, 'inspect').data.generation, 1);
});

test('a plan-only grant cannot apply via another surface or inherit a replacement grant', () => {
  const stage = mock(scope, page);
  const planner = stage.grant('editor', ['inspect', 'plan'], 100);
  assert.equal(invoke(planner, 'plan', enable).status, 'ok');
  assert.equal(invoke(planner, 'configure', enable).code, -32602);
  assert.equal(planner.api({ operation: 'configure', change: enable }).status, 'denied');
  assert.equal(JSON.parse(planner.cli(JSON.stringify({ operation: 'configure', change: enable }))).status, 'denied');
  assert.equal(planner.submit('operation=configure&mode=capture&expected=1').result.status, 'denied');
  const editor = stage.grant('editor', all, 100);
  assert.equal(invoke(planner, 'inspect').code, -32602);
  assert.equal(invoke(editor, 'inspect').data.generation, 1);
});
