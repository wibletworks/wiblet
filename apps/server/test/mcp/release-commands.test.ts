import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { writeStage } from '../../../../internal/publishing/access.ts';
import { canonical, digestOf, sha256, writeDelivery } from '../../../../internal/publishing/delivery.ts';
import { composeOperations, operationTools, type AuthenticatedPrincipal } from '../../src/mcp/dispatch.ts';
import { adminReleaseCommands, releaseCommandOperation, releaseFilter, type CommandHost } from '../../src/mcp/release-commands.ts';
import { stageOperations, type StageHost, type StageLease } from '../../src/mcp/stage-operations.ts';

const prefix = 'core_test_release_';
const history = prefix + 'history_v1', approve = prefix + 'approve_v1', activate = prefix + 'activate_v1';
const hidden = { status: 'unavailable' };
async function setup(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'release-commands-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const stage = { id: 'test', access: 'open', search: true } as const;
  await writeStage(folder, stage);
  const file = Buffer.from('private-body-canary'), hash = sha256(file);
  const manifest = { format: 1 as const, content: 'content', design: 'design', missing: hash,
    pages: [{ path: '/', label: 'private-label-canary', file: hash }], media: [] };
  const digest = digestOf(manifest);
  let generation = -1, activation = '';
  async function publish() {
    const live = await writeDelivery(folder).activate({ manifest, digest, files: new Map([[hash, file]]) }, {
      expected: generation, bundle: digest, approved: generation < 0 ? null :
        { candidateId: 'secret-candidate', digest: 'internal', approval: 'yes', policy: 'policy' },
      actor: 'someone', by: 'hidden-author', at: '2026-01-01T00:00:00Z', operationId: 'fixture',
    }, async () => {});
    generation = live.generation;
    activation = sha256(canonical(live));
  }
  await publish();
  await publish();

  const p: AuthenticatedPrincipal = { installation: 'local', workspace: 'main', site: 'site', stage: 'test',
    grant: 'sensitive-grant', client: 'client', sponsor: 'creator', agent: 'agent' };
  const state = { fault: false, rights: new Set([history, approve]), epoch: sha256('one'), owner: true,
    pinned: true, valid: true, wrong: false, expires: 500, now: 1, effects: 0, checks: 0, lose: 0 };
  const current = async () => state.owner ? { epoch: state.epoch, activation: state.wrong ? sha256('other') : activation } : null;
  function allowed(name: string) {
    if (++state.checks === state.lose) state.owner = false;
    return state.owner && state.rights.has(name);
  }
  const admin = (input: unknown, actor = 'editor') => adminReleaseCommands(run => run({
    viewer: { installation: 'local', workspace: 'main', site: 'site', stage: 'test', actor, session: 'session' },
    folder, current, allowed: async d => allowed(d.name),
  }), input);
  const gateway = new Proxy({}, { get() { state.effects++; throw Error('Must never execute'); } }) as NonNullable<StageLease['gateway']>;
  const stageHost: StageHost = { async hold(principal,d,target,run) {
    assert.equal(target.action, 'list');
    if (state.fault && d.name === approve) throw Error('sensitive host failure');
    const scope = { ...principal, destination: 'test', resource: 'test', restrictions: sha256('release'),
      source: { kind: 'core' as const, revision: d.revision } };
    return run({ scope, client: p.client, grant: p.grant, transaction: { principal, destination: 'test', gateway },
      saved: state.rights.has(d.name) ? stages.inventory.review(scope, 'granular', [d], state.expires) : null,
      now: () => state.now, allowed: async () => allowed(d.name) });
  } };
  const stages = stageOperations('test', stageHost);
  const host: CommandHost = { async hold(principal,d,_target,run) {
    const scope = { ...principal, destination: 'test', resource: 'commands', restrictions: sha256('commands'),
      source: { kind: 'core' as const, revision: d.revision } };
    return run({ scope, client: p.client, grant: p.grant, transaction: { folder, current, stageHost },
      saved: state.pinned ? registered.inventory.review(scope, 'granular', [d], state.expires) : null,
      now: () => state.now, allowed: async () => state.owner && state.valid });
  } };
  const registered = releaseCommandOperation('test', host);
  const tools = operationTools(composeOperations([registered.module], []), async () => p);
  const api = (await tools.resolve({ grantId: p.grant, creatorId: p.sponsor, clientId: p.client }))!;
  const call = async (args: Record<string, unknown>) => {
    const reply = (await tools.call(api, prefix + 'commands_v1', args)).structuredContent;
    return reply.status === 'ok' ? reply.output : reply;
  };
  return { admin, state, call, list: () => api.list(), folder, publish, stage };
}

