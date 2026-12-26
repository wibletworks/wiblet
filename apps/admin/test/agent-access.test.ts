import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentAccess } from '../connected/agent-access.ts';

/** What the reader of the agents screen takes from the server, and what it refuses. The answers are written here, so this says nothing of the real server. */
const person = { id: 'u-jo', name: 'Jo Example', email: 'jo@example.test' }, soon = '2027-01-02T10:00:00Z';
const agent = { id: 'a-1', client: 'Example agent', yours: true, by: 'Jo Example', lent: [], choices: [], expiresAt: soon, ended: false };
const answering = (path: string, said: unknown, status = 200) => agentAccess({ person, lost: () => {}, send: async asked => new Response(JSON.stringify(asked === '/api/auth/get-session' ? { session: {}, user: person } : asked.startsWith(path) ? said : {}), { status: asked.startsWith(path) ? status : 200 }) });

test('a list with one that never ends, or of a kind made later, is read whole and as it came', async () => {
  const agents = [{ ...agent, preset: 'owner-v1', expiresAt: 'never' }, { ...agent, id: 'a-2', preset: 'owner-v7' }, agent];
  assert.deepEqual(await answering('/api/agents', { owner: true, agents }).list(), { owner: true, agents, offers: { owner: false, never: false } });
});

test('an end that is neither a time nor never, or a kind without a name, is no list', async () => {
  for (const odd of [{ expiresAt: null }, { expiresAt: 'forever' }, { expiresAt: undefined }, { preset: null }, { preset: true }])
    await assert.rejects(answering('/api/agents', { owner: true, agents: [{ ...agent, ...odd }] }).list(), /Unexpected list answer/);
});

test('a token that never ends is given like any other', async () => {
  const wish = { client: 'Example agent', reach: { whole: true, collections: [], entries: [], saves: true, adds: false, private: false }, hours: 24 };
  assert.deepEqual(await answering('/api/agents', { id: 'a-1', token: 'wiblet_agent_x', expiresAt: 'never' }, 201).issue(wish), { status: 'issued', id: 'a-1', token: 'wiblet_agent_x', expiresAt: 'never' });
  assert.deepEqual(await answering('/api/agents', { id: 'a-1', token: 'wiblet_agent_x', expiresAt: null }, 201).issue(wish), { status: 'unknown' });
});

test('one act that this page doesn’t know leaves the others readable', async () => {
  const activity = [{ id: '2', what: 'published', person: { id: 'u-jo' }, agent: { id: 'a-1', client: 'Example agent' } }, { id: '1', what: 'issued', person: { id: 'u-jo' } }];
  assert.deepEqual(await answering('/api/agents/activity', { status: 'ok', activity, more: false }).activity(''), { status: 'ok', activity, more: false });
  await assert.rejects(answering('/api/agents/activity', { status: 'ok', activity: [{ id: '1', person: { id: 'u-jo' } }], more: false }).activity(''));
});

test('what a server offers counts only when it says exactly that', async () => {
  for (const [capabilities, offers] of [[{ ownerV1: true, neverExpires: true }, [true, true]], [{ ownerV1: false, neverExpires: true }, [false, true]], [{ ownerV1: 'yes', neverExpires: 1 }, [false, false]], [null, [false, false]], [[true], [false, false]]] as const)
    assert.deepEqual(Object.values((await answering('/api/agents', { owner: true, agents: [], capabilities }).list()).offers), offers);
});
