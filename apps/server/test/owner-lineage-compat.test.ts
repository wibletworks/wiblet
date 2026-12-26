import assert from 'node:assert/strict';
import test from 'node:test';
import { agentAccess as browser } from '../../admin/connected/agent-access.ts';
import { agentAccess as server } from '../src/agents.ts';

const person = { id: 'person', name: 'Example', email: 'person@example.test' };
const reach = { whole: true, collections: [], entries: [], private: true, adds: true, saves: true };
const legacy = { id: 'scoped', by: person.name, yours: true, client: 'Example', reach,
  lent: [], choices: [], expiresAt: '2031-01-01T00:00:00Z', ended: false };

test('lineage rows reach the existing list without offering new issuance capabilities', async () => {
  const agents = [legacy, { ...legacy, id: 'root', preset: 'owner-v1', expiresAt: 'never' },
    { ...legacy, id: 'child', issuer: 'root', neverExpires: true, preset: 'owner-v1' }];
  const access = server({ transact: run => run(async (sql, args) => {
    assert.match(sql, /lent_agents/);
    assert.deepEqual(args, ['site', person.id]);
    return JSON.stringify({ owner: true, agents });
  }) }, person.id, 'site');
  const ui = browser({ person, lost: () => assert.fail(), send: async path => {
    if (path === '/api/auth/get-session') return Response.json({ session: {}, user: person });
    assert.equal(path, '/api/agents');
    return Response.json(await access.list());
  } });
  assert.deepEqual(await ui.list(), { owner: true, agents, offers: { owner: false, never: false } });
});

test('legacy issuance rejects preset, ancestry, expanded rights and unbounded terms before storage', async () => {
  const access = server({ transact: async () => assert.fail('must not issue') }, person.id, 'site');
  for (const change of [{ preset: 'owner-v1' }, { issuer: 'root' }, { hours: 'never' }, { hours: 0 },
    { reach: { ...reach, activity: true } }, { reach: { ...reach, preset: 'owner-v1' } }])
    assert.equal(await access.issue({ client: 'Example', hours: 1, reach, ...change }), 'invalid');
  assert.equal(await access.issue({ client: 'Example', hours: 1, preset: 'owner-v1' }), 'invalid');
});
