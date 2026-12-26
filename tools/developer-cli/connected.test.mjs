import assert from 'node:assert/strict';
import test from 'node:test';
import { Socket } from 'node:net';
import { sourceRoutes } from '../../apps/server/src/origin/routes.ts';
import { SITE_TOOLS, use } from '../../apps/server/src/mcp/site-tools.ts';
import { connected } from './connected.mjs';

const secret = 'private-fixture';
const until = '2099-01-01T00:00:00Z';
const read = async (verb, resolve, expected = 0) => {
  const { code, stdout } = await connected([...verb.split(' '), '--json'], resolve);
  assert.equal(code, expected);
  assert.ok(!stdout.includes(secret));
  assert.equal(stdout.trim().split('\n').length, 1);
  const body = JSON.parse(stdout);
  assert.equal(body.format, 1);
  assert.equal(body.ok, expected === 0);
  return body.result ?? body.error.code;
};

test.beforeEach(t => {
  const trap = () => { throw Error(secret); };
  const fetch = t.mock.method(globalThis, 'fetch', trap);
  const socket = t.mock.method(Socket.prototype, 'connect', trap);
  t.after(() => assert.equal(fetch.mock.callCount() + socket.mock.callCount(), 0));
});

test('exact grammar before authentication, no ambient network or caller fallback', async () => {
  const trap = () => { throw Error(secret); };
  let resolved = 0;
  const resolve = async () => { resolved++; return null; };
  for (const verb of ['auth status --token ' + secret, 'source pull', 'mcp call', 'doctor --target live',
    'doctor --target test --receipt x', 'auth status --json', 'docs list --client x']) {
    assert.equal(await read(verb, resolve, 2), 'usage');
  }
  assert.equal(resolved, 0);
  for (const verb of ['auth status', 'source status', 'docs list', 'mcp list', 'doctor --target test']) {
    assert.equal(await read(verb, resolve, 1), 'denied');
    assert.equal(await read(verb, trap, 1), 'unavailable');
  }
  assert.equal(resolved, 5);

});

test('current session only and owner-only source through ordinary sourceRoutes', async () => {
  let actor = 'owner', calls = 0;
  const source = sourceRoutes({
    async read(who) {
      calls++;
      assert.deepEqual(who, { actor, sure: false });
      return who.actor === 'owner' ? { site: { name: secret }, ways: ['git'], way: 'git', projects: [],
        keys: [{ name: secret }], servers: [], repository: { address: secret }, busy: 'checking' } : null;
    },
  }, {});
  const sessions = [{ current: false, agent: secret }, { current: true, until, agent: secret }];
  const paths = [];
  const person = async () => ({ kind: 'person', async get(path) {
    paths.push(path);
    if (path === '/api/account') return { status: 200, said: { sessions } };
    const said = await source({ id: secret, actor });
    return { status: said ? 200 : 403, said };
  } });
  assert.deepEqual(await read('auth status', person), { kind: 'person', expiresAt: '2099-01-01T00:00:00.000Z' });
  sessions[1].until = '2000-01-01T00:00:00Z';
  assert.equal(await read('auth status', person, 1), 'denied');
  assert.deepEqual(await read('source status', person), { sitePresent: true, selection: 'git',
    repositoryPresent: true, busy: 'checking', freshness: 'unchecked' });
  actor = 'editor';
  assert.equal(await read('source status', person, 1), 'denied');
  assert.equal(await read('source status', async () => ({ kind: 'agent', ask: assert.fail }), 1), 'denied');
  assert.equal(calls, 2);
  assert.deepEqual(paths, ['/api/account', '/api/account', '/api/source', '/api/source']);
});

test('MCP site tool and CLI share agent Ask and observe revocation', async () => {
  const tool = SITE_TOOLS.find(t => t.name === 'core_site_read_v1');
  let response = { status: 200, said: { status: 'ok', agent: secret, whole: false, mayChange: true, until, collections: [{ name: secret }] } };
  const ask = async (path, body) => {
    assert.equal(path, tool.path);
    assert.deepEqual(body, {});
    return response;
  };
  const agent = async () => ({ kind: 'agent', ask });
  assert.equal((await use(tool, {}, ask)).isError, false);
  assert.deepEqual(await read('auth status', agent), { kind: 'agent', expiresAt: '2099-01-01T00:00:00.000Z',
    wholeSiteContent: false, mayChangeDrafts: true, visibleCollections: 1 });
  for (response of [{ status: 401 }, { status: 403 }, { status: 200, said: { status: 'fields-only' } }]) {
    assert.equal((await use(tool, {}, ask)).isError, true);
    assert.equal(await read('auth status', agent, 1), 'denied');
  }
  response = { status: 200, said: { status: 'ok', until: secret } };
  assert.equal(await read('auth status', agent, 1), 'unavailable');
});

test('caller-filtered lists, revocation between list and call, Test health only', async () => {
  const health = 'core_diagnostics_health_v1';
  const checked = Date.now();
  const output = { major: 1, stage: 'test', component: 'management', vantage: 'host', status: 'healthy',
    reason: 'probe_ok', checked, expires: checked + 60000, lastSuccess: checked, internal: secret };
  let listed = [health, 'core_docs_read_v1'], result = { status: 'ok', output }, calls = 0;
  const resolve = async () => ({ kind: 'agent', operations: {
    list: async () => listed.map(name => ({ name, description: secret })),
    async call(name, input) {
      calls++;
      assert.equal(name, health);
      assert.deepEqual(input, {});
      return result;
    },
  } });
  const doctor = 'doctor --target test';
  assert.deepEqual(await read('docs list', resolve), { tools: ['core_docs_read_v1'] });
  assert.deepEqual(await read('mcp list', resolve), { tools: listed });
  assert.equal(calls, 0);
  assert.equal((await read(doctor, resolve)).status, 'healthy');
  for (const patch of [{ stage: 'live' }, { expires: checked }, { component: secret }, { reason: secret }]) {
    result = { status: 'ok', output: { ...output, ...patch } };
    assert.equal(await read(doctor, resolve, 1), 'unavailable');
  }
  result = { status: 'denied', output };
  assert.equal(await read(doctor, resolve, 1), 'denied');
  listed = [];
  assert.deepEqual(await read('mcp list', resolve), { tools: [] });
  assert.equal(await read(doctor, resolve, 1), 'denied');
  assert.equal(calls, 6);
  listed = [health, health];
  assert.equal(await read('docs list', resolve, 1), 'unavailable');
});
