import test from 'node:test';
import assert from 'node:assert/strict';
import { discussionLink, type Asked, type Discussion } from '../connected/discussion-link.ts';

const AT = '2027-01-02T10:00:00Z', one: Discussion = { fieldId: 'summary', threadId: 't-1', epoch: 'e-1', revision: 3, version: 2, text: 'Shorter, please', at: AT, resolved: false, detached: true, changed: false, assignee: { id: 'u-kit', name: null } };
const list = { status: 'ok', context: 'c', revision: 4, more: false, fields: { summary: { epoch: 'e-1', people: [{ id: 'u-kit', name: 'Kit Example' }] } }, discussions: [one] };
const asked: Asked = { action: 'reply', input: { context: 'c', draftId: 'd', fieldId: 'summary', threadId: 't-1', epoch: 'e-1', revision: 3, operationId: 'o-1', version: 2, text: 'Done' } };
const over = (said: unknown, status = 200) => { const sent: unknown[] = []; return { sent, link: discussionLink({ exchange: async (path, more) => { sent.push([path, more]); return { status, said }; } }) }; };

test('each question has the exact body that the server takes, and nothing that only the screen knows', async () => {
  const a = over(list); assert.equal((await a.link.list('d'))!.discussions[0]!.threadId, 't-1'); assert.deepEqual(a.sent, [['/api/discussions', { json: { action: 'list', draftId: 'd' } }]]);
  const b = over({ status: 'ok', version: 1, resolved: false, detached: false, events: [{ action: 'open', mine: true, text: 'Hi' }], written: [{ by: 'Kit Example', agent: false, at: AT, to: null }] });
  assert.deepEqual(await b.link.read('d', 'c', one), { version: 1, resolved: false, detached: false, said: [{ action: 'open', mine: true, text: 'Hi', by: 'Kit Example', agent: false, at: AT, to: null }] });
  assert.deepEqual(b.sent, [['/api/discussions', { json: { action: 'read', input: { context: 'c', draftId: 'd', fieldId: 'summary', threadId: 't-1', epoch: 'e-1', revision: 3 } } }]]);
  const c = over({ status: 'saved', version: 3 }); assert.equal(await c.link.send(asked), 'saved'); assert.deepEqual(c.sent, [['/api/discussions', { json: asked }]]);
});

test('words that were erased are an answer like any other', async () => {
  assert.equal((await over({ ...list, discussions: [{ ...one, text: null }] }).link.list('d'))!.discussions[0]!.text, null);
  await assert.rejects(over({ ...list, discussions: [{ ...one, text: 7 }] }).link.list('d'));
});

test('a refusal is nothing to read, and an answer that isn’t as agreed is no answer', async () => {
  for (const [said, status] of [[{ status: 'denied' }, 200], [{ status: 'missing' }, 200], [{}, 403], [{}, 404]] as const) { assert.equal(await over(said, status).link.list('d'), null); assert.equal(await over(said, status).link.read('d', 'c', one), null); }
  for (const said of [null, {}, { status: 'ok' }, { ...list, revision: '4' }, { ...list, discussions: [{ ...one, at: 'soon' }] }, { ...list, discussions: [{ ...one, fieldId: 'secret' }] }, { ...list, discussions: [{ ...one, assignee: 'u-kit' }] }]) await assert.rejects(over(said).link.list('d'));
  await assert.rejects(over(list, 500).link.list('d'));
  for (const said of [list, { status: 'ok', version: 2, resolved: false, detached: false, events: [{ action: 'open', mine: true, text: 'Hi' }], written: [] }]) await assert.rejects(over(said).link.read('d', 'c', one));
});

test('only a clear answer says whether something was done, and nothing is sent twice', async () => {
  for (const [said, status, done] of [[{ status: 'stale' }, 200, 'stale'], [{ status: 'conflict' }, 200, 'stale'], [{ status: 'denied' }, 200, 'denied'], [{}, 403, 'denied'], [{ status: 'invalid' }, 200, 'refused'], [{ status: 'mismatch' }, 200, 'refused'],
    [{ status: 'saved' }, 500, 'unknown'], [undefined, 200, 'unknown'], [{ status: 'odd' }, 200, 'unknown']] as const) { const { link, sent } = over(said, status); assert.equal(await link.send(asked), done); assert.equal(sent.length, 1); }
  let tries = 0; assert.equal(await discussionLink({ exchange: async () => { tries++; throw new Error('lost'); } }).send(asked), 'unknown'); assert.equal(tries, 1);
});
