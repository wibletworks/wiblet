import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { writeStage } from '../../../../internal/publishing/access.ts';
import { digestOf, sha256, writeDelivery } from '../../../../internal/publishing/delivery.ts';
import type { Host, Value } from '../../../../internal/persistence/gateway.ts';
import { installedReleases, type TestReleasePorts } from '../../src/installed-releases.ts';
import { installedAdminCommands } from '../../src/mcp/installed-release-commands.ts';
import { installedSelector } from '../../src/mcp/installed-paths.ts';
import { installedCall, type InstalledOperations } from '../../src/mcp/installed-routes.ts';
import { mcpHandler } from '../../src/mcp/handler.ts';

const name = 'core_test_release_commands_v1', history = 'core_test_release_history_v1', approve = 'core_test_release_approve_v1';
async function setup(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'installed-task-search-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const delivery = writeDelivery(folder);
  await writeStage(folder, { id: 'test', access: 'open', search: false });
  const file = Buffer.from('hidden-body'), hash = sha256(file);
  const manifest = { format: 1 as const, content: 'content', design: 'design', missing: hash,
    pages: [{ path: '/', label: 'secret-label', file: hash }], media: [] };
  const digest = digestOf(manifest);
  for (const expected of [-1, 0]) await delivery.activate({ manifest, digest, files: new Map([[hash, file]]) }, {
    expected, bundle: digest, approved: expected < 0 ? null :
      { candidateId: 'secret-copy', digest: 'internal', approval: '1', policy: 'p1' },
    actor: 'someone', by: 'hidden-author', at: '2026-01-01T00:00:00Z', operationId: 'fixture',
  }, async () => {});
  const state = { owner: true, root: '1', may: 'approve', grant: '10', generation: '1', receipt: true,
    pins: new Set([name, history, approve, 'core_test_release_activate_v1']), listed: 0 };
  const value: Value = async (sql, args) => {
    if (sql.includes('SELECT d.sponsor')) return state.owner && args[0] === 'bot' ? 'owner' : undefined;
    if (sql.includes('held_owner_chain')) return JSON.stringify({owner:state.root,credentials:'2',at:Date.now(),
      links:[{agent:'bot',issuer:null,expires:'never'}]});
    if (sql.includes('FOR SHARE')) return 'test';
    if (sql.includes('set_config')) return;
    if (sql.includes('SELECT releases.may')) {
      assert.equal(args[2], 'owner');
      return args[3] === state.may ? 't' : 'f';
    }
    if (sql.includes('max(generation)')) return state.generation;
    if (sql.includes('SELECT a.release FROM releases.activations')) {
      assert.deepEqual(args, ['site', 'test', '1', digest, 'secret-copy', 'fixture',
        'internal', '1', 'p1', 'someone', '2026-01-01T00:00:00Z']);
      return state.receipt ? 't-1' : undefined;
    }
    if (sql.includes('FROM releases.terms')) return;
    if (sql.includes('FROM releases.grants')) return state.grant;
    if (sql.includes('FROM releases.policies')) return '{"version":1,"independent":true}';
    assert.fail(sql);
  };
  const host: Host = { transact: run => run(value) };
  const controller = new AbortController();
  const scope = { installation: 'one', site: 'site', database: 'db', epoch: 1 };
  const mount = installedReleases(scope, { ...scope, publishing: { destination: 'test', folder, delivery } as TestReleasePorts['publishing'],
    authority: { bridge: false, holdFor(v, inventory) {
      assert.equal(v, value);
      return { async hold(principal, d, target, use) {
        assert.equal(target.action, 'list');
        state.listed++;
        const resource = { ...principal, destination: 'test', resource: 'test', restrictions: sha256('roles'),
          source: { kind: 'core' as const, revision: d.revision } };
        return use({ scope: resource, transaction: { principal, destination: 'test' }, grant: principal.grant,
          client: principal.client, saved: state.pins.has(d.name) ? inventory.review(resource, 'granular', [d], null) : null,
          now: Date.now, allowed: async () => state.owner });
      } };
    } },
  }, controller.signal);
  const settings: InstalledOperations = { installation:'one', origin:'http://localhost', identity:{ current:async()=>null },
    drafts:{} as InstalledOperations['drafts'], stageOperations:mount.stageOperations };
  const session = { actor:'owner', name:'Owner', id:'human-session' };
  const admin = (input: unknown) => installedAdminCommands(host, session, mount.stageOperations.commands!, input);
  const handler = mcpHandler(undefined, undefined, async (path, input) => {
    const tool = installedSelector(path);
    assert.ok(tool);
    return { status: 200, said: await installedCall(settings, host, 'site', 'bot', tool, input) };
  });
  const rpc = async (method: string, params = {}) =>
    JSON.parse((await handler(JSON.stringify({ jsonrpc:'2.0', id:1, method, params })))!);
  const call = (input: object) => rpc('tools/call', { name, arguments:input });
  return { state, folder, controller, admin, call, rpc };
}

test('installed Test discovery intersects the pinned tools and human release roles, with no activation call', async t => {
  const f = await setup(t);
  assert.equal(installedSelector('/api/agent/test/release/commands'), name);
  assert.equal(installedSelector('/api/agent/production/release/commands'), undefined);
  const list = (await f.rpc('tools/list')).result.tools;
  assert.ok(list.some((tool: { name: string }) => tool.name === name));
  const human = await f.admin({ query:'', kind:'change' });
  assert.equal(human.status, 'ready');
  assert.deepEqual(human.results.map(r => r.name), [approve]);
  const answer = (await f.call({ query:'' })).result;
  assert.equal(answer.isError, false);
  const agent = answer.structuredContent;
  assert.deepEqual(agent.results.map((r: { name: string }) => r.name), [approve, history]);
  assert.doesNotMatch(JSON.stringify(agent), /secret|hidden|session|activate_v1/);
  assert.notEqual(agent.version, human.version);
  const selected = (await f.call({ open:approve, version:agent.version })).result.structuredContent;
  assert.deepEqual(selected.results, human.results);
  assert.ok(f.state.listed > 0);
  f.state.pins.delete(name);
  assert.equal((await f.call({ query:'' })).error.code, -32602);
  assert.ok(!(await f.rpc('tools/list')).result.tools.some((tool: { name: string }) => tool.name === name));
});

test('record mismatch, renewed grants, removed creator and wrong stage withhold previous results', async t => {
  const f = await setup(t);
  const old = await f.admin({ query:'approve' });
  assert.equal(old.status, 'ready');
  f.state.grant = '11';
  assert.equal((await f.admin({ open:approve, version:old.version })).status, 'unavailable');
  const first = (await f.call({ query:'' })).result.structuredContent;
  f.state.root = '2';
  const stale = (await f.call({ open:approve, version:first.version })).result;
  assert.equal(stale.isError, true);
  assert.equal(stale.structuredContent.status, 'unavailable');
  f.state.receipt = false;
  assert.equal((await f.admin({ query:'' })).status, 'unavailable');
  assert.equal((await f.call({ query:'' })).error.code, -32602);
  f.state.receipt = true;
  f.state.generation = '2';
  assert.equal((await f.admin({ query:'' })).status, 'unavailable');
  assert.equal((await f.call({ query:'' })).error.code, -32602);
  f.state.generation = '1';
  f.state.owner = false;
  assert.equal((await f.call({ query:'' })).error.code, -32602);
  await writeStage(f.folder, { id:'production', access:'open', search:false });
  assert.equal((await f.admin({ query:'' })).status, 'unavailable');
  f.controller.abort();
  assert.equal((await f.admin({ query:'' })).status, 'unavailable');
});
