import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { reviewRoute, type Desk } from '../src/attention-host/route.ts';
import type { View } from '../src/attention/queue.ts';

const origin = 'http://127.0.0.1:4000', resource = randomUUID();
const view: View = { stage: 'test', resource, version: 1, phase: 'open', evidence: 'unknown', delivery: 'unverified', review: 'operations',
  deadline: 2, observed: 1, freshness: 'recent', next: ['request'] };
function world() {
  const asked: unknown[] = [], state = { here: true, fails: false };
  const desk: Desk = { async list() { asked.push('list'); return [view]; },
    review: id => id !== resource ? null : async (action, input) => { asked.push([action, input]); if (state.fails) throw Error('private-canary'); return view; } };
  const route = reviewRoute(origin, async () => state.here ? desk : null);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') => route(new Request(origin + '/api/reviews/' + path, {
    method, headers: { origin, 'content-type': 'application/json', ...headers }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }));
  return { asked, state, route, post };
}

test('a signed-in person lists, reads and changes a review, and nothing is stored on the way', async () => {
  const { asked, post, route } = world(), command = { resource, version: 1, request: randomUUID() };
  const list = await post('list', {});
  assert.deepEqual([list?.status, list?.headers.get('cache-control'), await list?.json()], [200, 'private, no-store', { status: 'ok', reviews: [view] }]);
  assert.deepEqual(await (await post('status', { resource }))?.json(), { status: 'ok', review: view });
  assert.equal((await post('request', command))?.status, 200);
  assert.deepEqual(asked, ['list', ['status', {}], ['request', command]]);
  assert.equal(await post('observe', {}), undefined, 'there is no way in for evidence');
  assert.equal(await route(new Request(origin + '/api/other')), undefined);
});

test('every refusal is the same answer, and asks nothing of the queue', async () => {
  const { asked, post, state } = world(), refused = async (answer: Promise<Response | undefined>, why: string) => {
    const response = await answer;
    assert.deepEqual([response?.status, await response?.text()], [403, '{"status":"unavailable"}'], why);
  };
  await refused(post('status', { resource }, { origin: 'http://elsewhere.example' }), 'another site');
  await refused(post('status', { resource }, { authorization: 'Bearer x' }), 'an agent’s token');
  await refused(post('status', { resource }, { 'content-type': 'text/plain' }), 'a plain form');
  await refused(post('status', null, {}, 'GET'), 'a link');
  for (const body of ['', '{', '[]', 'null', { resource: 'x' }, {}, { resource: randomUUID() }, { resource, pad: 'x'.repeat(300) }]) await refused(post('status', body), JSON.stringify(body));
  await refused(post('list', { all: true }), 'a list with wishes');
  state.here = false;
  await refused(post('list', {}), 'signed out');
  assert.deepEqual(asked, []);
  state.here = state.fails = true;
  await refused(post('status', { resource }), 'the store failed');
});