test('admin and central MCP return identical permitted tasks, never release contents or effects', async t => {
  const f = await setup(t);
  assert.deepEqual((await f.list()).map(tool => tool.name), [prefix + 'commands_v1']);
  const found = await f.admin({ query: '' });
  assert.equal(found.status, 'ready');
  const agent = await f.call({ query: '' });
  assert.ok(agent && typeof agent === 'object' && 'version' in agent);
  assert.deepEqual(agent, { ...found, version: agent.version });
  assert.notEqual(agent.version, found.version);
  assert.deepEqual(found.results.map(row => row.name), [approve, history]);
  assert.doesNotMatch(JSON.stringify(agent), /grant|creator|candidateId|hidden-author|canary|activate_v1/);
  const item = await f.admin({ query: 'APPROVE', kind: 'change' });
  assert.equal(item.status, 'ready');
  assert.deepEqual(item.results, [found.results[0]]);
  // Every word counts, in any order, in the name or in what the task does.
  for (const [query, names] of [['history release', [history]], ['copy  approve', [approve]], ['approve history', []]] as const) {
    const words = await f.admin({ query }); assert.equal(words.status, 'ready'); assert.deepEqual(words.results.map(r => r.name), names, query);
  }
  assert.deepEqual(await f.call({ open: approve, version: agent.version }),
    { ...item, version: agent.version });
  assert.deepEqual(await f.call({ open: approve, version: found.version }), hidden);
  assert.deepEqual(await f.admin({ open: approve, version: found.version }, 'another'), hidden);
  assert.equal(f.state.effects, 0);
});

test('filters re-evaluate for each viewer, hidden names behave like missing names and old keys stay fixed', async t => {
  const f = await setup(t);
  const filter = releaseFilter({ query: '  APPROVE  ', kind: 'change' });
  assert.deepEqual(filter, { query: 'approve', kind: 'change' });
  assert.equal(releaseFilter({ ...filter, results: [] }), undefined);
  const old = await f.admin(filter);
  assert.equal(old.status, 'ready');
  f.state.rights.delete(approve);
  const now = await f.admin(filter);
  assert.equal(now.status, 'ready');
  assert.deepEqual(now.results, []);
  assert.deepEqual(await f.admin({ open: approve, version: old.version }), hidden);
  assert.deepEqual(await f.admin({ open: activate, version: now.version }), await f.admin({ open: 'missing', version: now.version }));
  assert.deepEqual(await f.call({ query: activate }), await f.call({ query: 'missing' }));
  for (const extra of [{ stage: 'production' }, { actor: 'creator' }, { action: 'activate' }, { version: old.version }])
    assert.deepEqual(await f.call({ query: '', ...extra }), { status: 'invalid' });
  f.state.pinned = false;
  assert.deepEqual(await f.list(), []);
  assert.deepEqual(await f.call({ query: '' }), { status: 'denied' });
  assert.equal(f.state.effects, 0);
});

test('same bytes republished, changed policy, another stage or stale issuer cannot open prior results', async t => {
  const f = await setup(t);
  const first = await f.admin({ query: '' });
  assert.equal(first.status, 'ready');
  await f.publish();
  assert.deepEqual(await f.admin({ open: history, version: first.version }), hidden);
  const next = await f.call({ query: '' });
  assert.ok(next && typeof next === 'object' && 'version' in next);
  await writeStage(f.folder, f.stage);
  assert.deepEqual(await f.call({ open: history, version: next.version }), hidden);
  f.state.wrong = true;
  assert.deepEqual(await f.call({ query: '' }), { status: 'denied' });
  assert.deepEqual(await f.list(), []);
  f.state.wrong = false;
  await writeStage(f.folder, { ...f.stage, id: 'production' });
  assert.deepEqual(await f.admin({ query: '' }), hidden);
  assert.deepEqual(await f.call({ query: '' }), { status: 'denied' });
  assert.deepEqual(await f.list(), []);
});

test('expiry, creator removal during enumeration and a new authority epoch invalidate discovery', async t => {
  const f = await setup(t);
  const prior = await f.admin({ query: '' });
  assert.equal(prior.status, 'ready');
  f.state.epoch = sha256('restored');
  assert.deepEqual(await f.admin({ open: history, version: prior.version }), hidden);
  f.state.lose = f.state.checks + 2;
  assert.deepEqual(await f.call({ query: '' }), { status: 'denied' });
  assert.deepEqual(await f.list(), []);
  f.state.owner = true;
  f.state.now = f.state.expires;
  assert.deepEqual(await f.list(), []);
  assert.deepEqual(await f.call({ query: '' }), { status: 'denied' });
});

test('a stage lookup failure withholds the partial list and its failure details', async t => {
  const f = await setup(t);
  f.state.fault = true;
  assert.deepEqual(await f.call({ query: '' }), hidden);
  f.state.fault = false;
  f.state.rights.clear();
  const empty = await f.call({ query: '' });
  assert.ok(empty && typeof empty === 'object' && 'results' in empty);
  assert.deepEqual(empty.results, []);
  assert.equal(f.state.effects, 0);
});
