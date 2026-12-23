import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameDocument, readFrameMessage } from '../src/preview-bridge.ts';

test('accepts only well-formed messages for this session', () => {
  const ok = { session: 's1', generation: 3, type: 'select', occurrence: 'dates:1', part: 'opens' };
  assert.deepEqual(readFrameMessage(ok, 's1'), ok);
  for (const bad of [null, 'select', { ...ok, session: 's2' }, { ...ok, generation: '3' }, { ...ok, occurrence: 4 },
    { ...ok, part: {} }, { ...ok, type: 'drawn' }, { ...ok, type: 'drawn', occurrences: ['dates:1', 4] }, { ...ok, type: 'save' }, { session: 's1', generation: 1, type: 'key', key: 'Enter' }]) {
    assert.equal(readFrameMessage(bad, 's1'), null, JSON.stringify(bad));
  }
});

test('the frame allows one script, no network and no form posts', () => {
  const html = frameDocument('abc-123');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.equal(html.match(/<script/g)!.length, 1);
  assert.doesNotMatch(html, /addEventListener\(['"]message/, 'content arrives on a private channel that a replacement page never gets');
  assert.throws(() => frameDocument("x' *"));
});
