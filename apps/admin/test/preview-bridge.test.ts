import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frameDocument, readFrameMessage } from '../src/preview-bridge.ts';

test('accepts only well-formed messages for this session', () => {
  const ok = { session: 's1', generation: 3, type: 'select', occurrence: 'dates:1', part: 'opens', box: [4, -20.5, 300, 40] };
  assert.deepEqual(readFrameMessage(ok, 's1'), ok);
  for (const [key, may] of [['Escape', true], ['p', true], ['[', true], [']', false], ['a', false], [undefined, false]] as const) assert.equal(readFrameMessage({ session: 's1', generation: 3, type: 'key', key }, 's1') !== null, may, String(key));
  for (const bad of [null, 'select', { ...ok, session: 's2' }, { ...ok, generation: '3' }, { ...ok, occurrence: 4 },
    { ...ok, part: {} }, { ...ok, box: undefined }, { ...ok, box: [0, 0, 1] }, { ...ok, box: [0, 0, -1, 1] }, { ...ok, box: [0, Infinity, 1, 1] }, { ...ok, box: [0, '0', 1, 1] }, { ...ok, type: 'place', box: [NaN, 0, 1, 1] }, { ...ok, type: 'shown', box: [1, 2] }, { ...ok, type: 'drawn' }, { ...ok, type: 'drawn', occurrences: ['dates:1', 4] }, { ...ok, type: 'save' }, { session: 's1', generation: 1, type: 'key', key: 'Enter' }]) {
    assert.equal(readFrameMessage(bad, 's1'), null, JSON.stringify(bad));
  }
});

test('what is typed has to be whole, with a caret inside it', () => {
  const ok = { session: 's1', generation: 3, type: 'write', n: 1, occurrence: 'title:1', part: null, drawn: 'Tides', text: 'Tide', from: 1, to: 4, composing: false };
  assert.deepEqual(readFrameMessage(ok, 's1'), ok); assert.ok(readFrameMessage({ ...ok, part: 'title', text: '', from: 0, to: 0 }, 's1'));
  for (const bad of [{ n: -1 }, { n: 1.5 }, { n: '1' }, { occurrence: null }, { part: 3 }, { drawn: null }, { text: ['Tide'] }, { text: { toString: 'x' } }, { from: 5, to: 5 }, { from: 3, to: 2 }, { from: NaN }, { composing: 'no' }]) {
    assert.equal(readFrameMessage({ ...ok, ...bad }, 's1'), null, JSON.stringify(bad));
  }
  assert.ok(readFrameMessage({ session: 's1', generation: 3, type: 'mode', mode: 'browse' }, 's1')); assert.equal(readFrameMessage({ session: 's1', generation: 3, type: 'mode', mode: 'all' }, 's1'), null);
  assert.ok(readFrameMessage({ session: 's1', generation: 3, type: 'nothing', locked: false }, 's1')); assert.equal(readFrameMessage({ session: 's1', generation: 3, type: 'nothing', locked: 'no' }, 's1'), null);
  assert.ok(readFrameMessage({ session: 's1', generation: 3, type: 'done', n: 1 }, 's1')); assert.equal(readFrameMessage({ session: 's1', generation: 3, type: 'done' }, 's1'), null);
});

test('the frame allows one script, no network and no form posts', () => {
  const html = frameDocument('abc-123');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.equal(html.match(/<script/g)!.length, 1);
  assert.doesNotMatch(html, /addEventListener\(['"]message/, 'content arrives on a private channel that a replacement page never gets');
  // Without a click: a <link> can ask for a server’s name, which can be made of a page’s words, and no policy covers that.
  assert.match(html, /querySelectorAll\(['"`]script,iframe,object,embed,base,link,meta\[http-equiv\]['"`]\)/); assert.match(html, /<meta http-equiv="x-dns-prefetch-control" content="off">/);
  assert.throws(() => frameDocument("x' *"));
});
